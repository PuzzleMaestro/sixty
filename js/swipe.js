// Turns a finger's movement into a path of tiles. No DOM, so it can be tested directly.
// Coordinates are in tile widths: the board runs from 0 to 4 both ways.
import {SIZE, NEIGHBOURS} from './words.js'

// Tiles look square but respond as circles. Cutting a corner passes 0.71 from the
// neighbouring centres, so 0.44 leaves plenty of room to wobble on a diagonal.
export const REACH = 0.44
const STEP = 0.08
const away = (cell, [x, y]) => Math.hypot(x - (cell % SIZE) - 0.5, y - Math.floor(cell / SIZE) - 0.5)

function cellAt([x, y], reach) {
  const cx = Math.floor(x), cy = Math.floor(y)
  if (cx < 0 || cy < 0 || cx >= SIZE || cy >= SIZE) return null
  const cell = cy * SIZE + cx
  return away(cell, [x, y]) < reach ? cell : null
}

/** The tile that joins a to b when one was skipped, or null if it isn't clear which. */
export function bridge(a, b, path, trail) {
  const options = NEIGHBOURS[a].filter(c => NEIGHBOURS[b].includes(c) && !path.includes(c))
  if (options.length < 2) return options[0] ?? null
  // Several would fit: only choose if the finger went clearly nearer to one of them.
  const [first, second] = options
    .map(cell => ({cell, d: Math.min(...trail.map(p => away(cell, p)))}))
    .sort((x, y) => x.d - y.d)
  return first.d < 0.62 && second.d - first.d > 0.04 ? first.cell : null
}

export class Swipe {
  constructor(point) {
    this.path = []
    this.last = point
    this.trail = [point]
    this.touch(cellAt(point, 0.6)) // more forgiving for the first tile
  }
  /** Returns true if the path changed. */
  move(point) {
    const [x0, y0] = this.last, dx = point[0] - x0, dy = point[1] - y0
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / STEP))
    let changed = false
    for (let i = 1; i <= steps; i++) {
      const p = [x0 + dx * i / steps, y0 + dy * i / steps]
      this.trail.push(p)
      changed = this.touch(cellAt(p, REACH)) || changed
    }
    this.last = point
    return changed
  }
  touch(cell) {
    const path = this.path, end = path.at(-1)
    if (cell === null) return false
    if (cell === end) { this.trail = [this.trail.at(-1)]; return false }
    if (cell === path.at(-2)) path.pop() // slide back to undo
    else if (path.includes(cell)) return false
    else if (!path.length || NEIGHBOURS[end].includes(cell)) path.push(cell)
    else {
      const middle = bridge(end, cell, path, this.trail)
      if (middle === null) return false
      path.push(middle, cell)
    }
    this.trail = [this.trail.at(-1)]
    return true
  }
}
