"""Plays a real two-person game between two separate browsers. python test/play.py URL SHOT_DIR [blocked]
"blocked" hides both browsers' addresses from each other, like public Wi-Fi does."""
import sys, time
from playwright.sync_api import sync_playwright
url, out = sys.argv[1], sys.argv[2]
blocked = 'blocked' in sys.argv
BLOCK = """const P=RTCPeerConnection.prototype,s=P.setRemoteDescription;
 P.setRemoteDescription=function(d){return s.call(this,{type:d.type,sdp:d.sdp.replace(/^a=candidate.*\\r\\n/gm,'')})};
 P.addIceCandidate=async()=>{}"""
WORDS = """async()=>{const w=await import(new URL('js/words.js',location.href.split('#')[0]));
 const t=await (await fetch('data/common.txt')).text();
 const b=[...document.querySelectorAll('#board .cell')].map(c=>c.textContent).join('');
 return [b,[...new w.Lexicon(t).solve(b)].sort((x,y)=>x[0].length-y[0].length)]}"""
def swipe(p, path):
    r = p.locator('#board-wrap').bounding_box(); s = r['width']/4
    pt = lambda c: (r['x']+(c%4+.5)*s, r['y']+(c//4+.5)*s)
    p.mouse.move(*pt(path[0])); p.mouse.down()
    for c in path[1:]: p.mouse.move(*pt(c), steps=3)
    p.mouse.up()
with sync_playwright() as pw:
    errs = []
    def player(name, w, h):
        b = pw.chromium.launch()
        c = b.new_context(viewport={'width': w, 'height': h}, has_touch=True, is_mobile=True, device_scale_factor=2)
        if blocked: c.add_init_script(BLOCK)
        p = c.new_page(); p.on('pageerror', lambda e: errs.append(f'{name}: {e}'))
        p.on('console', lambda m: m.type in('error','warning') and print(name, m.text[:160]))
        return p
    a, b = player('A', 390, 664), player('B', 360, 640)
    a.goto(url); a.wait_for_timeout(900); a.screenshot(path=f'{out}/1-home.png')
    a.fill('#name', 'Ada'); a.click('#create'); a.wait_for_timeout(400); a.screenshot(path=f'{out}/2-lobby.png')
    code = a.inner_text('#room-code'); t = time.time()
    b.goto(f'{url}#{code}'); b.wait_for_timeout(300)
    assert b.input_value('#code') == code; b.fill('#name', 'Bo'); b.click('#join button')
    a.wait_for_selector('#players li:nth-child(2)', timeout=45000); b.wait_for_selector('#start:visible', timeout=45000)
    print(f'connected in {time.time()-t:.1f}s'); a.wait_for_timeout(3500)
    print(a.inner_text('#lobby-notice')); assert ('relay' in a.inner_text('#lobby-notice')) == blocked
    print('lobby:', a.locator('#players li').all_inner_texts(), b.locator('#players li').all_inner_texts())
    a.screenshot(path=f'{out}/3-joined.png')
    at = time.time()*1000 + 400  # both press Start at the same instant
    for q in (a, b): q.evaluate("t=>{setTimeout(()=>document.getElementById('start').click(), t-Date.now())}", at)
    a.wait_for_selector('#play:visible')
    a.wait_for_timeout(1300); a.screenshot(path=f'{out}/4-count.png')
    b.wait_for_selector('#count', state='hidden'); a.wait_for_selector('#count', state='hidden')
    (ba, wa), (bb, _) = a.evaluate(WORDS), b.evaluate(WORDS)
    assert ba == bb, (ba, bb); print('same board', ba, len(wa), 'familiar words')
    for _, path in wa[-6:]: swipe(a, path); a.wait_for_timeout(120)
    for _, path in wa[-8:-4]: swipe(b, path); b.wait_for_timeout(120)
    swipe(b, wa[-5][1])  # repeat
    a.wait_for_timeout(1300)
    rows = [p.locator('.score').all_inner_texts() for p in (a, b)]; print('live:', rows); assert sorted(rows[0]) == sorted(rows[1])
    leaked = [w for w, _ in wa[-8:-6] if w in a.locator('body').inner_text().lower().split()]
    assert not leaked, leaked
    p = wa[-1][1]; r = a.locator('#board-wrap').bounding_box(); s = r['width']/4
    a.mouse.move(r['x']+(p[0]%4+.5)*s, r['y']+(p[0]//4+.5)*s); a.mouse.down()
    for c in p[1:5]: a.mouse.move(r['x']+(c%4+.5)*s, r['y']+(c//4+.5)*s, steps=3)
    a.wait_for_timeout(200); a.screenshot(path=f'{out}/5-play.png'); a.mouse.up()
    p = wa[-9][1]; r = b.locator('#board-wrap').bounding_box(); s = r['width']/4  # valid but unsubmitted
    b.mouse.move(r['x']+(p[0]%4+.5)*s, r['y']+(p[0]//4+.5)*s); b.mouse.down()
    for c in p[1:]: b.mouse.move(r['x']+(c%4+.5)*s, r['y']+(c//4+.5)*s, steps=3)
    assert b.get_attribute('#board-wrap','data-state') == 'valid'; b.wait_for_timeout(200); b.screenshot(path=f'{out}/5b-valid.png'); b.mouse.up()
    a.wait_for_selector('body.hurry', timeout=60000); b.screenshot(path=f'{out}/6-hurry.png')
    for q in (a, b): q.wait_for_selector('#results:visible', timeout=20000)
    a.wait_for_timeout(1500); va, vb = a.inner_text('#verdict'), b.inner_text('#verdict'); print('verdicts:', va, '|', vb)
    assert va == 'You win!' and vb == 'Ada wins'
    heads = [sorted(q.locator('.col header b').all_inner_texts()) for q in (a, b)]; assert heads[0] == heads[1], heads; print('final:', heads[0])
    a.locator('.col .w').first.click(); a.wait_for_timeout(300); a.screenshot(path=f'{out}/7-results.png', full_page=False)
    for q in (a, b): assert q.evaluate('document.documentElement.scrollWidth<=innerWidth')
    b.click('#again'); a.wait_for_selector('#play:visible'); print('rematch ok')
    b.context.close(); a.wait_for_selector('.score.away', timeout=40000); print('drop-out shown')
    assert not errs, errs; print('PASS')
