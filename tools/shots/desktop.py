#!/usr/bin/env python3
"""Marketing picture: Spark floating over a Windows 11 style dark desktop with a document and a call open.
Usage: python3 -I tools/shots/desktop.py SPARK_PNG OUT_PNG   (SPARK_PNG: the `spark-desk` shot of `make shots-demo`)
Everything is drawn in CSS and only imitates the look (rounded windows, centred taskbar, tray). No Microsoft logos or artwork."""
import os, sys
from playwright.sync_api import sync_playwright

spark, out = os.path.abspath(sys.argv[1]), sys.argv[2]
logo = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "phone", "icon-192.png"))
HTML = """<!doctype html><meta charset=utf-8><style>
*{box-sizing:border-box} body{margin:0;width:1920px;height:1080px;overflow:hidden;font:15px 'Segoe UI','Inter','DejaVu Sans',sans-serif;color:#fff;position:relative;
background:radial-gradient(ellipse 60% 70% at 52% 55%,#2f6df2 0%,#1c3fae 28%,#0d1f68 55%,#060b2e 85%)}
.petal{position:absolute;border-radius:50%;filter:blur(30px);opacity:.75}
.win{position:absolute;border-radius:10px;overflow:hidden;background:#202020;border:1px solid #3a3a3a;box-shadow:0 14px 44px rgba(0,0,0,.55)}
.bar{height:40px;display:flex;align-items:center;padding:0 0 0 14px;background:#2b2b2b;font-size:14px;gap:10px}.bar .ic{width:16px;height:16px;border-radius:3px}
.ctl{margin-left:auto;display:flex;height:100%}.ctl i{width:46px;display:flex;align-items:center;justify-content:center;font-style:normal;color:#ddd;font-size:15px}
.ribbon{height:74px;background:#262626;border-bottom:1px solid #3a3a3a;display:flex;gap:26px;align-items:center;padding:0 22px;font-size:13px;color:#cfcfcf}
.ribbon b{width:34px;height:34px;border-radius:6px;background:#3a3a3a;display:block;margin-bottom:4px}.ribbon div{text-align:center}
.page{background:#171717;height:calc(100% - 114px);padding:26px 70px}.sheet{background:#fff;height:100%;padding:36px 52px;color:#1b1b1b;font:16px Georgia,'DejaVu Serif',serif;line-height:1.55;border-radius:4px}
.sheet h1{font-size:26px;margin:0 0 12px}.sheet table{border-collapse:collapse;width:100%;margin:14px 0;font-size:15px}.sheet td,.sheet th{border:1px solid #aaa;padding:6px 10px;text-align:left}
.call{background:#141414;height:calc(100% - 40px);display:grid;grid-template-columns:1fr 1fr;gap:10px;padding:10px;position:relative}
.tile{border-radius:8px;display:flex;align-items:center;justify-content:center;position:relative;font-size:46px;font-weight:600}
.tile span{position:absolute;left:10px;bottom:8px;font-size:13px;font-weight:400;background:rgba(0,0,0,.55);padding:2px 8px;border-radius:5px}
.task{position:absolute;left:0;right:0;bottom:0;height:56px;background:rgba(32,32,32,.88);border-top:1px solid #3c3c3c;display:flex;align-items:center}
.icons{position:absolute;left:50%;transform:translateX(-50%);display:flex;gap:10px;align-items:center}
.app{width:40px;height:40px;border-radius:8px;position:relative;background:#2f2f2f}.app.on::after{content:"";position:absolute;left:12px;right:12px;bottom:-2px;height:3px;border-radius:2px;background:#6cb6ff}
.tray{margin-left:auto;display:flex;align-items:center;gap:14px;padding-right:18px;font-size:13px;text-align:right;line-height:1.25}
.tray img{width:22px;height:22px;border-radius:5px}.tray i{width:15px;height:15px;border-radius:3px;background:#bbb;display:block}
#spark{position:absolute;left:480px;top:884px;width:960px;border-radius:14px;box-shadow:0 12px 36px rgba(0,0,0,.6),0 0 0 1px rgba(255,255,255,.12)}
</style>
<div class=petal style="left:620px;top:120px;width:520px;height:620px;background:#7b5cff"></div><div class=petal style="left:1000px;top:260px;width:520px;height:560px;background:#18b4ff"></div><div class=petal style="left:420px;top:420px;width:560px;height:520px;background:#2a6bff"></div>
<div class=win style="left:90px;top:60px;width:1010px;height:790px"><div class=bar><div class=ic style="background:#4a7be0"></div>Avengers Q4 Budget Review<div class=ctl><i>&#8211;</i><i>&#9633;</i><i>&#10005;</i></div></div>
<div class=ribbon><div><b></b>Paste</div><div><b></b>Font</div><div><b></b>Styles</div><div><b></b>Table</div><div><b></b>Review</div></div>
<div class=page><div class=sheet><h1>Q4 Budget Review: Avengers Initiative</h1>
<p>Prepared for the Stark Expo steering group. All figures in millions, all explosions accounted for (mostly).</p>
<table><tr><th>Project</th><th>Plan</th><th>Actual</th></tr><tr><td>Helicarrier refit</td><td>42.0</td><td>57.5</td></tr><tr><td>Avengers Tower upkeep</td><td>18.0</td><td>19.2</td></tr><tr><td>Quinjet repairs (parking)</td><td>1.5</td><td>6.8</td></tr><tr><td>Stark Expo demo</td><td>9.0</td><td>8.7</td></tr></table>
<p>Variance is driven mainly by the Helicarrier refit and by one regrettable parking incident. Detailed notes follow in section 4.</p>
<p>Next steps: confirm the Expo budget, close the open invoices and agree the plan for Q1 with Fury.</p></div></div></div>
<div class=win style="left:1140px;top:130px;width:690px;height:520px"><div class=bar><div class=ic style="background:#3cab6a"></div>Helicarrier sync: Team call<div class=ctl><i>&#8211;</i><i>&#9633;</i><i>&#10005;</i></div></div>
<div class=call><div class=tile style="background:linear-gradient(135deg,#7a2020,#c4452d)">T<span>Tony</span></div><div class=tile style="background:linear-gradient(135deg,#1f3f7a,#3d6fcf)">S<span>Steve</span></div>
<div class=tile style="background:linear-gradient(135deg,#4a1f5e,#a04dc4)">N<span>Natasha</span></div><div class=tile style="background:linear-gradient(135deg,#1f5e3a,#3cab6a)">B<span>Bruce (muted)</span></div></div></div>
<img id=spark src="file://SPARK">
<div class=task><div class=icons><div class=app style="background:linear-gradient(135deg,#4aa3ff,#2563eb)"></div><div class=app></div><div class="app on" style="background:#4a7be0"></div><div class="app on" style="background:#3cab6a"></div><div class=app></div></div>
<div class=tray><i></i><img src="file://LOGO"><i></i><i></i><div>12:27<br>20.11.2026</div></div></div>"""
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--allow-file-access-from-files"])
    pg = b.new_page(viewport={"width": 1920, "height": 1080}, device_scale_factor=1.25)
    open("/tmp/desk.html", "w").write(HTML.replace("SPARK", spark).replace("LOGO", logo))
    pg.goto("file:///tmp/desk.html"); pg.wait_for_timeout(500)
    pg.screenshot(path=out); b.close()
