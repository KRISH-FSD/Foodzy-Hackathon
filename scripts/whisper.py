"""python scripts/whisper.py http://localhost:3000 folder-with-en-ta-hi-ta-Latn-hi-Latn-wavs"""
import sys
from playwright.sync_api import sync_playwright

with sync_playwright() as playwright:
    browser = playwright.chromium.launch()
    page = browser.new_page(viewport={'width':390,'height':844})
    home = sys.argv[1]
    requests = []
    errors = []
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('request',lambda r:requests.append((r.method,r.url)))
    import base64,time,pathlib
    page.goto(home)
    page.locator('.speech-engine').wait_for()
    assert not any('/speech/assets/' in url for _,url in requests)
    page.on('console',lambda m:print(m.text[:360],flush=True) if m.type=='error' else None)
    page.evaluate("""() => {
        window.tracks=[];
        navigator.mediaDevices.getUserMedia=async()=>{
      const ctx=new AudioContext({sampleRate:16000});
      await ctx.resume();
      const src=ctx.createBufferSource();
      src.buffer=await ctx.decodeAudioData(Uint8Array.from(atob(window.clip),c=>c.charCodeAt(0)).buffer);
      const out=ctx.createMediaStreamDestination();
      src.connect(out);
      src.start(ctx.currentTime+0.65);
      tracks.push(out.stream.getAudioTracks()[0]);
      src.onended=()=>setTimeout(()=>ctx.close(),2000);
      return out.stream;
        }
    }""")
    for c in ['hi','hi-Latn','ta-Latn','ta','en']:
        page.locator('.top select').select_option(c)
        page.wait_for_function("c=>document.documentElement.lang===c",arg=c)
        page.evaluate("v=>{window.clip=v}",base64.b64encode(pathlib.Path(sys.argv[2]+'/'+c+'.wav').read_bytes()).decode())
        box=page.locator('.composer input')
        box.fill('')
        t=time.time()
        page.locator('.composer button[type=button]').click()
        page.locator('.voice-dictate-pill').wait_for(state='hidden',timeout=90000)
        print(c,round(time.time()-t,1),box.input_value(),page.locator('footer [role=alert]').all_inner_texts(),page.evaluate('tracks.map(x=>x.readyState)'),flush=True)
        assert box.input_value().strip()
        assert page.evaluate("tracks.every(t=>t.readyState==='ended')")
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
    assert not errors, errors
    assert not any(m=='POST' and '/api/speech' in url for m,url in requests)
    assert len([url for _,url in requests if url.endswith('encoder_model_quantized.onnx')]) == 1
    browser.close()