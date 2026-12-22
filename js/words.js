// Dictionary, scoring and board solving. No DOM in here, so it runs in Node tests too.
export const SIZE = 4
export const CELLS = SIZE * SIZE
export const MIN_LENGTH = 4

const POINTS = {4: 200, 5: 500, 6: 1200, 7: 2800, 8: 4000, 9: 6000, 10: 10000,
  11: 15000, 12: 20000, 13: 25000, 14: 30000, 15: 35000, 16: 40000}
export const points = word => POINTS[word.length] ?? 0
export const total = words => words.reduce((sum, w) => sum + points(w), 0)

export const NEIGHBOURS = Array.from({length: CELLS}, (_, i) => {
  const out = [], r = Math.floor(i / SIZE), c = i % SIZE
  for (let y = r - 1; y <= r + 1; y++)
    for (let x = c - 1; x <= c + 1; x++)
      if ((y !== r || x !== c) && y >= 0 && x >= 0 && y < SIZE && x < SIZE) out.push(y * SIZE + x)
  return out
})

// Sorted word list searched by narrowing a [lo, hi) range one letter at a time.
// Unlike a trie there is nothing to build at start-up, which matters on phones.
export class Lexicon {
  constructor(text) {
    this.list = text.trim().split('\n')
    this.set = new Set(this.list)
  }
  has(word) { return this.set.has(word) }
  narrow(lo, hi, depth, letter) {
    const list = this.list, edge = (from, code) => {
      let a = from, b = hi
      while (a < b) {
        const m = (a + b) >> 1
        // NaN (word ends here) compares false, so short words sort first as they should.
        if (list[m].charCodeAt(depth) >= code) b = m
        else a = m + 1
      }
      return a
    }
    const code = letter.charCodeAt(0), start = edge(lo, code)
    return [start, edge(start, code + 1)]
  }
  /** Every word on the board. Returns Map(word -> path of cell indexes). */
  solve(board) {
    const found = new Map(), used = new Array(CELLS).fill(false), path = []
    const visit = (cell, lo, hi) => {
      const [a, b] = this.narrow(lo, hi, path.length, board[cell])
      if (a === b) return
      used[cell] = true
      path.push(cell)
      const first = this.list[a]
      if (first.length === path.length && !found.has(first)) found.set(first, [...path])
      for (const next of NEIGHBOURS[cell]) if (!used[next]) visit(next, a, b)
      path.pop()
      used[cell] = false
    }
    for (let i = 0; i < CELLS; i++) visit(i, 0, this.list.length)
    return found
  }
}

/** A path spelling `word` on the board, or null. */
export function trace(board, word) {
  const path = []
  const step = cell => {
    if (board[cell] !== word[path.length] || path.includes(cell)) return false
    path.push(cell)
    if (path.length === word.length || NEIGHBOURS[cell].some(step)) return true
    path.pop()
    return false
  }
  for (let i = 0; i < CELLS; i++) if (step(i)) return path
  return null
}
