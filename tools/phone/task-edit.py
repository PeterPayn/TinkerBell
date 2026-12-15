#!/usr/bin/env python3
"""PF4 editing regression: real page, both task origins, narrow themes and reload."""
import functools, http.server, importlib.util, json, os, shutil, sys, threading
from playwright.sync_api import sync_playwright
spec = importlib.util.spec_from_file_location('phone_tests', os.path.join(os.path.dirname(__file__), 'test.py'))
t = importlib.util.module_from_spec(spec); spec.loader.exec_module(t)
t.OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp/pf4-editor'
handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=t.ROOT)
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), handler)
threading.Thread(target=srv.serve_forever, daemon=True).start()
base = f'http://127.0.0.1:{srv.server_port}/index.html'
def saved(page, origin):
    return page.evaluate("origin => JSON.parse(localStorage.getItem('pocketspark.v1')).tasks.find(t => t.origin === origin && t.id == (origin === 'pc' ? 101 : 'line0001'))", origin)
def change(page, selector, value):
    page.fill(selector, value); page.locator(selector).dispatch_event('change'); page.wait_for_timeout(80)
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=next((shutil.which(c) for c in ('google-chrome','chromium') if shutil.which(c)), None), args=['--no-sandbox'])
    for theme in ['dark','light']:
        for origin, title in [('phone','Call Nick Fury'),('pc','Send invoice')]:
            ctx, page = t.fresh(browser, base, {'theme':theme}, reduced=theme=='light')
            page.set_viewport_size({'width':320,'height':720})
            t.row(page,title).locator('.text').click(); page.wait_for_timeout(300)
            page.click('#fc-edit'); page.fill('#fc-text textarea','Plan a picnic'); page.keyboard.press('Enter')
            t.check(f'{theme}/{origin}: title saved', saved(page,origin)['text']=='Plan a picnic')
            page.fill('#fc-note','Bring blankets\nCheck weather')
            page.check('#fc-private'); t.check(f'{theme}/{origin}: privacy blocks calendar',page.is_hidden('#fc-calendar-fields'))
            page.uncheck('#fc-private')
            page.fill('#fc-tag','picnic'); page.click('#fc-tagform button')
            page.fill('#fc-person','Casey Lee'); page.click('#fc-personform button')
            t.check(f'{theme}/{origin}: tag and person saved', 'picnic' in saved(page,origin)['tags'] and 'Casey Lee' in saved(page,origin)['persons'])
            change(page,'#fc-due','2027-03-10')
            change(page,'#fc-snooze','2027-03-09T14:30')
            page.locator('#fc-snooze-choices button',has_text="Don't remind me").click()
            t.check(f'{theme}/{origin}: never reminder set', saved(page,origin)['snooze_never'] and saved(page,origin)['snooze_until'] is None)
            page.locator('#toast button').click()
            t.check(f'{theme}/{origin}: Undo restores snooze', not saved(page,origin)['snooze_never'] and saved(page,origin)['snooze_until'] is not None)
            change(page,'#fc-handed','Casey')
            t.check(f'{theme}/{origin}: hand-off sets Waiting', saved(page,origin)['status']=='waiting')
            change(page,'#fc-followup','2027-03-10T09:30')
            page.select_option('#fc-repeat','monthly'); change(page,'#fc-monthday','31')
            page.click('#fc-repeat-pause')
            t.check(f'{theme}/{origin}: monthly repeat and pause saved',saved(page,origin)['repeat']['month_day']==31 and saved(page,origin)['schedule']['paused'])
            page.click('#fc-repeat-pause')
            page.select_option('#fc-repeat','')
            t.check(f'{theme}/{origin}: ending repeat retains task',saved(page,origin)['repeat'] is None and saved(page,origin)['schedule'] is None)
            page.locator('#fc-calendar-date').fill('2027-03-10')
            with page.expect_download() as info: page.click('#fc-calendar')
            download=info.value; data=open(download.path()).read()
            t.check(f'{theme}/{origin}: calendar download contains task and description','SUMMARY:Plan a picnic' in data and 'Bring blankets\\nCheck weather' in data)
            t.check(f'{theme}/{origin}: 320px editor has no horizontal overflow', page.eval_on_selector('#focus .card','c=>c.scrollWidth <= c.clientWidth'))
            page.locator('#fc-fields').scroll_into_view_if_needed(); t.shot(page,f'pf4-{theme}-{origin}')
            page.reload(); page.wait_for_timeout(350)
            t.row(page,'Plan a picnic').locator('.text').click(); page.wait_for_timeout(300)
            v=saved(page,origin)
            t.check(f'{theme}/{origin}: all edits survive reload',v['handed_to']=='Casey' and v['description']=='Bring blankets\nCheck weather' and v['due_date']=='2027-03-10' and 'picnic' in v['tags'])
            # Saving a title while storage fails retains the input and never claims success.
            page.evaluate("""() => {const old=Storage.prototype.setItem; Storage.prototype.setItem=function(k,v){if(k==='pocketspark.v1')throw Error('full');return old.call(this,k,v);};}""")
            page.click('#fc-edit');page.fill('#fc-text textarea','Keep this unsaved draft');page.keyboard.press('Enter')
            page.locator('#toast',has_text='Could not save').wait_for()
            t.check(f'{theme}/{origin}: failed save retains draft',page.input_value('#fc-text textarea')=='Keep this unsaved draft' and 'Could not save' in page.inner_text('#toast'), page.inner_text('#toast') + ' / ' + page.input_value('#fc-text textarea'))
            ctx.close()
    # Native calendar path: exercise the real page with the Capacitor bridge mocked.
    ctx, page = t.fresh(browser, base)
    page.add_init_script("""window.nativeCalls=[]; window.Capacitor={isNativePlatform:()=>true,PluginHeaders:[
      {name:'Filesystem',methods:[{name:'writeFile'}]}, {name:'Share',methods:[{name:'share'}]}],
      nativePromise:async(name,method,options)=>{window.nativeCalls.push({name,method,options});return name==='Filesystem'?{uri:'file://cache/calendar/task.ics'}:{};}};""")
    page.reload(); page.wait_for_timeout(300)
    t.row(page,'Call Nick Fury').locator('.text').click();page.wait_for_timeout(250)
    page.click('#fc-calendar');page.wait_for_timeout(200)
    calls=page.evaluate('nativeCalls')
    t.check('native calendar writes ICS only to app cache and shares its URI', len(calls)==2 and calls[0]['options']['directory']=='CACHE' and 'BEGIN:VCALENDAR' in calls[0]['options']['data'] and calls[1]['options']['files']==['file://cache/calendar/task.ics'])
    page.check('#fc-private');t.check('native private task exposes no calendar action',page.is_hidden('#fc-calendar'))
    ctx.close()
    # Startup catches up a phone schedule once and asks at two open copies.
    ctx, page = t.fresh(browser, base)
    page.evaluate("""() => {const s=JSON.parse(localStorage.getItem('pocketspark.v1'));const a=s.tasks.find(t=>t.id==='line0001');
      a.repeat={kind:'daily'};a.schedule={id:'phone:repeat-test',rule:a.repeat,next_date:'2020-01-01',paused:false,asked:false};
      localStorage.setItem('pocketspark.v1',JSON.stringify(s));}""")
    page.reload();page.locator('#ask-head',has_text='Pause this schedule?').wait_for()
    tasks=page.evaluate("JSON.parse(localStorage.getItem('pocketspark.v1')).tasks")
    t.check('startup creates one repeat copy after a long break',len([v for v in tasks if (v.get('schedule') or {}).get('id')=='phone:repeat-test'])==2)
    page.click('#ask-yes');page.reload();page.wait_for_timeout(800)
    tasks=page.evaluate("JSON.parse(localStorage.getItem('pocketspark.v1')).tasks")
    repeated=[v for v in tasks if (v.get('schedule') or {}).get('id')=='phone:repeat-test']
    t.check('Pause survives reload and prevents more copies',len(repeated)==2 and all(v['schedule']['paused'] for v in repeated))
    ctx.close()
    browser.close()
srv.shutdown()
for e in t.page_errors: print('PAGE ERROR:', e)
print(f'{len(t.failures)} failures; {len(t.page_errors)} page errors')
sys.exit(1 if t.failures or t.page_errors else 0)
