"""Run with Python Playwright and Chromium against a local production instance."""
import re
import sys
from playwright.sync_api import sync_playwright

home = 'http://127.0.0.1:3000'


def check(page, scenario):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("response", lambda r: errors.append((r.url, r.status))
            if r.url.startswith(home) and r.status >= 500 else None)
    page.set_default_timeout(60000)
    # These cases exercise the explicit browser fallback. Local audio has a separate suite.
    page.add_init_script("localStorage.setItem('genie.speech','browser')")
    scenario(page, lambda n: page.get_by_role("button", name=n).first)
    assert not errors, errors
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    print(scenario.__name__, 'passed', flush=True)


def photo(page, btn):
    page.goto(home)
    btn('Snap & Order').wait_for()
    page.screenshot(path='output/playwright/welcome.png')
    btn('Snap & Order').click()
    upload = page.locator('input[type=file]').first
    upload.set_input_files({"name": "notes.txt", "mimeType":"text/plain", "buffer":b"notes"})
    page.get_by_text(re.compile("Choose a JPEG")).wait_for()
    page.locator('input[type=file]').first.set_input_files('apps/web/public/cuisines.png')
    page.get_by_text(re.compile('Possible matches|Could not recognize')).first.wait_for()
    print(page.locator('dialog').inner_text(),flush=True)
    page.screenshot(path='output/playwright/photo.png')
    page.locator('dialog button').filter(has_text='Search').first.click(timeout=4000)
    page.locator('.food-option').first.wait_for(timeout=25000)
    print(page.locator('.food-option').first.inner_text(),flush=True)
    page.locator('.food-option button').first.click()
    btn('Confirm order').wait_for()
    btn('No thanks').click()
    page.get_by_text(re.compile('No order placed')).first.wait_for()


def voice(page, btn):
    page.set_viewport_size({'width':390,'height':844})
    page.add_init_script("""window.SpeechRecognition=class {start(){window.rec=this} abort(){}};
    Object.defineProperty(window,'speechSynthesis',{value:{cancel(){},speak(line){window.line=line}}})""")
    page.goto(home)
    btn('Live voice').wait_for()
    page.screenshot(path="output/playwright/mobile.png")
    btn('Live voice').click()
    def speak(s):
        page.locator('.genie-face.listening').first.wait_for(timeout=9000)
        page.evaluate("s=>window.rec.onresult({results:[[{transcript:s}]]})",s)
    def listen():
        page.locator('.genie-face.speaking').first.wait_for(timeout=20000)
        print(page.evaluate("window.line.text")[:160],flush=True)
        page.evaluate("window.line.onend()")
    speak('order a masala dosa')
    listen()
    speak('make it two')
    listen()
    speak('yes')
    btn('Live voice').wait_for(timeout=8000)
    assert page.get_by_label("Message Genie").input_value()=='yes'
    btn('Confirm order').click()
    btn('Cancel order').click()
    page.get_by_text('CANCELLED',exact=True).first.wait_for()
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
    btn('Live voice').click()
    page.locator('.genie-face.listening').first.wait_for()
    page.evaluate("window.rec.onerror({error:'not-allowed'})")
    page.get_by_text(re.compile("Allow microphone access")).wait_for()


def voice_recovery(page, btn):
    page.add_init_script("""window.attempts = 0;
        window.SpeechRecognition = class {
            start(){window.rec=this; window.attempts++}
            abort(){this.onend()}
        }""")
    page.goto(home)
    box = page.get_by_label("Message Genie")
    box.fill("order")
    btn("Voice input").click()
    def attempt(n):
        page.wait_for_function("n => window.attempts === n", arg=n, timeout=6000)
    def silence():
        page.evaluate("() => { rec.onerror({error:'no-speech'}); rec.onend() }")
    attempt(1)
    silence()
    attempt(2)
    page.evaluate("rec.onresult({results:[[{transcript:'masala dosa'}]]})")
    page.wait_for_function("document.querySelector('.composer input').value === 'order masala dosa'")
    assert not page.locator('footer [role="alert"]').count()
    box.fill('')
    btn('Live voice').click()
    attempt(3)
    page.evaluate("""() => {
        const result = [{transcript:'yes'}]
        result.isFinal = false
        rec.onresult({results:[result]})
        rec.onend()
    }""")
    page.get_by_text(re.compile('Speech ended early')).wait_for()
    assert box.input_value() == 'yes'
    assert not btn('Confirm order').is_visible()
    box.fill('')
    btn('Voice input').click()
    attempt(4)
    page.evaluate("rec.onend()")
    attempt(5)
    silence()
    attempt(6)
    silence()
    page.get_by_text(re.compile('No speech detected')).wait_for()
    btn('Voice input').click()
    attempt(7)
    assert not page.locator('footer [role="alert"]').count()
    page.evaluate("rec.onend()")
    page.locator('.voice-dictate-pill button').click()
    page.wait_for_timeout(1100)
    assert page.evaluate("attempts") == 7
    btn('Voice input').click()
    attempt(8)
    page.evaluate("() => { rec.onerror({error:'network'}); rec.onend() }")
    page.get_by_text(re.compile('Check your network')).wait_for()


