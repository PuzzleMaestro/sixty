// Peer-to-peer room. Public Nostr relays introduce the phones to each other; after that
// everything goes directly between them over WebRTC data channels.
import {joinRoom, qrcode} from '../vendor/p2p.js'

const APP_ID = 'goldstraw-sixty-word-game-v1'
const ALPHABET = 'BCDFGHJKLMNPQRSTVWXYZ23456789' // no vowels or lookalikes
export const MAX_PLAYERS = 8

export const newCode = () =>
  [...crypto.getRandomValues(new Uint8Array(6))].map(n => ALPHABET[n % ALPHABET.length]).join('')
export const cleanCode = text => text.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6)
export const inviteLink = code => `${location.origin}${location.pathname}#${code}`

export function qrSvg(text) {
  const qr = qrcode(0, 'M')
  qr.addData(text)
  qr.make()
  return qr.createSvgTag({cellSize: 4, margin: 2, scalable: true})
}

/**
 * handlers: onJoin(id), onLeave(id), onMessage(id, message), onTrouble(text)
 * Returns {send(message, to?), leave()}.
 */
export function connect(code, handlers) {
  let room, action, live = false, hiddenAt = 0, joining = Promise.resolve()

  const open = () => {
    const mine = room = joinRoom({appId: APP_ID, maxUsers: MAX_PLAYERS}, code)
    const current = fn => (...args) => { if (room === mine && live) fn(...args) }
    action = mine.makeAction('m')
    action.onMessage(current((data, {userId}) => handlers.onMessage(userId, data)))
    mine.onUserJoin(current(({userId}) => handlers.onJoin(userId)))
    mine.onUserLeave(current(({userId}) => handlers.onLeave(userId)))
    mine.onError(current(e => {
      console.warn('room error', e.code, e.message)
      if (e.code === 'room-full') handlers.onTrouble('That room is full.')
      if (e.code === 'peer-connect-failed' && !peers().length)
        handlers.onTrouble('Found a player, but your networks won’t connect directly. Try both joining the same Wi-Fi.')
    }))
  }
  const peers = () => Object.keys(room?.getPeers() ?? {})

  // Phones freeze a page while you're off sending the invite, which can kill the
  // introduction sockets. If nobody is connected when we come back, start afresh.
  const visibility = () => {
    if (document.hidden) { hiddenAt = Date.now(); return }
    if (!live || peers().length || Date.now() - hiddenAt < 4000) return
    const old = room
    room = null
    joining = joining.then(() => old?.leave()).catch(() => {}).then(() => { if (live) open() })
  }
  document.addEventListener('visibilitychange', visibility)
  live = true
  open()

  return {
    send(message, to) {
      if (!room || !peers().length) return
      const target = to && Object.entries(room.getPeers()).filter(([, p]) => p.userId === to).map(([id]) => id)
      Promise.resolve(action.send(message, target ? {target} : {})).catch(e => console.warn('send failed', e))
    },
    leave() {
      live = false
      document.removeEventListener('visibilitychange', visibility)
      joining.then(() => room?.leave()).catch(() => {})
    }
  }
}
