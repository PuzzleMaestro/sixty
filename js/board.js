import {CELLS, NEIGHBOURS, points} from './words.js'

const WEIGHTS = {e: 12, a: 9, i: 8, o: 8, n: 6, r: 7, t: 7, l: 5, s: 4, u: 3, d: 4, g: 3,
  b: 2, c: 3, m: 3, p: 3, f: 2, h: 3, v: 1, w: 2, y: 2, k: 1, j: 1, x: 1, z: 1}
export const BAG = Object.entries(WEIGHTS).flatMap(([l, n]) => Array(n).fill(l))
const pick = (list, rng) => list[Math.floor(rng() * list.length)]

function randomPath(length, rng) {
  for (;;) {
    const path = [Math.floor(rng() * CELLS)]
    while (path.length < length) {
      const open = NEIGHBOURS[path.at(-1)].filter(n => !path.includes(n))
      if (!open.length) break
      path.push(pick(open, rng))
    }
    if (path.length === length) return path
  }
}

export const randomBoard = (rng = Math.random) =>
  Array.from({length: CELLS}, () => pick(BAG, rng)).join('')

// How good a board feels: points from familiar words. Long words are capped so one
// lucky nine-letter word can't disguise an otherwise empty board.
export function richness(board, common) {
  let score = 0
  for (const word of common.solve(board).keys()) score += Math.min(points(word), 1200)
  return score
}

// Without this the search drifts towards the same S-and-E-heavy board every time.
function varied(cells) {
  const count = {}
  for (const l of cells) count[l] = (count[l] ?? 0) + 1
  return Object.entries(count).every(([l, n]) => n <= (l === 's' ? 2 : 3))
}

export const RICH = [14000, 26000]

/**
 * Hide a familiar 7- or 8-letter word, fill the gaps at random, then keep nudging the
 * filler letters until the board is as rich as a target picked for this round.
 */
export function makeBoard(common, rng = Math.random) {
  const seeds = common.seeds ??= common.list.filter(w => w.length === 7 || w.length === 8)
  const target = RICH[0] + rng() * (RICH[1] - RICH[0])
  let best = null
  for (let attempt = 0; attempt < 4; attempt++) {
    const word = pick(seeds, rng), path = randomPath(word.length, rng)
    let cells
    do {
      cells = Array.from({length: CELLS}, () => pick(BAG, rng))
      path.forEach((cell, i) => { cells[cell] = word[i] })
    } while (!varied(cells) && rng() < 0.98)
    const free = [...cells.keys()].filter(i => !path.includes(i))
    let score = richness(cells, common)
    for (let i = 0; i < 160 && score < target; i++) {
      const next = [...cells]
      next[pick(free, rng)] = pick(BAG, rng)
      if (!varied(next)) continue
      const s = richness(next, common)
      if (s >= score) { cells = next; score = s }
    }
    if (!best || score > best.score) best = {board: cells.join(''), score, word}
    if (score >= target) break
  }
  return best
}
