# Sixty

Sixteen letters, sixty seconds. A word race for 1 to 8 phones, with no game server.

- **Static site.** No build step: GitHub Pages serves this folder as it is.
- **Peer-to-peer.** [Trystero](https://github.com/dmotz/trystero) uses public Nostr relays to introduce the phones, then all play goes directly between them over WebRTC. There is no TURN fallback, so some pairs of networks can't connect.
- **Boards** hide a familiar 7 or 8 letter word, then the filler letters are nudged until the board is rich enough. Tune with `RICH` in `js/board.js`.
- **Live scores** send only points and word counts. Words are sent when the minute ends, and each phone checks them itself.
- **Words** come from ENABLE (public domain), four letters and up.

## Run and test

    python3 -m http.server 8123
    node --test test/*.mjs
    python test/play.py http://127.0.0.1:8123/ /tmp    # two real browsers; needs Playwright

`tools/build-words.mjs` rebuilds the word lists. `vendor/p2p.js` is Trystero 0.27.0 and qrcode-generator bundled with esbuild.
