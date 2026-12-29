"""Exercise the packaged content script in a real DOM with offline translations."""
import json
import os
from pathlib import Path

from playwright.sync_api import sync_playwright

package = "chrome" if "CHROMIUM" in os.environ else "firefox"
version = json.loads(Path("manifest.json").read_text())["version"]
script = Path("dist") / f"{package}-farsify-v{version}" / "content.js"
with sync_playwright() as playwright:
    browser = (playwright.chromium.launch(executable_path=os.environ["CHROMIUM"])
               if "CHROMIUM" in os.environ else playwright.firefox.launch())
    page = browser.new_page()
    page.set_content('<html lang="en-US"><body><p id="a">First</p>'
                     '<p lang="fr">Bonjour</p><p lang="">Unknown</p></body></html>')
    page.evaluate("""() => {
      window.calls = [];
      window.browser = {runtime: {
        onMessage: {addListener(fn) { window.listener = fn; window.toggle = type =>
          new Promise(resolve => fn({type}, {}, resolve)); }},
        async sendMessage(msg) {
          calls.push(msg);
          if (msg.texts.includes("Slow")) await new Promise(r => window.release = r);
          return {translations: msg.texts.map(t => "FA-" + t)};
        }
      }};
      window.item = document.querySelector("#a");
    }""")
    page.add_script_tag(path=str(script))
    page.evaluate("toggle('TRANSLATE_ON')")
    assert page.evaluate("calls[0].english") == [True, False, False]
    page.evaluate("item.firstChild.data = 'Updated'")
    page.wait_for_function("item.textContent.trim() === 'FA-Updated'")
    page.evaluate("toggle('TRANSLATE_OFF')")
    assert page.evaluate("item.textContent") == "Updated"
    page.evaluate("toggle('TRANSLATE_ON')")
    page.evaluate("item.remove()")
    page.wait_for_function("item.textContent === 'Updated'")
    page.evaluate("document.body.append(item)")
    page.wait_for_function("item.textContent.trim() === 'FA-Updated'")
    page.evaluate("item.firstChild.data = 'Slow'")
    page.wait_for_function("typeof window.release === 'function'")
    page.evaluate("item.firstChild.data = 'Latest'")
    # Wait past the 150ms debounce while 'Slow' is still in-flight to verify the stale reply is ignored.
    page.wait_for_timeout(750)
    page.evaluate("release()")
    page.wait_for_function("item.textContent.trim() === 'FA-Latest'")
    page.evaluate("toggle('TRANSLATE_OFF')")
    assert page.evaluate("item.textContent") == "Latest"
    page.evaluate("""() => {
      document.body.innerHTML = '<p>Slow</p><p>B</p><p>C</p><p id="fast">Fast</p>';
      window.release = undefined;
      window.run = toggle('TRANSLATE_ON');
    }""")
    page.wait_for_function("document.querySelector('#fast').textContent.trim() === 'FA-Fast'")
    page.evaluate("release()")
    page.evaluate("window.run")
    page.evaluate("toggle('TRANSLATE_OFF')")
    page.evaluate("""() => {
      document.body.innerHTML = '<p>Top</p><p style="margin-top:4000px" id="far">Bottom</p>';
      calls.length = 0;
    }""")
    page.evaluate("toggle('TRANSLATE_ON')")
    assert page.evaluate("calls.flatMap(c => c.texts)") == ["Top"]
    assert page.evaluate("toggle('GET_PROGRESS')")["done"] == 1
    page.evaluate("document.querySelector('#far').scrollIntoView()")
    page.wait_for_function("document.querySelector('#far').textContent.trim() === 'FA-Bottom'")
    assert page.evaluate("toggle('GET_PROGRESS')")["done"] == 2
    page.evaluate("toggle('TRANSLATE_OFF')")
    assert page.locator("#far").text_content() == "Bottom"
    page.evaluate("""() => {
      document.body.innerHTML = '<p>Text</p><pre><span>keep()</span></pre>';
      window.activate = prefs => new Promise(resolve =>
        window.listener({type:"TRANSLATE_ON", prefs}, {}, resolve));
    }""")
    page.evaluate("activate({dual:true,size:'18'})")
    assert "Text" in page.locator("p").text_content() and "FA-Text" in page.locator("p").text_content()
    assert page.evaluate("document.documentElement.hasAttribute('data-farsify-dual')")
    assert page.locator("pre").text_content() == "keep()"
    page.evaluate("toggle('TRANSLATE_OFF')")
    assert not page.evaluate("document.documentElement.hasAttribute('data-farsify-dual')")
    page.evaluate("activate({hover:true})")
    assert page.locator("p").text_content() == "FA-Text"
    page.locator("p").hover()
    assert page.locator("[data-farsify-card]").count() == 1
    page.evaluate("""() => {
      document.body.innerHTML = '<p id="nested">Hello <strong>world</strong></p>';
      window.calls.length = 0;
    }""")
    page.evaluate("toggle('TRANSLATE_OFF')")
    page.evaluate("activate({hover:true})")
    page.mouse.move(0, 0)
    page.locator("#nested").hover()
    assert page.locator("[data-farsify-card]").count() == 1
    page.evaluate("""() => {
      const p = document.querySelector('#nested');
      p.dispatchEvent(new MouseEvent('mouseout', {bubbles: true, relatedTarget: p.querySelector('strong')}));
    }""")
    assert page.locator("[data-farsify-card]").count() == 1
    page.evaluate("toggle('TRANSLATE_OFF')")
    assert page.locator("[data-farsify-card]").count() == 0
    page.evaluate("""() => {
      document.body.innerHTML = '<div style="display:none"><p style="display:contents">Hidden</p></div><p>Привет</p><p>你好</p><p>سلام دنیا</p><p style="display:contents">Visible</p>';
      calls.length = 0;
    }""")
    page.evaluate("toggle('TRANSLATE_ON')")
    assert page.evaluate("calls.flatMap(c => c.texts)") == ["Привет", "你好", "Visible"]
    page.evaluate("toggle('TRANSLATE_OFF')")
    page.add_script_tag(path=str(script.parent / "font.js"))
    assert page.locator("#fa-trans-font-style").count() == 1
    page.evaluate("""() => {
      window.send = msg => new Promise(resolve => listener(msg, {}, resolve));
      document.body.innerHTML = '<div hidden>Private</div><div contenteditable>Draft</div><p>Public</p>';
      calls.length = 0;
    }""")
    assert not page.evaluate("send({type:'TRANSLATE_ON', origin:'https://other.example'})")["ok"]
    page.evaluate("toggle('TRANSLATE_ON')")
    assert page.evaluate("calls.flatMap(c => c.texts)") == ["Public"]
    page.evaluate("document.querySelector('[hidden]').hidden = false")
    page.wait_for_function("document.body.innerText.includes('FA-Private')")
    assert page.evaluate("send({type:'SELECTION_START',id:'first'})")["english"] is True
    page.keyboard.press("Escape")
    page.evaluate("send({type:'SELECTION',id:'first',text:'obsolete'})")
    assert page.locator("[data-farsify-card]").count() == 0
    page.evaluate("toggle('TRANSLATE_OFF')")
    popup = browser.new_page()
    popup.add_init_script("""window.saved = {};
      window.browser = {
        tabs: {query: async () => [{id:1,url:"https://example.com"}], sendMessage:async()=>({active:true,total:4,done:2})},
        storage: {local:{get:async()=>window.saved,set:async data=>Object.assign(window.saved,data)}},
        runtime: {sendMessage:async()=>({on:true,ok:true,count:0,bytes:0})}
      };""")
    popup.goto((script.parent / "popup.html").resolve().as_uri())
    popup.wait_for_function("!document.querySelector('#toggle').disabled")
    popup.wait_for_function("document.querySelector('#progress').value === 2")
    popup.check("#dual")
    popup.select_option("#theme","dark")
    popup.click("#save")
    popup.wait_for_function("window.saved.prefs?.dual === true")
    assert popup.evaluate("window.saved.prefs.theme") == "dark"
    browser.close()
    print("Dynamic text, language routing, removal, reinsertion and stale replies passed")
