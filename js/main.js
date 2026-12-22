import {Lexicon, SIZE, CELLS, MIN_LENGTH, points, trace} from './words.js'
import {Swipe} from './swipe.js'
import {MODES, TWISTS, POWERS, planRound, seeded, goldAt, setAt, crumble, worth, sum, pooled,
  MAX_TIMES, firstTarget, nextTarget, sides, targets} from './rules.js'
import {connect, newCode, cleanCode, inviteLink, qrSvg, myId, MAX_PLAYERS} from './net.js'
import {sfx, unlock, isMuted, setMuted} from './sound.js'
import {ICONS} from './icons.js'

// ?secs=15 makes short rounds for testing. Whoever presses Start sets the length for all.
const ROUND_MS = Math.min(120, Math.max(8, Number(new URLSearchParams(location.search).get('secs')) || 60)) * 1000
const COUNTDOWN_MS = 5000
const $ = id => document.getElementById(id)
const fmt = n => n.toLocaleString('en-GB')
const plural = n => `${n} ${n === 1 ? 'word' : 'words'}`
const el = (tag, props = {}, ...kids) => {
  const node = Object.assign(document.createElement(tag), props)
  node.append(...kids)
  return node
}
const icon = (name, cls = '') => el('span', {className: 'icon ' + cls, innerHTML: ICONS[name]})
const tint = (node, colour) => { node.style.setProperty('--c', `var(--p${colour})`); return node }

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
const blank = () => ({score: 0, count: 0, finds: [], done: false})
const me = {id: myId, name: localStorage.getItem('sixty-name') || '', colour: 0, ...blank()}
const others = new Map() // id -> same shape, plus away
let net = null, code = '', round = null, screen = 'home', nudge = localStorage.getItem('sixty-nudge') !== '0'
// The lobby's settings are shared. The latest change wins; ties go to the higher id.
let lobby = {mode: 'versus', teams: {}, stamp: 0, by: ''}
const everyone = () => [me, ...others.values()]
const find = id => (id === myId ? me : others.get(id))
const nameOf = id => (id === myId ? 'You' : others.get(id)?.name ?? 'Someone')
const TEAM_NAMES = ['Plum', 'Cherry']

function show(name) {
  screen = name
  document.body.dataset.screen = name
  for (const s of document.querySelectorAll('.screen')) s.hidden = s.id !== name
  if (name !== 'play') { document.body.classList.remove('hurry'); $('drain').style.transform = '' }
  if (name === 'home' || name === 'lobby') delete document.documentElement.dataset.twist
  if (name !== 'results') $('confetti').replaceChildren()
  scrollTo(0, 0)
}
function say(message) { $('home-notice').textContent = $('lobby-notice').textContent = message }

// ---- room -----------------------------------------------------------------------
// Any player can start a round. If two people press Start together, both phones settle on
// the same one because rounds are ordered: higher number wins, then the higher random tag.
const newer = (a, b) => !b || a.n > b.n || (a.n === b.n && a.r > b.r)
const same = (a, b) => a && b && a.n === b.n && a.r === b.r
const elapsed = () => Date.now() - round.startsAt
const SHARED = ['n', 'r', 'len', 'step', 'mode', 'board', 'gold', 'sets', 'teams', 'prior', 'target', 'cleared']
const roundMessage = () => ({...Object.fromEntries(SHARED.map(k => [k, round[k]])), ms: elapsed()})
const scoreMessage = () => ({t: 'score', n: round.n, r: round.r, score: me.score, count: me.count,
  // Words stay secret until the end, except when everyone is on the same side.
  finds: round.mode === 'together' ? me.finds.map(({w, x}) => ({w, x})) : undefined})
const doneMessage = () => ({t: 'done', n: round.n, r: round.r, finds: me.finds})
const hello = () => ({t: 'hi', name: me.name, lobby, round: round && !round.over ? roundMessage() : null,
  live: round && !round.over ? scoreMessage() : null})

function player(id) {
  if (!others.has(id)) {
    const taken = new Set(everyone().map(p => p.colour))
    const colour = [...Array(MAX_PLAYERS).keys()].find(c => !taken.has(c)) ?? 0
    others.set(id, {id, name: 'Player', away: false, colour, ...blank()})
  }
  return others.get(id)
}
const number = v => (Number.isFinite(v) ? Math.max(0, Math.min(v, 1e7)) : 0)

