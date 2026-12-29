#!/usr/bin/env python3
"""Marketing shot of the phone page (TinkerBell Pocket) with Avengers demo data. Usage: python3 -I tools/phone/demo-shot.py [OUT_PNG] (default /tmp/out/tinkerbell-phone.png)."""
import functools, http.server, json, os, sys, threading, time
from playwright.sync_api import sync_playwright
OUT=sys.argv[1] if len(sys.argv)>1 else "/tmp/out/tinkerbell-phone.png"
ROOT=os.path.join(os.path.dirname(os.path.abspath(__file__)),"..","..","phone"); KEY="pocketspark.v1"
NOW_MS=int(time.time()*1000); now=int(time.time()); D=86400
def own(i,t,done=None): return {"id":f"line000{i}","text":t,"created":NOW_MS+i,"done":done}
def lap(i,t,due=None,status="open",imp=False):
    cur={"status":status,"important":imp,"snooze":None,"text":t}
    return {"id":i,"due":due,"done":False,**cur,"base":dict(cur)}
data={"settings":{"theme":"dark","celebrate":True,"vibrate":False,"start":"open"},"notes":{},"sent":[],"sentDone":[],"sentMarks":[],"dropped":[],
 "lines":[own(1,"Anniversary dinner +pepper #personal #important"),own(2,"Call Nick Fury back about the budget #helicarrier"),
  own(3,"Pick up Thor's cape from the dry cleaner +thor #personal #due:fri"),own(4,"Make Parker sign the lab insurance +parker #safety"),
  own(5,"Order shawarma for the team #personal",done=NOW_MS)],
 "laptop":{"tags":[{"name": "personal", "color": "#62B8E8"}, {"name": "helicarrier", "color": "#FFC94D"}, {"name": "tower", "color": "#E87DD6"}, {"name": "expo", "color": "#8FE87D"}, {"name": "safety", "color": "#8F7DE8"}],"persons":[{"name": "fury", "color": "#62B8E8"}, {"name": "pepper", "color": "#FFC94D"}, {"name": "tony", "color": "#8FE87D"}, {"name": "thor", "color": "#8F7DE8"}, {"name": "parker", "color": "#E88F7D"}],"entries":[
  lap(101,"Waiting for Fury's budget approval for the Helicarrier refit",now-2*D,"waiting",True),
  lap(102,"Renew the parking permit for the Iron Man suit",now+4*D),
  lap(103,"Walk Steve through his new phone, again",now-D),
  lap(104,"Review the Stark Expo demo schedule",now+2*D)]}}
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*a): pass
srv=http.server.ThreadingHTTPServer(("127.0.0.1",0),functools.partial(Q,directory=ROOT))
threading.Thread(target=srv.serve_forever,daemon=True).start()
with sync_playwright() as p:
    b=p.chromium.launch(executable_path="/usr/bin/google-chrome",args=["--no-sandbox"]) 
    ctx=b.new_context(viewport={"width":360,"height":800},device_scale_factor=3,has_touch=True,is_mobile=True,color_scheme="dark",service_workers="block")
    ctx.add_init_script(f"if(!localStorage.getItem('{KEY}'))localStorage.setItem('{KEY}',{json.dumps(json.dumps(data))});")
    pg=ctx.new_page(); errs=[]; pg.on("pageerror",lambda e:errs.append(str(e)))
    pg.goto(f"http://127.0.0.1:{srv.server_port}"); pg.wait_for_timeout(700)
    later=pg.get_by_text("Not today")
    if later.count(): later.first.click(); pg.wait_for_timeout(3500)
    pg.screenshot(path=OUT); print("errors",errs)
