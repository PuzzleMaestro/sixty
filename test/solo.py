"""One solo round start in a given engine. python test/solo.py URL SHOT_DIR webkit|chromium"""
import sys
from playwright.sync_api import sync_playwright
url, out, engine = sys.argv[1:]
with sync_playwright() as pw:
    b = getattr(pw, engine).launch(); errs = []
    p = b.new_context(**pw.devices['iPhone 13' if engine == 'webkit' else 'Pixel 7']).new_page()
    p.on('pageerror', lambda e: errs.append(str(e)))
    p.goto(url); print(engine, 'WebRTC here:', p.evaluate('typeof RTCPeerConnection'))
    p.fill('#name', 'Ada'); p.click('#solo'); p.wait_for_selector('#play:visible'); p.wait_for_timeout(350)
    p.screenshot(path=f'{out}/{engine}-count.png'); p.wait_for_selector('#count', state='hidden')
    path = p.evaluate("""async()=>{const w=await import(new URL('js/words.js',location.href));
      const b=[...document.querySelectorAll('#board .cell')].map(c=>c.textContent).join('');
      return [...new w.Lexicon(await(await fetch('data/common.txt')).text()).solve(b)].sort((x,y)=>y[0].length-x[0].length)[0][1]}""")
    r = p.locator('#board-wrap').bounding_box(); s = r['width']/4
    pt = lambda c: (r['x']+(c%4+.5)*s, r['y']+(c//4+.5)*s)
    p.mouse.move(*pt(path[0])); p.mouse.down()
    for c in path[1:]: p.mouse.move(*pt(c))
    p.wait_for_timeout(150); assert p.get_attribute('#board-wrap', 'data-state') == 'valid'
    p.screenshot(path=f'{out}/{engine}-swipe.png'); p.mouse.up()
    assert p.locator('#found span').count() == 1
    assert p.evaluate('document.documentElement.scrollWidth<=innerWidth'); assert not errs, errs
    print(engine, 'PASS')
