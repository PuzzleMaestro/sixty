import {Lexicon, NEIGHBOURS, SIZE, CELLS, MIN_LENGTH, points, total, trace} from './words.js'
import {Swipe} from './swipe.js'
import {makeBoard} from './board.js'
import {connect, newCode, cleanCode, inviteLink, qrSvg, MAX_PLAYERS} from './net.js'
import {sfx, unlock, isMuted, setMuted} from './sound.js'

const ROUND_MS = 60_000, COUNTDOWN_MS = 3000
const $ = id => document.getElementById(id)
const fmt = n => n.toLocaleString('en-GB')
const el = (tag, props = {}, ...kids) => {
  const node = Object.assign(document.createElement(tag), props)
  node.append(...kids)
  return node
}

// ---- dictionaries ---------------------------------------------------------------
let words, common
const text = async url => {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${url}: ${res.status}`)
  return new Lexicon(await res.text())
}
const loadWords = () => Promise.all([text('data/words.txt'), text('data/common.txt')])
  .then(([w, c]) => { words = w; common = c })
let ready = loadWords()
ready.catch(() => {})
async function dictionary() {
  if (words) return true
  try { await ready; return true } catch { /* one retry, for flaky mobile data */ }
  try { await (ready = loadWords()); return true } catch {
    say('Couldn’t load the word list. Check your connection and try again.')
    return false
  }
}

// ---- state ----------------------------------------------------------------------
const NAMES = ['Otter', 'Magpie', 'Badger', 'Puffin', 'Weasel', 'Heron', 'Lynx', 'Newt', 'Stoat', 'Wren']
const me = {id: 'me', name: localStorage.getItem('sixty-name') || '', score: 0, count: 0, colour: 0}
const others = new Map() // id -> {id, name, score, count, words, away, colour}
let net = null, code = '', round = null, screen = 'home'
const everyone = () => [me, ...others.values()]

function show(name) {
  screen = name
  document.body.dataset.screen = name
  for (const s of document.querySelectorAll('.screen')) s.hidden = s.id !== name
  if (name !== 'play') { document.body.classList.remove('hurry'); $('drain').style.transform = '' }
  scrollTo(0, 0)
}
function say(message) { $('home-notice').textContent = $('lobby-notice').textContent = message }

// ---- room -----------------------------------------------------------------------
// Any player can start a round. If two people press Start together, both phones settle on
// the same one because rounds are ordered: higher number wins, then the higher random tag.
const newer = (a, b) => !b || a.n > b.n || (a.n === b.n && a.r > b.r)
const same = (a, b) => a && b && a.n === b.n && a.r === b.r
const elapsed = () => Date.now() - round.startsAt
const roundMessage = () => ({n: round.n, r: round.r, board: round.board, ms: elapsed()})
const hello = () => ({t: 'hi', name: me.name, score: me.score, count: me.count,
  round: round && !round.over ? roundMessage() : null})
const doneMessage = () => ({t: 'done', n: round.n, r: round.r, words: round.found})

function player(id) {
  if (!others.has(id)) {
    const taken = new Set(everyone().map(p => p.colour))
    const colour = [...Array(MAX_PLAYERS).keys()].find(c => !taken.has(c)) ?? 0
    others.set(id, {id, name: 'Player', score: 0, count: 0, words: null, away: false, colour})
  }
  return others.get(id)
}
const number = v => Number.isFinite(v) ? Math.max(0, Math.min(v, 1e7)) : 0

function receive(id, msg) {
  if (!msg || typeof msg !== 'object') return
  const p = player(id)
  p.away = false
  if (msg.t === 'hi') {
    p.name = String(msg.name || 'Player').slice(0, 14)
    if (msg.round) takeRound(msg.round)
    if (msg.round && same(msg.round, round) && msg.count >= p.count) { p.score = number(msg.score); p.count = number(msg.count) }
  } else if (msg.t === 'round') {
    takeRound(msg)
  } else if (msg.t === 'score' && same(msg, round) && !p.words && msg.count >= p.count) { // late copies are ignored
    if (msg.score > p.score) p.bump = true
    p.score = number(msg.score)
    p.count = number(msg.count)
  } else if (msg.t === 'done' && same(msg, round) && Array.isArray(msg.words)) {
    // Check their list ourselves rather than trusting the score they sent.
    p.words = [...new Set(msg.words.slice(0, 500).map(String))].filter(w => words?.has(w) && trace(round.board, w))
    p.score = total(p.words)
    p.count = p.words.length
    if (screen === 'results') renderResults()
  }
  renderPlayers()
}
async function takeRound(msg) {
  if (!/^[a-z]{16}$/.test(msg.board) || !Number.isFinite(msg.ms) || msg.ms > ROUND_MS - 2000) return
  const at = Date.now() - msg.ms
  if (!newer(msg, round) || !(await dictionary()) || !net || !newer(msg, round)) return
  begin({n: msg.n, r: msg.r, board: msg.board, startsAt: at})
}

function enterRoom(value) {
  leaveRoom()
  code = value
  others.clear()
  round = null
  me.score = me.count = 0
  history.replaceState(null, '', '#' + code)
  $('room-code').textContent = code
  $('qr').innerHTML = qrSvg(inviteLink(code))
  say('Waiting for someone to join…')
  $('invite').textContent = 'Send invite link'
  show('lobby')
  renderPlayers()
  net = connect(code, {
    onJoin(id) {
      player(id).away = false
      net?.send(hello(), {to: id})
      if (round?.over) net?.send(doneMessage(), {to: id})
      renderPlayers()
    },
    onLeave(id) {
      const p = others.get(id)
      if (!p) return
      // Mid-game they may just have lost signal, so keep their score on the board.
      if (screen === 'lobby') { others.delete(id); if (!others.size) say('Waiting for someone to join…') }
      else p.away = true
      renderPlayers()
      if (screen === 'results') renderResults()
    },
    onMessage: receive,
    onTrouble: say,
    onPath: () => { if (screen === 'lobby') renderPlayers() }
  })
}
function leaveRoom() {
  net?.leave()
  net = null
  clearInterval(ticker)
  others.clear()
}
function goHome() {
  leaveRoom()
  round = null
  code = ''
  history.replaceState(null, '', location.pathname)
  say('')
  show('home')
}

function renderPlayers() {
  if (screen === 'lobby') {
    $('players').replaceChildren(...everyone().map(p => {
      const li = el('li', {textContent: p === me ? `${p.name} (you)` : p.name})
      li.style.setProperty('--c', `var(--p${p.colour})`)
      return li
    }))
    $('start').hidden = others.size === 0
    $('qr').hidden = others.size > 0
    if (others.size) say([...others.keys()].every(id => net?.isDirect(id))
      ? 'Connected directly, phone to phone.' : 'Connected through a relay. Good to play.')
  }
  if (screen === 'play') renderScores()
}

// ---- playing --------------------------------------------------------------------
let ticker, path = [], typed = '', lastSecond = null

async function startRound() {
  if (!(await dictionary())) return
  const r = Math.floor(Math.random() * 1e9)
  begin({n: (round?.n ?? 0) + 1, r, board: makeBoard(common).board, startsAt: Date.now() + COUNTDOWN_MS})
  net?.send({t: 'round', ...roundMessage()}, {sure: true})
}

function begin(next) {
  round = {...next, found: [], over: false}
  me.score = me.count = 0
  for (const [id, p] of others) {
    if (p.away) others.delete(id)
    else Object.assign(p, {score: 0, count: 0, words: null})
  }
  setPath([])
  lastSecond = null
  $('word').replaceChildren()
  $('found').replaceChildren()
  $('scores').replaceChildren()
  $('board').className = 'facedown'
  $('board').replaceChildren(...cells(round.board))
  show('play')
  renderScores()
  clearInterval(ticker)
  ticker = setInterval(tick, 50)
  tick()
}
const cells = board => [...board].map((letter, i) => {
  const c = el('div', {className: 'cell', textContent: letter})
  c.style.setProperty('--i', i)
  return c
})

// Time comes from the clock, not from counting ticks, so a paused page catches up.
function tick() {
  const ms = elapsed(), left = Math.ceil((ROUND_MS - ms) / 1000)
  const second = ms < 0 ? Math.floor(ms / 1000) : left
  if (second !== lastSecond) {
    lastSecond = second
    if (ms < 0) {
      $('count').hidden = false
      $('count').replaceChildren(el('span', {textContent: -second}))
      sfx.count(false)
    } else {
      if ($('board').className) { $('board').className = ''; $('count').hidden = true; sfx.count(true) }
      const hurry = left <= 10
      if (hurry && left > 0) sfx.tick()
      document.body.classList.toggle('hurry', hurry)
    }
    $('time').textContent = Math.max(0, Math.min(60, left))
  }
  $('drain').style.transform = `scaleY(${Math.max(0, Math.min(1, ms / ROUND_MS))})`
  if (ms >= ROUND_MS) finish()
}

function finish() {
  clearInterval(ticker)
  round.over = true
  finger = null
  setPath([])
  sfx.end()
  net?.send(doneMessage(), {sure: true})
  round.solution = words.solve(round.board)
  show('results')
  renderResults()
}

const playing = () => screen === 'play' && !round.over && elapsed() >= 0 && elapsed() < ROUND_MS

function renderScores() {
  const list = everyone(), best = Math.max(2000, ...list.map(p => p.score)), box = $('scores')
  for (const p of list) {
    let row = [...box.children].find(r => r.dataset.id === p.id)
    if (!row) {
      row = el('div', {className: 'score'}, el('i'), el('span', {className: 'n'}), el('span', {className: 'v'}))
      row.dataset.id = p.id
      row.style.setProperty('--c', `var(--p${p.colour})`)
      box.append(row)
    }
    row.classList.toggle('away', !!p.away)
    row.querySelector('i').style.transform = `scaleX(${p.score / best})`
    row.querySelector('.n').textContent = `${p.name}${p.away ? ' (lost signal)' : ''} · ${p.count} ${p.count === 1 ? 'word' : 'words'}`
    row.querySelector('.v').textContent = fmt(p.score)
    if (p.bump) { p.bump = false; row.classList.remove('bump'); void row.offsetWidth; row.classList.add('bump') }
  }
  for (const row of [...box.children]) if (row.dataset.id !== 'me' && !others.has(row.dataset.id)) row.remove()
}

const line = p => p.map(c => `${(c % SIZE) * 100 + 50},${Math.floor(c / SIZE) * 100 + 50}`).join(' ')
// Colours the word as you make it: green once it counts, amber if you already have it.
function setPath(next) {
  path = [...next]
  const word = path.map(c => round.board[c]).join('')
  const state = !words.has(word) ? '' : round.found.includes(word) ? 'had' : 'valid'
  const board = $('board').children
  for (let i = 0; i < board.length; i++) board[i].classList.toggle('on', path.includes(i))
  wrap.dataset.state = state
  $('trail').firstElementChild.setAttribute('points', line(path))
  if (path.length) $('word').replaceChildren(el('span', {className: 'live ' + state, textContent: word}))
}

function submit() {
  const used = path, word = path.map(c => round.board[c]).join('')
  setPath([])
  typed = ''
  if (!playing() || used.length < 2) { $('word').replaceChildren(); return }
  const verdict = round.found.includes(word) ? 'dupe' : words.has(word) ? 'good' : 'bad'
  const label = el('span', {className: verdict, textContent: verdict === 'dupe' ? `${word}: already found` : word})
  if (verdict === 'bad' && word.length < MIN_LENGTH) label.textContent = `${MIN_LENGTH}+ letters`
  if (verdict === 'good') label.append(el('b', {textContent: '+' + fmt(points(word))}))
  $('word').replaceChildren(label)
  if (verdict !== 'dupe') for (const c of used) {
    const cell = $('board').children[c]
    cell.classList.add(verdict)
    setTimeout(() => cell.classList.remove(verdict), 260)
  }
  if (verdict !== 'good') { sfx.bad(); return }
  sfx.good(word.length)
  round.found.push(word)
  me.score = total(round.found)
  me.count = round.found.length
  me.bump = true
  $('found').prepend(el('span', {textContent: word}))
  renderScores()
  net?.send({t: 'score', n: round.n, r: round.r, score: me.score, count: me.count})
}

// Dragging. The board is measured once per swipe so moving never forces a re-layout.
let finger = null, swipe = null, box = null
const wrap = $('board-wrap')
const at = e => [(e.clientX - box.left) / box.width * SIZE, (e.clientY - box.top) / box.height * SIZE]
wrap.addEventListener('pointerdown', e => {
  if (!playing() || finger !== null) return
  e.preventDefault()
  finger = e.pointerId
  try { wrap.setPointerCapture(finger) } catch { /* pointer already gone */ }
  box = wrap.getBoundingClientRect()
  swipe = new Swipe(at(e))
  setPath(swipe.path)
  if (path.length) sfx.tile(1)
})
wrap.addEventListener('pointermove', e => {
  if (e.pointerId !== finger || !playing()) return
  const before = path.length
  if (!swipe.move(at(e))) return
  setPath(swipe.path)
  if (path.length > before) sfx.tile(path.length)
})
const lift = e => { if (e.pointerId === finger) { finger = null; submit() } }
wrap.addEventListener('pointerup', lift)
wrap.addEventListener('pointercancel', lift)
wrap.addEventListener('touchstart', e => e.preventDefault(), {passive: false}) // iPhone magnifier and edge swipes
document.addEventListener('gesturestart', e => e.preventDefault()) // iPhone pinch zoom

// Typing, for laptops.
addEventListener('keydown', e => {
  if (!playing() || finger !== null || e.ctrlKey || e.metaKey || e.altKey) return
  if (e.key === 'Enter') { e.preventDefault(); return submit() }
  const next = e.key === 'Backspace' ? typed.slice(0, -1) : e.key === 'Escape' ? '' : /^[a-z]$/i.test(e.key) ? typed + e.key.toLowerCase() : null
  if (next === null) return
  e.preventDefault()
  const found = next ? trace(round.board, next) : []
  if (!found) return
  typed = next
  setPath(found)
  if (!found.length) $('word').replaceChildren()
})

// ---- results --------------------------------------------------------------------
function renderResults() {
  const waiting = [...others.values()].filter(p => !p.words && !p.away)
  const list = everyone().map(p => ({...p, words: p === me ? round.found : p.words}))
  const top = Math.max(...list.map(p => p.score)), winners = list.filter(p => p.score === top)
  $('verdict').textContent = waiting.length ? 'Time!'
    : list.length === 1 ? `${fmt(me.score)} points`
    : winners.length > 1 ? 'It’s a draw'
    : winners[0].id === 'me' ? 'You win!' : `${winners[0].name} wins`
  if ($('mini').dataset.board !== round.board) {
    $('mini').dataset.board = round.board
    $('mini').replaceChildren(...cells(round.board))
    trail([])
  }
  const row = (word, i, shared) => {
    const b = el('button', {className: 'w' + (shared ? ' shared' : '')}, el('span', {textContent: word}), el('small', {textContent: fmt(points(word))}))
    b.style.setProperty('--i', Math.min(i, 20))
    b.onclick = () => {
      document.querySelectorAll('.w.sel').forEach(n => n.classList.remove('sel'))
      b.classList.add('sel')
      trail(round.solution.get(word) ?? [])
      $('replay').scrollIntoView({block: 'nearest', behavior: 'smooth'})
    }
    return b
  }
  const best = (a, b) => points(b) - points(a) || a.localeCompare(b)
  $('columns').replaceChildren(...list.sort((a, b) => b.score - a.score).map(p => {
    const col = el('div', {className: 'col'})
    col.style.setProperty('--c', `var(--p${p.colour})`)
    col.append(el('header', {}, el('span', {textContent: p.id === 'me' && list.length > 1 ? `${p.name} (you)` : p.name}),
      el('b', {textContent: fmt(p.score)}), el('small', {textContent: `${p.count} ${p.count === 1 ? 'word' : 'words'}`})))
    if (p.words) col.append(...[...p.words].sort(best).map((w, i) =>
      row(w, i, list.some(o => o.id !== p.id && o.words?.includes(w)))))
    else col.append(el('p', {textContent: p.away ? 'Lost signal before the reveal' : 'Waiting for their words…'}))
    return col
  }))
  const got = new Set(list.flatMap(p => p.words ?? []))
  const missed = waiting.length ? [] : [...round.solution.keys()].filter(w => common.has(w) && !got.has(w)).sort(best).slice(0, 12)
  $('missed').hidden = !missed.length
  $('missed').replaceChildren(el('h3', {textContent: list.length > 1 ? 'Nobody found' : 'You missed'}), el('div', {}, ...missed.map((w, i) => row(w, i, false))))
}
function trail(p) {
  $('replay').querySelector('polyline').setAttribute('points', line(p))
  ;[...$('mini').children].forEach((c, i) => c.classList.toggle('on', p.includes(i)))
}

// ---- buttons --------------------------------------------------------------------
function saveName() {
  me.name = $('name').value.trim().slice(0, 14) || me.name || NAMES[Math.floor(Math.random() * NAMES.length)]
  $('name').value = me.name
  localStorage.setItem('sixty-name', me.name)
}
$('create').onclick = () => { saveName(); enterRoom(newCode()) }
$('solo').onclick = () => { saveName(); leaveRoom(); round = null; startRound() }
$('join').onsubmit = e => {
  e.preventDefault()
  const value = cleanCode($('code').value)
  if (value.length !== 6) return say('Room codes have six characters.')
  saveName()
  $('code').blur()
  enterRoom(value)
}
$('start').onclick = $('again').onclick = startRound
$('invite').onclick = async () => {
  const url = inviteLink(code)
  try {
    if (navigator.share) await navigator.share({title: 'Sixty', text: 'Race me at Sixty', url})
    else { await navigator.clipboard.writeText(url); $('invite').textContent = 'Link copied' }
  } catch (e) { if (e.name !== 'AbortError') say(url) }
}
for (const b of document.querySelectorAll('.leave')) b.onclick = goHome
function renderMute() {
  $('mute').innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h4l5 4V5L8 9z" fill="currentColor"/><path d="${isMuted() ? 'M17 9.5l5 5m0-5l-5 5' : 'M16.5 9a4 4 0 010 6M19 6.5a8 8 0 010 11'}"/></svg>`
  $('mute').ariaPressed = String(!isMuted())
}
$('mute').onclick = () => { setMuted(!isMuted()); renderMute() }
renderMute()
addEventListener('pointerdown', unlock)
addEventListener('pointerup', unlock) // iPhones only accept the end of a tap

// Keep the phone awake while waiting or playing.
let lock
const awake = async () => { try { if (!document.hidden) lock = await navigator.wakeLock?.request('screen') } catch { /* optional */ } }
addEventListener('pointerup', () => { if (!lock || lock.released) awake() })

$('name').value = me.name
function openLink() {
  const value = cleanCode(location.hash.slice(1))
  if (value.length !== 6 || (value === code && net)) return
  if (localStorage.getItem('sixty-name')) { me.name = localStorage.getItem('sixty-name'); return enterRoom(value) }
  $('code').value = value
  say('You’ve been invited. Add your name, then tap Join.')
  $('name').focus()
}
addEventListener('hashchange', openLink)
openLink()
