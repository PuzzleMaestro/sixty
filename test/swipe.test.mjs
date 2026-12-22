import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Swipe} from '../js/swipe.js'
import {Lexicon} from '../js/words.js'
import {makeBoard} from '../js/board.js'
const mid = c => [c % 4 + 0.5, Math.floor(c / 4) + 0.5]
const draw = pts => { const s = new Swipe(pts[0]); pts.slice(1).forEach(p => s.move(p)); return s.path }

test('a wobbly diagonal does not catch the tiles beside it', () => {
  assert.deepEqual(draw([[0.5, 0.5], [1.15, 0.9], [1.5, 1.5], [1.9, 2.15], [2.5, 2.5], [3.5, 3.5]]), [0, 5, 10, 15])
})
test('one fast jump along a line fills in every tile', () => {
  assert.deepEqual(draw([mid(0), mid(3)]), [0, 1, 2, 3])
  assert.deepEqual(draw([mid(0), mid(15)]), [0, 5, 10, 15])
})
test('clipping past a tile fills it in when only one fits', () => {
  // 0 to 10 has a single joining tile, 5; swing wide of it.
  assert.deepEqual(draw([mid(0), [1, 1], [1.5, 1.03], [2, 1.1], [2, 1.9], mid(10)]), [0, 5, 10])
})
test('skimming the edge of a tile picks the one the finger was nearest', () => {
  assert.deepEqual(draw([mid(4), [1, 1.03], [1.5, 1.03], [2, 1.03], mid(6)]), [4, 5, 6])
})
test('sliding back undoes', () => assert.deepEqual(draw([mid(0), mid(1), mid(2), mid(1)]), [0, 1]))
test('sloppy fast swipes over real words', () => {
  const load = f => new Lexicon(readFileSync(new URL(`../data/${f}.txt`, import.meta.url), 'utf8'))
  const common = load('common'); let ok = 0, all = 0
  for (let i = 0; i < 40; i++) for (const path of common.solve(makeBoard(common).board).values()) {
    // Corners missed by up to 0.3 of a tile, with only one touch event per tile.
    const miss = () => (Math.random() - 0.5) * 0.6
    const got = draw(path.map((c, i) => { const [x, y] = mid(c); return i && i < path.length - 1 ? [x + miss(), y + miss()] : [x, y] }))
    all++; ok += String(got) === String(path)
  }
  console.log(`sloppy swipes read correctly: ${(100 * ok / all).toFixed(1)}% of ${all}`)
  assert.ok(ok / all > 0.93)
})
