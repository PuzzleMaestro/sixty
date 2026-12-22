// Usage: node tools/build-words.mjs enable1.txt count_1w.txt blocklist.txt
// words.txt  = every playable word (ENABLE, public domain), 4-16 letters.
// common.txt = the subset people actually know; boards are built from these.
import {readFileSync, writeFileSync} from 'node:fs'
const [, , enable, freq, block] = process.argv
const lines = f => readFileSync(f, 'utf8').split(/\r?\n/).filter(Boolean)
const words = lines(enable).filter(w => /^[a-z]{4,16}$/.test(w))
const set = new Set(words)
const bad = lines(block).filter(w => /^[a-z]{4,}$/.test(w))
const clean = w => !bad.some(b => w === b || w === b + 's' || w === b + 'es')
const common = lines(freq).slice(0, 45000).map(l => l.split('\t')[0])
  .filter(w => set.has(w) && w.length <= 9 && clean(w))
writeFileSync('data/words.txt', words.join('\n'))
writeFileSync('data/common.txt', common.sort().join('\n'))
console.log({words: words.length, common: common.length})