function receive(id, msg) {
  if (!msg || typeof msg !== 'object') return
  const p = player(id)
  p.away = false
  if (msg.t === 'hi') {
    p.name = String(msg.name || 'Player').slice(0, 14)
    takeLobby(msg.lobby)
    if (msg.round) takeRound(msg.round)
    if (msg.live) takeScore(p, msg.live)
  } else if (msg.t === 'lobby') takeLobby(msg.lobby)
  else if (msg.t === 'round') takeRound(msg)
  else if (msg.t === 'score') takeScore(p, msg)
  else if (msg.t === 'power' && same(msg, round) && POWERS[msg.kind] && Array.isArray(msg.to)) takePower(msg.kind, id, msg.to)
  else if (msg.t === 'done' && same(msg, round) && Array.isArray(msg.finds)) {
    p.finds = checked(msg.finds)
    p.done = true
    p.score = sum(p.finds)
    p.count = p.finds.length
    if (screen === 'results') renderResults()
  }
  renderRoom()
}
// Other phones' lists are checked here: real words, once each, spelled by the tiles given.
function checked(list) {
  const seen = new Set()
  return list.slice(0, 300).filter(f => {
    const board = f?.b ?? round.board
    if (typeof f?.w !== 'string' || seen.has(f.w) || !words?.has(f.w)) return false
    if (!/^[a-z]{16}$/.test(board) || !Array.isArray(f.p) || f.p.map(c => board[c]).join('') !== f.w) return false
    if (!TWISTS[round.step].crumble && board !== round.board) return false
    seen.add(f.w)
    f.x = [1, 2, 4].includes(f.x) ? f.x : 1
    return true
  })
}
function takeScore(p, msg) {
  if (!same(msg, round) || p.done || !(msg.count >= p.count)) return // late copies are ignored
  if (msg.score > p.score) p.bump = true
  p.score = number(msg.score)
  p.count = number(msg.count)
  if (round.mode === 'together' && Array.isArray(msg.finds)) {
    const had = new Set(p.finds.map(f => f.w))
    p.finds = msg.finds.filter(f => words?.has(f?.w)).map(f => ({w: f.w, x: number(f.x) || 1}))
    for (const f of p.finds) if (!had.has(f.w)) addFound(f.w, p)
  }
}
function takeLobby(next) {
  if (!next || !MODES[next.mode] || typeof next.teams !== 'object') return
  if (next.stamp < lobby.stamp || (next.stamp === lobby.stamp && !(String(next.by) > lobby.by))) return
  lobby = {mode: next.mode, teams: next.teams ?? {}, stamp: number(next.stamp), by: String(next.by)}
}
function changeLobby(change) {
  lobby = {...lobby, ...change, stamp: lobby.stamp + 1, by: myId}
  net?.send({t: 'lobby', lobby}, {sure: true})
  renderRoom()
}
const cellList = (v, max) => Array.isArray(v) && v.length <= max && v.every(c => Number.isInteger(c) && c >= 0 && c < CELLS)
async function takeRound(m) {
  if (!/^[a-z]{16}$/.test(m.board) || !Number.isFinite(m.ms) || !(m.len >= 8000 && m.len <= 120000) || m.ms > m.len - 2000) return
  if (!TWISTS[m.step] || !MODES[m.mode] || !cellList(m.gold, 6) || !Array.isArray(m.sets)) return
  if (!m.sets.every(s => cellList(s?.cells, 3) && POWERS[s.kind])) return
  const startsAt = Date.now() - m.ms
  if (!newer(m, round) || !(await dictionary()) || !net || !newer(m, round)) return
  begin({...Object.fromEntries(SHARED.map(k => [k, m[k]])), teams: m.teams ?? {}, prior: m.prior ?? {}, startsAt})
}

