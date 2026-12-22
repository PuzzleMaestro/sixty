// A small encrypted message channel over public Nostr relays. It carries the game when a
// network (public Wi-Fi, some mobile data) won't let phones connect to each other directly.
import {schnorr} from '../vendor/p2p-2.js'

export const RELAYS = ['wss://relay.primal.net', 'wss://relay.snort.social', 'wss://relay.minibolt.info',
  'wss://nostrelay.circum.space', 'wss://nostr.data.haus', 'wss://relay.angor.io']
const KIND = 25117 // 2xxxx is "ephemeral": relays pass it on without storing it
const utf8 = new TextEncoder()
const hex = bytes => [...bytes].map(b => b.toString(16).padStart(2, '0')).join('')
const sha = async text => new Uint8Array(await crypto.subtle.digest('SHA-256', utf8.encode(text)))
const b64 = bytes => btoa(String.fromCharCode(...bytes))
const unb64 = text => Uint8Array.from(atob(text), c => c.charCodeAt(0))

export function openRelays(room, onMessage) {
  const {secretKey, publicKey} = schnorr.keygen(), pubkey = hex(publicKey)
  const sockets = new Map(), seen = new Set()
  let closed = false
  const keys = Promise.all([
    sha(`${room}:topic`).then(b => hex(b.slice(0, 16))),
    sha(`${room}:key`).then(b => crypto.subtle.importKey('raw', b, 'AES-GCM', false, ['encrypt', 'decrypt']))
  ])

  async function open(url, wait = 1000) {
    const [topic] = await keys
    if (closed) return
    const ws = new WebSocket(url)
    sockets.set(url, ws)
    ws.onopen = () => {
      wait = 1000
      ws.send(JSON.stringify(['REQ', 'sixty', {kinds: [KIND], '#x': [topic], since: Math.floor(Date.now() / 1000) - 60}]))
      onOpen()
    }
    ws.onmessage = e => receive(e.data)
    ws.onclose = () => {
      if (closed || sockets.get(url) !== ws) return
      setTimeout(() => { if (sockets.get(url) === ws) open(url, Math.min(wait * 2, 15000)) }, wait)
    }
  }
  async function receive(data) {
    try {
      const [type, , event] = JSON.parse(data)
      if (type !== 'EVENT' || event.pubkey === pubkey || seen.has(event.id)) return // same message from another relay
      seen.add(event.id)
      const [, key] = await keys, raw = unb64(event.content)
      const plain = await crypto.subtle.decrypt({name: 'AES-GCM', iv: raw.slice(0, 12)}, key, raw.slice(12))
      if (!closed) onMessage(JSON.parse(new TextDecoder().decode(plain)))
    } catch { /* not for us, or garbage */ }
  }
  let onOpen = () => {}
  const api = {
    get connected() { return [...sockets.values()].filter(ws => ws.readyState === 1).length },
    set onopen(fn) { onOpen = fn },
    async send(message) {
      const [topic, key] = await keys, iv = crypto.getRandomValues(new Uint8Array(12))
      const box = new Uint8Array(await crypto.subtle.encrypt({name: 'AES-GCM', iv}, key, utf8.encode(JSON.stringify(message))))
      const content = b64(new Uint8Array([...iv, ...box])), created_at = Math.floor(Date.now() / 1000), tags = [['x', topic]]
      const id = await sha(JSON.stringify([0, pubkey, created_at, KIND, tags, content]))
      const event = {id: hex(id), pubkey, created_at, kind: KIND, tags, content, sig: hex(await schnorr.signAsync(id, secretKey))}
      const frame = JSON.stringify(['EVENT', event])
      for (const ws of sockets.values()) if (ws.readyState === 1) ws.send(frame)
    },
    /** Replace sockets a frozen page may have lost without noticing. */
    refresh() {
      for (const [url, ws] of [...sockets]) { sockets.delete(url); ws.close(); open(url) }
    },
    close() { closed = true; for (const ws of sockets.values()) ws.close() }
  }
  RELAYS.forEach(url => open(url))
  return api
}