def delivery(page, btn):
    page.goto(home)
    btn('Show picks').click()
    page.locator('.food-option').first.wait_for()
    page.screenshot(path='output/playwright/cards.png')
    page.locator('.food-option button').first.click()
    btn('Confirm order').click()
    btn('Live map').click()
    page.locator('.rider').wait_for(timeout=15000)
    btn('Recenter').click()
    page.locator('dialog').get_by_text('OUT FOR DELIVERY',exact=True).wait_for(timeout=27000)
    page.wait_for_timeout(1600)
    assert 0 < int(page.locator('dialog progress').get_attribute('value')) < 100
    print('progress',page.locator('dialog progress').get_attribute('value'),flush=True)
    page.screenshot(path='output/playwright/map.png')
    page.locator('dialog progress[value="100"]').wait_for(timeout=12000)
    btn('Close').click()
    page.set_viewport_size({'width':390,'height':844})
    page.route('https://tile.openstreetmap.org/**',lambda r:r.abort())
    btn('Orders').click()
    page.get_by_role('dialog',name='Orders').get_by_text('View route').click()
    page.get_by_text(re.compile('Street tiles unavailable')).wait_for()
    page.locator('dialog progress[value="100"]').wait_for()
    rider = page.locator('.rider').bounding_box()
    destination = page.locator('.leaflet-tooltip').filter(has_text='Delivery').bounding_box()
    assert abs(rider['x'] + 19 - destination['x'] - destination['width'] / 2) < 3
    assert abs(rider['y'] + 33 - destination['y']) < 15
    page.screenshot(path='output/playwright/offline.png')


def accessibility(page, btn):
    page.emulate_media(reduced_motion='reduce')
    page.add_init_script("""
        Object.defineProperty(window, 'SpeechRecognition', {value:undefined});
        Object.defineProperty(window, 'webkitSpeechRecognition', {value:undefined});
    """)
    page.goto(home)
    page.locator('.genie-face.hero').wait_for()
    assert page.locator('.hero .floating').evaluate('el => getComputedStyle(el).animationName') == 'none'
    btn('Live voice').click()
    page.get_by_text(re.compile('Voice requires speech recognition')).wait_for()
    box = page.get_by_label("Message Genie")
    box.fill("suggest dosa under 500")
    box.press("Enter")
    page.locator(".genie-face.thinking").first.wait_for()
    page.locator(".food-option").first.wait_for()
    assert not btn("Confirm order").is_visible()
    assert all("dosa" in s.lower() for s in page.locator(".food-option h3").all_inner_texts())


def high_value(page, btn):
    page.set_viewport_size({"width": 390, "height": 844})
    page.goto(home)
    box = page.get_by_label("Message Genie")
    box.fill("order 8 Mysore masala dosas")
    box.press("Enter")
    btn("Confirm order").click()
    btn("Confirm again").wait_for()
    assert not btn("Cancel order").is_visible()
    btn("Confirm again").click()
    btn("Cancel order").click()
    page.get_by_text("CANCELLED", exact=True).first.wait_for()


with sync_playwright() as p:
    browser = p.chromium.launch()
    for test in (photo, voice, voice_recovery, delivery, high_value, accessibility):
        if len(sys.argv) > 1 and test.__name__ not in sys.argv[1:]:
            continue
        page = browser.new_page()
        check(page, test)
        page.close()
    browser.close()
