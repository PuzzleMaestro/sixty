# Sixty

Sixteen letters, sixty seconds. A word race for 1 to 8 phones, with no game server.

- **Static site.** No build step: GitHub Pages serves this folder as it is.
- **Peer-to-peer.** Players meet through public Nostr relays, then switch to a direct WebRTC link ([Trystero](https://github.com/dmotz/trystero)) if the network allows one. If it doesn't, the game carries on over the relays (`js/relay.js`), encrypted with a key made from the room code. That keeps out casual snooping; it isn't strong secrecy.
- **Boards** hide a familiar 7 or 8 letter word, then the filler letters are nudged until the board is rich enough. Tune with `RICH` in `js/board.js`.
- **Live scores** send only points and word counts. Words are sent when the minute ends, and each phone checks them itself.
- **Words** come from ENABLE (public domain), four letters and up.

## Run and test

    python3 -m http.server 8123
    node --test test/*.mjs
    python test/play.py http://127.0.0.1:8123/ /tmp    # two real browsers; needs Playwright. Add `blocked` to cut direct links

`tools/build-words.mjs` rebuilds the word lists. `vendor/p2p-2.js` is Trystero 0.27.0 and qrcode-generator bundled with esbuild.