function reset() {
  others.clear()
  round = null
  lobby = {mode: 'versus', teams: {}, stamp: 0, by: ''}
  Object.assign(me, blank())
}
function enterRoom(value) {
  leaveRoom()
  code = value
  reset()
  history.replaceState(null, '', location.pathname + location.search + '#' + code)
  $('room-code').textContent = code
  $('qr').innerHTML = qrSvg(inviteLink(code))
  say('Waiting for someone to join…')
  $('invite').textContent = 'Send link'
  show('lobby')
  renderRoom()
  net = connect(code, {
    onJoin(id) {
      player(id).away = false
      net?.send(hello(), {to: id})
      if (round?.over) net?.send(doneMessage(), {to: id})
      renderRoom()
    },
    onLeave(id) {
      const p = others.get(id)
      if (!p) return
      // Mid-game they may just have lost signal, so keep their score on the board.
      if (screen === 'lobby') { others.delete(id); if (!others.size) say('Waiting for someone to join…') }
      else p.away = true
      renderRoom()
      if (screen === 'results') renderResults()
    },
    onMessage: receive,
    onTrouble: say,
    onPath: () => { if (screen === 'lobby') renderRoom() }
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
  reset()
  code = ''
  history.replaceState(null, '', location.pathname + location.search)
  say('')
  show('home')
}

const lobbyTeams = () => sides(everyone().map(p => p.id), lobby.teams)
function renderRoom() {
  if (screen === 'play') return renderScores()
  if (screen !== 'lobby') return
  const alone = others.size === 0
  for (const id of ['modes', 'mode-about', 'start']) $(id).hidden = alone
  document.querySelector('.switch').hidden = alone
  $('qr').hidden = !alone
  $('modes').replaceChildren(...Object.entries(MODES).map(([id, m]) => {
    const b = el('button', {textContent: m.name, onclick: () => changeLobby({mode: id})})
    b.setAttribute('role', 'radio')
    b.ariaChecked = String(id === lobby.mode)
    return b
  }))
  $('mode-about').textContent = MODES[lobby.mode].about
  const teams = lobbyTeams(), split = lobby.mode === 'teams' && !alone
  const chip = p => {
    const c = el(split ? 'button' : 'span', {className: 'chip', textContent: p === me ? `${p.name} (you)` : p.name})
    if (split) c.onclick = () => changeLobby({teams: {...teams, [p.id]: 1 - teams[p.id]}})
    return tint(c, split ? teams[p.id] : p.colour)
  }
  $('players').className = split ? 'split' : ''
  $('players').replaceChildren(...(split
    ? [0, 1].map(t => tint(el('div', {className: 'side'}, el('b', {textContent: TEAM_NAMES[t]}), ...everyone().filter(p => teams[p.id] === t).map(chip)), t))
    : everyone().map(chip)))
  $('start').disabled = split && new Set(Object.values(teams)).size < 2
  if (!alone) say($('start').disabled ? 'Each side needs at least one player.'
    : [...others.keys()].every(id => net?.isDirect(id)) ? 'Connected directly, phone to phone.' : 'Connected through a relay. Good to play.')
}

// ---- rounds ---------------------------------------------------------------------
let ticker, path = [], typed = '', lastSecond = null, tiles = [], lastFind = 0, fx = {}, offerSeen = -1, hinted = ''

const twist = () => TWISTS[round.step]
const lastStep = () => round.step === TWISTS.length - 1
const groupScore = () => pooled(everyone().map(p => p.finds))
const cleared = () => groupScore() >= round.target

async function startRound() {
  if (!(await dictionary())) return
  const going = round && !(round.over && lastStep()) && (round.over || screen === 'play')
  const step = going ? round.step + 1 : 0
  const mode = going ? round.mode : net ? lobby.mode : 'together'
  const ids = everyone().map(p => p.id)
  const prior = going ? Object.fromEntries(everyone().map(p => [p.id, totalOf(p)])) : {}
  // The finale pays double, so its target is raised for that round only.
  let target = round?.mode === 'together' && round.over ? nextTarget(round.target / (twist().times ?? 1), cleared()) : firstTarget(ids.length)
  target = Math.round(target * (TWISTS[step].times ?? 1) / 100) * 100
  begin({...planRound({step, mode, common}), n: (round?.n ?? 0) + 1, r: Math.floor(Math.random() * 1e9), len: ROUND_MS,
    teams: going ? {...lobbyTeams(), ...round.teams} : lobbyTeams(), prior, target,
    cleared: going && mode === 'together' ? round.cleared + (cleared() ? 1 : 0) : 0, startsAt: Date.now() + COUNTDOWN_MS})
  net?.send({t: 'round', ...roundMessage()}, {sure: true})
}
const totalOf = p => number(round.prior[p.id]) + p.score
const teamOf = p => round.teams[p.id] ?? 0

function begin(next) {
  round = {...next, over: false, live: next.board, moves: 0, claimed: new Set()}
  Object.assign(me, blank())
  for (const [id, p] of others) {
    if (p.away) others.delete(id)
    else Object.assign(p, blank())
  }
  fx = {}
  finger = null
  lastSecond = null
  offerSeen = -1
  lastFind = Date.now() + Math.max(0, -elapsed())
  document.documentElement.dataset.twist = twist().id
  document.querySelector('meta[name=theme-color]').content = getComputedStyle(document.documentElement).getPropertyValue('--sun').trim()
  tiles = [...round.board].map((letter, i) => tile(letter, i))
  tiles.forEach((t, i) => { t.classList.add('dealt'); t.style.setProperty('--i', i) })
  $('board').className = 'facedown'
  $('board').replaceChildren(...tiles)
  setPath([])
  for (const id of ['word', 'found', 'scores', 'toasts', 'fx']) $(id).replaceChildren()
  $('intro').hidden = false
  $('intro').replaceChildren(icon(twist().id), el('b', {textContent: twist().name}), el('p', {textContent: twist().about}), el('em'))
  $('offer').hidden = true
  show('play')
  renderScores()
  clearInterval(ticker)
  ticker = setInterval(tick, 50)
  tick()
}
function tile(letter, i, row = Math.floor(i / SIZE)) {
  const t = el('div', {className: 'tile'}, el('div', {className: 'cell', textContent: letter}))
  t.style.setProperty('--x', i % SIZE)
  t.style.setProperty('--y', row)
  return t
}

// Time comes from the clock, not from counting ticks, so a paused page catches up.
function tick() {
  const ms = elapsed(), left = Math.ceil((round.len - ms) / 1000), now = Date.now()
  const second = ms < 0 ? Math.floor(ms / 1000) : left
  if (second !== lastSecond) {
    lastSecond = second
    if (ms < 0) {
      if (-second <= 3) { $('intro').querySelector('em').textContent = -second; sfx.count(false) }
    } else {
      if ($('board').className) { $('board').className = ''; $('intro').hidden = true; tiles.forEach(t => t.classList.remove('dealt')); sfx.count(true) }
      const hurry = left <= 10
      if (hurry && left > 0) sfx.tick()
      document.body.classList.toggle('hurry', hurry)
    }
    $('time').textContent = Math.max(0, Math.min(Math.round(round.len / 1000), left))
  }
  $('drain').style.transform = `scaleY(${Math.max(0, Math.min(1, ms / round.len))})`
  if (ms >= round.len) return finish()
  if (ms < 0) return
  const gold = goldAt(round, ms), set = setAt(round, ms), offer = set && !round.claimed.has(set.index) ? set : null
  tiles.forEach((t, i) => {
    t.classList.toggle('gold', i === gold)
    t.classList.toggle('charged', !!offer?.cells.includes(i))
  })
  $('offer').hidden = !offer
  if (offer) {
    if (offerSeen !== offer.index) {
      offerSeen = offer.index
      $('offer').className = POWERS[offer.kind].help ? 'help' : 'harm'
      $('offer').firstElementChild.innerHTML = ICONS[offer.kind]
      $('offer').querySelector('b').textContent = POWERS[offer.kind].name
      sfx.offer()
    }
    $('offer').lastElementChild.style.transform = `scaleX(${offer.left})`
  }
  const on = kind => (fx[kind] ?? 0) > now
  wrap.classList.toggle('frozen', on('freeze'))
  wrap.classList.toggle('flipped', on('flip'))
  wrap.classList.toggle('inked', on('ink'))
  document.body.classList.toggle('doubled', on('double'))
  // A nudge lights the first tile of an easy word, then two more if that wasn't enough.
  const stuck = now - lastFind, shown = on('reveal') ? fx.path : nudge && stuck > 11_000 ? hintPath().slice(0, stuck > 17_000 ? 3 : 1) : []
  const key = shown.join()
  if (key !== hinted) { hinted = key; tiles.forEach((t, i) => t.classList.toggle('hint', shown.includes(i))) }
}
let hintFor = '', hintCache = []
function hintPath(long = false) {
  const mine = new Set(everyone().flatMap(p => (p === me || round.mode === 'together' ? p.finds.map(f => f.w) : [])))
  const key = `${round.r} ${round.live} ${mine.size} ${long}`
  if (key !== hintFor) {
    hintFor = key
    const open = [...common.solve(round.live)].filter(([w]) => !mine.has(w)).sort((a, b) => a[0].length - b[0].length)
    const good = long ? open.filter(([w]) => w.length >= 5 && w.length <= 7) : open
    hintCache = (good[Math.floor(good.length * (long ? 0.6 : 0.1))] ?? open[0])?.[1] ?? []
  }
  return hintCache
}

function finish() {
  clearInterval(ticker)
  round.over = true
  finger = null
  me.done = true
  setPath([])
  document.body.classList.remove('doubled')
  wrap.className = ''
  sfx.end()
  net?.send(doneMessage(), {sure: true})
  round.solution = common.solve(round.board)
  party = false
  show('results')
  renderResults()
}
const playing = () => screen === 'play' && !round.over && elapsed() >= 0 && elapsed() < round.len
const canMove = () => playing() && !((fx.freeze ?? 0) > Date.now())

// ---- power-ups ------------------------------------------------------------------
function claim(set) {
  round.claimed.add(set.index)
  const teams = Object.fromEntries(everyone().map(p => [p.id, teamOf(p)]))
  const to = targets(set.kind, round.mode, myId, everyone().filter(p => !p.away), teams)
  net?.send({t: 'power', n: round.n, r: round.r, kind: set.kind, to}, {sure: false})
  takePower(set.kind, myId, to)
}
function takePower(kind, by, to) {
  if (!playing()) return
  const power = POWERS[kind], mine = to.includes(myId), now = Date.now()
  const who = to.length === 1 ? (to[0] === myId ? 'you' : nameOf(to[0])) : round.mode === 'teams' && !power.help ? `the ${TEAM_NAMES[teamOf(find(to[0]) ?? me)]} team` : 'everyone'
  toast(kind, power.help ? `${nameOf(by)} ${power.verb}` : to.length ? `${nameOf(by)} ${power.verb} ${who}` : `${nameOf(by)} hit nobody`, mine)
  if (!mine) return
  if (!power.help) {
    // One attack at a time, so three rivals can't pile on.
    if (['freeze', 'ink', 'flip'].some(k => (fx[k] ?? 0) > now)) return
    if (kind !== 'ink' && finger !== null) { finger = null; setPath([]) }
    sfx.hit()
  } else sfx.power()
  if (kind === 'reveal') fx.path = [...hintPath(true)]
  if (kind === 'ink') splat()
  fx[kind] = now + power.ms
}
function toast(kind, message, mine) {
  const t = el('div', {className: `toast ${POWERS[kind].help ? 'help' : 'harm'}${mine ? ' mine' : ''}`}, icon(kind), el('span', {textContent: message}))
  $('toasts').append(t)
  while ($('toasts').children.length > 2) $('toasts').firstChild.remove()
  setTimeout(() => t.remove(), 2600)
}
function splat() {
  const spots = Array.from({length: CELLS}, (_, i) => i).sort(() => Math.random() - 0.5).slice(0, 5)
  $('fx').replaceChildren(...spots.map((c, i) => {
    const s = el('i')
    s.style.cssText = `left:${(c % SIZE) * 25 - 4}%;top:${Math.floor(c / SIZE) * 25 - 4}%;rotate:${Math.floor(Math.random() * 360)}deg;--i:${i}`
    return s
  }))
}

// ---- scores ---------------------------------------------------------------------
function rows() {
  if (round.mode === 'together') {
    const score = groupScore()
    return [{id: 'all', label: others.size ? 'All of you' : 'You', score, colour: 3, full: score / round.target, value: `${fmt(score)} / ${fmt(round.target)}`}]
  }
  const list = round.mode === 'teams'
    ? [0, 1].map(t => {
      const team = everyone().filter(p => teamOf(p) === t)
      return {id: 't' + t, label: team.map(p => (p === me ? 'You' : p.name)).join(', ') || TEAM_NAMES[t], score: sumOf(team, p => p.score), colour: t, bump: team.some(p => p.bump)}
    })
    : everyone().map(p => ({id: p.id, label: p === me ? 'You' : p.name, score: p.score, colour: p.colour, away: p.away, bump: p.bump}))
  const best = Math.max(2000, ...list.map(r => r.score))
  return list.map(r => ({...r, full: r.score / best, value: fmt(r.score)}))
}
const sumOf = (list, f) => list.reduce((t, p) => t + f(p), 0)
function renderScores() {
  const box = $('scores'), list = rows()
  box.className = list.length > 2 ? 'pairs' : ''
  for (const r of list) {
    let row = [...box.children].find(n => n.dataset.id === r.id)
    if (!row) {
      row = tint(el('div', {className: 'score'}, el('i'), el('span', {className: 'n'}), el('span', {className: 'v'})), r.colour)
      row.dataset.id = r.id
      box.append(row)
    }
    row.classList.toggle('away', !!r.away)
    row.classList.toggle('made', round.mode === 'together' && r.full >= 1)
    row.querySelector('i').style.transform = `scaleX(${Math.min(1, r.full)})`
    row.querySelector('.n').textContent = r.label + (r.away ? ' (lost signal)' : '')
    row.querySelector('.v').textContent = r.value
    if (r.bump) { row.classList.remove('bump'); void row.offsetWidth; row.classList.add('bump') }
  }
  for (const p of everyone()) p.bump = false
  for (const n of [...box.children]) if (!list.some(r => r.id === n.dataset.id)) n.remove()
}
function addFound(word, p) {
  const s = el('span', {textContent: word})
  if (round.mode === 'together' && others.size) tint(s, p.colour).className = 'by'
  $('found').prepend(s)
}

// ---- making words ---------------------------------------------------------------
const line = p => p.map(c => `${(c % SIZE) * 100 + 50},${Math.floor(c / SIZE) * 100 + 50}`).join(' ')
const has = w => me.finds.some(f => f.w === w)
// Colours the word as you make it: green once it counts, amber if you already have it.
function setPath(next) {
  path = [...next]
  const word = path.map(c => round.live[c]).join('')
  const state = !words.has(word) ? '' : has(word) ? 'had' : 'valid'
  tiles.forEach((t, i) => t.classList.toggle('on', path.includes(i)))
  wrap.dataset.state = state
  $('trail').firstElementChild.setAttribute('points', line(path))
  if (path.length) $('word').replaceChildren(el('span', {className: 'live ' + state, textContent: word}))
}

function submit() {
  const used = path, word = path.map(c => round.live[c]).join('')
  setPath([])
  typed = ''
  if (!canMove() || used.length < 2) { $('word').replaceChildren(); return }
  const verdict = has(word) ? 'dupe' : words.has(word) ? 'good' : 'bad'
  const label = el('span', {className: verdict, textContent: verdict === 'dupe' ? `${word}: already found` : word})
  if (verdict === 'bad' && word.length < MIN_LENGTH) label.textContent = `${MIN_LENGTH}+ letters`
  if (verdict !== 'good') {
    $('word').replaceChildren(label)
    if (verdict === 'bad') flash(used, 'bad')
    return sfx.bad()
  }
  const ms = elapsed(), gold = used.includes(goldAt(round, ms)), set = setAt(round, ms)
  const x = Math.min(MAX_TIMES, (gold ? 2 : 1) * ((fx.double ?? 0) > Date.now() ? 2 : 1) * (twist().times ?? 1))
  const f = {w: word, p: used, x}
  if (round.live !== round.board) f.b = round.live
  me.finds.push(f)
  me.score = sum(me.finds)
  me.count = me.finds.length
  me.bump = true
  lastFind = Date.now()
  label.append(el('b', {textContent: '+' + fmt(worth(f))}))
  if (gold) label.classList.add('golden')
  $('word').replaceChildren(label)
  sfx.good(word.length + (gold ? 2 : 0))
  if (word.length >= 6) burst(used, gold)
  addFound(word, me)
  if (twist().crumble) fall(used)
  else flash(used, 'good')
  net?.send(scoreMessage())
  if (set && !round.claimed.has(set.index) && set.cells.every(c => used.includes(c))) claim(set)
  renderScores()
}
function flash(cells, cls) {
  for (const t of cells.map(c => tiles[c])) { t.classList.add(cls); setTimeout(() => t.classList.remove(cls), 260) }
}
function burst(cells, gold) {
  for (const c of cells) for (let i = 0; i < 3; i++) {
    const s = el('u'), a = Math.random() * 6.28, d = 40 + Math.random() * 60
    s.style.cssText = `left:${(c % SIZE) * 25 + 12.5}%;top:${Math.floor(c / SIZE) * 25 + 12.5}%;--dx:${Math.cos(a) * d}px;--dy:${Math.sin(a) * d}px;background:${gold ? '#fff3b0' : 'var(--good)'}`
    $('fx').append(s)
    setTimeout(() => s.remove(), 650)
  }
}
function fall(used) {
  const old = tiles, next = crumble(round.live, used, common, seeded(round.r + ++round.moves))
  round.live = next.board
  for (const c of used) { const t = old[c]; t.classList.add('gone'); setTimeout(() => t.remove(), 300) }
  tiles = next.from.map((from, i) => {
    if (from === null) {
      const t = tile(next.board[i], i, Math.floor(i / SIZE) - SIZE) // starts above the board
      $('board').append(t)
      void t.offsetWidth
      t.style.setProperty('--y', Math.floor(i / SIZE))
      return t
    }
    old[from].style.setProperty('--y', Math.floor(i / SIZE))
    return old[from]
  })
}

// Dragging. The board is measured once per swipe so moving never forces a re-layout.
let finger = null, swipe = null, box = null
const wrap = $('board-wrap')
const at = e => {
  const x = (e.clientX - box.left) / box.width * SIZE, y = (e.clientY - box.top) / box.height * SIZE
  return wrap.classList.contains('flipped') ? [SIZE - x, SIZE - y] : [x, y]
}
wrap.addEventListener('pointerdown', e => {
  if (!canMove() || finger !== null) return
  e.preventDefault()
  finger = e.pointerId
  try { wrap.setPointerCapture(finger) } catch { /* pointer already gone */ }
  box = wrap.getBoundingClientRect()
  swipe = new Swipe(at(e))
  setPath(swipe.path)
  if (path.length) sfx.tile(1)
})
wrap.addEventListener('pointermove', e => {
  if (e.pointerId !== finger || !canMove()) return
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
  if (!canMove() || finger !== null || e.ctrlKey || e.metaKey || e.altKey) return
  if (e.key === 'Enter') { e.preventDefault(); return submit() }
  const next = e.key === 'Backspace' ? typed.slice(0, -1) : e.key === 'Escape' ? '' : /^[a-z]$/i.test(e.key) ? typed + e.key.toLowerCase() : null
  if (next === null) return
  e.preventDefault()
  const found = next ? trace(round.live, next) : []
  if (!found) return
  typed = next
  setPath(found)
  if (!found.length) $('word').replaceChildren()
})

// ---- results --------------------------------------------------------------------
let party = false
function renderResults() {
  const mode = round.mode, final = lastStep(), all = everyone()
  const waiting = all.some(p => !p.done && !p.away)
  $('steps').replaceChildren(...TWISTS.map((t, i) => el('li', {className: i < round.step ? 'past' : i === round.step ? 'now' : '', title: t.name}, icon(t.id))))
  let verdict, sub = '', won = false, standings = []
  if (mode === 'together') {
    const score = groupScore(), made = score >= round.target, count = round.cleared + (made ? 1 : 0)
    verdict = made ? 'Target smashed!' : `${fmt(round.target - score)} short`
    sub = `${fmt(score)} of ${fmt(round.target)}` + (final ? `. You cleared ${count} of ${TWISTS.length} rounds.` : made ? '. The next target goes up.' : '. The next target comes down a bit.')
    won = made
  } else {
    // Rounds are for bragging; the match total is what decides it.
    const groups = mode === 'teams'
      ? [0, 1].map(t => ({name: `${TEAM_NAMES[t]} team`, mine: teamOf(me) === t, colour: t, list: all.filter(p => teamOf(p) === t)}))
      : all.map(p => ({name: p.name, mine: p === me, colour: p.colour, list: [p]}))
    standings = groups.map(g => ({...g, now: sumOf(g.list, p => p.score), total: sumOf(g.list, totalOf)})).sort((a, b) => b.total - a.total)
    const key = final ? 'total' : 'now', top = Math.max(...standings.map(g => g[key])), winners = standings.filter(g => g[key] === top)
    const whole = final ? 'the game' : 'the round', w = winners[0]
    won = winners.length === 1 && w.mine
    verdict = winners.length > 1 ? 'It’s a draw' : w.mine ? `${mode === 'teams' ? 'Your team wins' : 'You win'} ${whole}!` : `${w.name} wins ${whole}`
  }
  $('verdict').textContent = waiting ? 'Time!' : verdict
  $('subline').textContent = waiting ? '' : sub
  const best = Math.max(1, ...standings.map(g => g.total))
  $('standings').hidden = !standings.length
  $('standings').replaceChildren(...standings.map(g => {
    const row = tint(el('div', {className: 'score'}, el('i'), el('span', {className: 'n', textContent: g.name + (g.mine && mode === 'versus' ? ' (you)' : '')}),
      el('span', {className: 'v'}, el('small', {textContent: `+${fmt(g.now)} `}), fmt(g.total))), g.colour)
    row.firstChild.style.transform = `scaleX(${g.total / best})`
    return row
  }))
  if ($('mini').dataset.round !== String(round.r)) { $('mini').dataset.round = round.r; trail([], round.board) }
  const row = (word, i, p, board, value, cls = '') => {
    const b = el('button', {className: 'w ' + cls}, el('span', {textContent: word}), el('small', {textContent: value}))
    b.style.setProperty('--i', Math.min(i, 20))
    b.onclick = () => {
      document.querySelectorAll('.w.sel').forEach(n => n.classList.remove('sel'))
      b.classList.add('sel')
      trail(p, board)
      $('replay').scrollIntoView({block: 'nearest', behavior: 'smooth'})
    }
    return b
  }
  const order = (a, b) => worth(b) - worth(a) || a.w.localeCompare(b.w)
  $('columns').replaceChildren(...[...all].sort((a, b) => b.score - a.score).map(p => {
    const col = tint(el('div', {className: 'col'}, el('header', {}, el('span', {textContent: p === me && others.size ? `${p.name} (you)` : p.name}),
      el('b', {textContent: fmt(p.score)}), el('small', {textContent: plural(p.count)}))), mode === 'teams' ? teamOf(p) : p.colour)
    if (p.done) col.append(...[...p.finds].sort(order).map((f, i) => row(f.w, i, f.p, f.b ?? round.board, fmt(worth(f)),
      (f.x > (twist().times ?? 1) ? 'boosted ' : '') + (all.some(o => o !== p && o.finds.some(g => g.w === f.w)) ? 'shared' : ''))))
    else col.append(el('p', {textContent: p.away ? 'Lost signal before the reveal' : 'Waiting for their words…'}))
    return col
  }))
  const got = new Set(all.flatMap(p => p.finds.map(f => f.w)))
  const missed = waiting ? [] : [...round.solution].filter(([w]) => !got.has(w)).sort((a, b) => points(b[0]) - points(a[0])).slice(0, 12)
  $('missed').hidden = !missed.length
  $('missed').replaceChildren(el('h3', {textContent: others.size ? 'Nobody found' : 'You missed'}), el('div', {}, ...missed.map(([w, p], i) => row(w, i, p, round.board, fmt(points(w))))))
  $('again').textContent = final ? 'New game' : `Next: ${TWISTS[round.step + 1].name}`
  if (!waiting && won && !party) { party = true; confetti(final ? 90 : 36); sfx.win() }
}
function trail(p, board) {
  if ($('mini').dataset.board !== board) {
    $('mini').dataset.board = board
    $('mini').replaceChildren(...[...board].map((l, i) => tile(l, i)))
  }
  $('replay').querySelector('polyline').setAttribute('points', line(p))
  ;[...$('mini').children].forEach((c, i) => c.classList.toggle('on', p.includes(i)))
}
function confetti(n) {
  const colours = ['#231b3a', '#fffaf0', '#e8324a', '#0b8457', '#ffd84d']
  $('confetti').replaceChildren(...Array.from({length: n}, (_, i) => {
    const c = el('i')
    c.style.cssText = `left:${Math.random() * 100}%;background:${colours[i % 5]};--sway:${Math.random() * 160 - 80}px;--turn:${Math.random() * 900 - 450}deg;animation-delay:${Math.random() * 0.7}s;animation-duration:${1.8 + Math.random() * 1.6}s`
    return c
  }))
}

// ---- buttons --------------------------------------------------------------------
function saveName() {
  me.name = $('name').value.trim().slice(0, 14) || me.name || NAMES[Math.floor(Math.random() * NAMES.length)]
  $('name').value = me.name
  localStorage.setItem('sixty-name', me.name)
}
$('create').onclick = () => { saveName(); enterRoom(newCode()) }
$('solo').onclick = () => { saveName(); leaveRoom(); reset(); startRound() }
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
    else { await navigator.clipboard.writeText(url); $('invite').textContent = 'Copied' }
  } catch (e) { if (e.name !== 'AbortError') say(url) }
}
$('nudge').checked = nudge
$('nudge').onchange = e => { nudge = e.target.checked; localStorage.setItem('sixty-nudge', nudge ? '1' : '0') }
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
