import {readFileSync} from 'node:fs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {Lexicon, trace, points, NEIGHBOURS} from '../js/words.js'
import {makeBoard, randomBoard, richness} from '../js/board.js'
const load = f => new Lexicon(readFileSync(new URL(`../data/${f}.txt`, import.meta.url), 'utf8'))
const words = load('words'), common = load('common')
const median = a => a.toSorted((x, y) => x - y)[a.length >> 1]

test('solver agrees with checking every dictionary word one by one', () => {
  for (let i = 0; i < 4; i++) {
    const board = i % 2 ? randomBoard() : makeBoard(common).board
    const brute = words.list.filter(w => trace(board, w)).sort()
    assert.deepEqual([...words.solve(board).keys()].sort(), brute)
  }
})
test('solved paths are legal', () => {
  const {board} = makeBoard(common)
  for (const [word, path] of words.solve(board)) {
    assert.equal(path.map(c => board[c]).join(''), word)
    assert.equal(new Set(path).size, path.length)
    path.slice(1).forEach((c, i) => assert.ok(NEIGHBOURS[path[i]].includes(c)))
  }
})
test('made boards are richer than random ones, contain their hidden word, and vary', () => {
  const made = [], times = []
  for (let i = 0; i < 150; i++) {
    const t = performance.now(); made.push(makeBoard(common)); times.push(performance.now() - t)
  }
  for (const m of made) assert.ok(trace(m.board, m.word))
  assert.equal(new Set(made.map(m => m.board)).size, made.length)
  const rich = made.map(m => m.score), rand = Array.from({length: 300}, () => richness(randomBoard(), common))
  const count = b => common.solve(b).size
  const stats = {
    random: {median: median(rand), words: median(Array.from({length: 300}, () => count(randomBoard())))},
    made: {min: Math.min(...rich), median: median(rich), max: Math.max(...rich), words: median(made.map(m => count(m.board))), allWords: median(made.map(m => words.solve(m.board).size))},
    ms: {median: median(times).toFixed(0), max: Math.max(...times).toFixed(0)},
    samples: made.slice(0, 4).map(m => `${m.board} ${m.word}`)}
  console.log(JSON.stringify(stats, null, 1))
  assert.ok(median(rich) > 2 * median(rand))
})
test('points', () => { assert.equal(points('at'), 0); assert.equal(points('cat'), 100); assert.equal(points('word'), 200) })
