import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Lexicon} from '../js/words.js'
import {planRound, hardSets, crumble, seeded, sides, targets, setAt, goldAt, pooled, TWISTS} from '../js/rules.js'
const common = new Lexicon(readFileSync(new URL('../data/common.txt', import.meta.url), 'utf8'))
const median = a => a.toSorted((x, y) => x - y)[a.length >> 1]

test('every power-up set can be solved, but by few words', () => {
  const counts = [], times = []
  for (let i = 0; i < 80; i++) {
    const t = performance.now(), plan = planRound({step: 3, mode: 'versus', common}); times.push(performance.now() - t)
    assert.equal(plan.sets.length, 3)
    assert.equal(plan.gold.length, 6)
    const all = [...common.solve(plan.board)]
    for (const s of plan.sets) {
      const n = all.filter(([, p]) => s.cells.every(c => p.includes(c))).length
      assert.ok(n >= 1); counts.push(n)
    }
  }
  console.log(`words that claim a set: median ${median(counts)}, most ${Math.max(...counts)}; plan ${median(times).toFixed(1)}ms`)
  assert.ok(median(counts) <= 5)
})
test('crumble keeps survivors in order and never goes dead', () => {
  const left = [], times = []
  for (let g = 0; g < 30; g++) {
    let {board} = planRound({step: 1, mode: 'versus', common})
    const rng = seeded(g)
    for (let i = 0; i < 25; i++) {
      const options = [...common.solve(board).values()], path = options[Math.floor(rng() * options.length)]
      const t = performance.now(), next = crumble(board, path, common, rng); times.push(performance.now() - t)
      assert.equal(next.fresh.length, path.length)
      next.from.forEach((f, to) => { if (f !== null) { assert.equal(next.board[to], board[f]); assert.equal(f % 4, to % 4); assert.ok(to >= f) } })
      board = next.board; left.push(common.solve(board).size)
    }
  }
  console.log(`familiar words left after a crumble: fewest ${Math.min(...left)}, median ${median(left)}; ${median(times).toFixed(1)}ms`)
  assert.ok(Math.min(...left) >= 4)
})
test('timing of gold and power-ups', () => {
  const r = {len: 60000, gold: [1, 2, 3, 4, 5, 6], sets: [{cells: [0, 1, 2], kind: 'ink'}, {cells: [3, 4, 5], kind: 'flip'}, {cells: [6, 7, 8], kind: 'double'}]}
  assert.equal(goldAt(r, 0), 1); assert.equal(goldAt(r, 59999), 6); assert.equal(goldAt(r, 60000), null)
  assert.equal(setAt(r, 1000), null); assert.equal(setAt(r, 8000).kind, 'ink'); assert.equal(setAt(r, 26000).index, 1)
})
test('sides are even by default, agreed on, and can be lopsided', () => {
  assert.deepEqual(Object.values(sides(['d', 'a', 'c', 'b'], {})).sort(), [0, 0, 1, 1])
  assert.deepEqual(sides(['a', 'b', 'c'], {b: 1}), sides(['c', 'b', 'a'], {b: 1}))
  assert.deepEqual(sides(['a', 'b', 'c', 'd'], {a: 0, b: 1, c: 1, d: 1}), {a: 0, b: 1, c: 1, d: 1})
})
test('attacks hit the leader, or the other team', () => {
  const p = [{id: 'a', score: 9}, {id: 'b', score: 5}, {id: 'c', score: 0}, {id: 'd', score: 1}]
  assert.deepEqual(targets('ink', 'versus', 'c', p), ['a']); assert.deepEqual(targets('ink', 'versus', 'a', p), ['b'])
  assert.deepEqual(targets('double', 'versus', 'c', p), ['c'])
  const t = {a: 0, b: 1, c: 1, d: 1}
  assert.deepEqual(targets('flip', 'teams', 'a', p, t), ['b', 'c', 'd']); assert.deepEqual(targets('double', 'teams', 'c', p, t), ['b', 'c', 'd'])
})
test('pooled words count once', () => assert.equal(pooled([[{w: 'word', x: 1}], [{w: 'word', x: 2}, {w: 'words', x: 1}]]), 900))
