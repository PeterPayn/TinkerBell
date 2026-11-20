#!/usr/bin/env python3
"""Marketing picture: Spark sitting over a piece of a light Windows 11 style desktop with a document and a call open,
edges feathered out (transparent PNG), so it reads as a cut-out of a real screen.
Usage: python3 -I tools/shots/desktop.py SPARK_PNG OUT_PNG   (SPARK_PNG: the `spark-desk` shot of `make shots-demo`, shot at scale 2)
Everything is drawn in CSS and only imitates the look. No Microsoft logos or artwork."""
import os, sys
from playwright.sync_api import sync_playwright

spark, out = os.path.abspath(sys.argv[1]), sys.argv[2]
logo = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "phone", "icon-192.png"))
HTML = """<!doctype html><meta charset=utf-8><style>
*{box-sizing:border-box} html,body{margin:0;background:transparent} body{width:1560px;height:780px;font:14px 'Segoe UI','Inter','DejaVu Sans',sans-serif;color:#1b1b1b}
.screen{position:absolute;inset:0;overflow:hidden;
background:radial-gradient(ellipse 55% 80% at 50% 70%,#7fc4ff 0%,#4c8cf0 35%,#2c4fc0 70%,#1b2f86 100%);
}
.fade{position:absolute;inset:0;-webkit-mask-image:linear-gradient(to right,transparent 0,#000 11%,#000 89%,transparent 100%);mask-image:linear-gradient(to right,transparent 0,#000 11%,#000 89%,transparent 100%)}
.fade2{position:absolute;inset:0;-webkit-mask-image:linear-gradient(to bottom,transparent 0,#000 13%,#000 94%,transparent 100%);mask-image:linear-gradient(to bottom,transparent 0,#000 13%,#000 94%,transparent 100%)}
.win{position:absolute;border-radius:9px;overflow:hidden;background:#fff;border:1px solid #cfcfcf;box-shadow:0 12px 40px rgba(0,0,0,.35)}
.bar{height:38px;display:flex;align-items:center;padding-left:12px;background:#f3f3f3;font-size:13px;gap:9px;border-bottom:1px solid #e2e2e2}
.ic{width:17px;height:17px;border-radius:3px}.ctl{margin-left:auto;display:flex;height:100%}.ctl i{width:46px;display:flex;align-items:center;justify-content:center;font-style:normal;color:#333;font-size:14px}
.tabs{display:flex;gap:22px;padding:8px 18px 0;background:#f3f3f3;font-size:13px}.tabs span.on{border-bottom:3px solid #2b6bd6;padding-bottom:5px;font-weight:600}
.ribbon{height:66px;background:#f9f9f9;border-bottom:1px solid #dcdcdc;display:flex;gap:22px;align-items:center;padding:0 18px;font-size:12px;color:#444}
.ribbon div{text-align:center}.ribbon b{display:block;width:30px;height:28px;border-radius:5px;background:#dfe6f3;margin:0 auto 3px}
.page{background:#e9e9e9;height:100%;padding:20px 60px}.sheet{background:#fff;height:100%;padding:30px 44px;font:15px Georgia,'DejaVu Serif',serif;line-height:1.5;box-shadow:0 1px 6px rgba(0,0,0,.25)}
.sheet h1{font-size:23px;margin:0 0 10px}.sheet table{border-collapse:collapse;width:100%;margin:12px 0;font-size:14px}.sheet td,.sheet th{border:1px solid #aaa;padding:5px 9px;text-align:left}
.callbar{height:44px;background:#2b2b40;color:#fff;display:flex;align-items:center;padding:0 16px;gap:14px;font-size:13px}.callbar .time{margin-left:auto}
.call{background:#1f1f2e;height:calc(100% - 138px);grid-template-rows:1fr 1fr;display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;padding:8px}
.tile{border-radius:8px;display:flex;align-items:center;justify-content:center;position:relative;color:#fff;font-size:15px}
.av{width:64px;height:64px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:26px;font-weight:600;background:rgba(255,255,255,.22)}
.tile span{position:absolute;left:8px;bottom:6px;font-size:12px;background:rgba(0,0,0,.55);padding:2px 7px;border-radius:4px}
.ctrls{position:absolute;left:0;right:0;bottom:0;height:56px;background:#2b2b40;display:flex;gap:14px;align-items:center;justify-content:center}
.ctrls i{width:36px;height:36px;border-radius:50%;background:#4a4a68;display:block}.ctrls .leave{width:90px;border-radius:18px;background:#d13438;color:#fff;font-style:normal;font-size:13px;display:flex;align-items:center;justify-content:center}
.task{position:absolute;left:0;right:0;bottom:0;height:56px;background:rgba(243,243,243,.94);border-top:1px solid #d6d6d6;display:flex;align-items:center}
.icons{position:absolute;left:50%;transform:translateX(-50%);display:flex;gap:10px;align-items:center}
.app{width:38px;height:38px;border-radius:8px;position:relative;background:#e4e4e4}.app.on::after{content:"";position:absolute;left:11px;right:11px;bottom:-2px;height:3px;border-radius:2px;background:#2b6bd6}
.tray{position:absolute;right:150px;top:0;height:56px;display:flex;align-items:center;gap:13px;font-size:12px;line-height:1.25;text-align:right;color:#222}
.tray img{width:22px;height:22px;border-radius:5px}.tray i{width:15px;height:15px;border-radius:3px;background:#8a8a8a;display:block}
#spark{position:absolute;left:240px;top:548px;width:1080px;border-radius:14px;box-shadow:0 14px 40px rgba(0,0,0,.55),0 0 0 1px rgba(0,0,0,.4)}
</style>
<div class=fade><div class=fade2><div class=screen>
<div class=win style="left:-20px;top:30px;width:900px;height:560px"><div class=bar><div class=ic style="background:#2b6bd6"></div>Q4 Budget Review.docx<div class=ctl><i>&#8211;</i><i>&#9633;</i><i>&#10005;</i></div></div>
<div class=tabs><span class=on>Home</span><span>Insert</span><span>Layout</span><span>Review</span><span>View</span></div>
<div class=ribbon><div><b></b>Paste</div><div><b></b>Font</div><div><b></b>Styles</div><div><b></b>Table</div></div>
<div class=page><div class=sheet><h1>Q4 Budget Review: Avengers Initiative</h1>
<p>Prepared for the Stark Expo steering group. All figures in millions, all explosions accounted for (mostly).</p>
<table><tr><th>Project</th><th>Plan</th><th>Actual</th></tr><tr><td>Helicarrier refit</td><td>42.0</td><td>57.5</td></tr><tr><td>Quinjet repairs (parking)</td><td>1.5</td><td>6.8</td></tr></table>
<p>Variance is driven mainly by the Helicarrier refit and by one regrettable parking incident.</p></div></div></div>
<div class=win style="left:850px;top:0;width:800px;height:570px"><div class=bar><div class=ic style="background:#6264a7"></div>Helicarrier sync | Meeting<div class=ctl><i>&#8211;</i><i>&#9633;</i><i>&#10005;</i></div></div>
<div class=callbar><b>Helicarrier sync</b><span>5 people</span><span class=time>12:27</span></div>
<div class=call><div class=tile style="background:#3a2f55"><div class=av>T</div><span>Tony Stark</span></div><div class=tile style="background:#2f4a6e"><div class=av>S</div><span>Steve Rogers</span></div><div class=tile style="background:#4a2f4f"><div class=av>N</div><span>Natasha R.</span></div>
<div class=tile style="background:#2f5546"><div class=av>B</div><span>Bruce (muted)</span></div><div class=tile style="background:#55422f"><div class=av>P</div><span>Pepper</span></div><div class=tile style="background:#3d3d55"><div class=av>F</div><span>Nick Fury</span></div></div>
<div class=ctrls><i></i><i></i><i></i><i></i><i class=leave>Leave</i></div></div>
<img id=spark src="file://SPARK">
<div class=task><div class=icons><div class=app style="background:linear-gradient(135deg,#4aa3ff,#2563eb)"></div><div class=app></div><div class="app on" style="background:#2b6bd6"></div><div class="app on" style="background:#6264a7"></div><div class=app></div></div>
<div class=tray><i></i><img src="file://LOGO"><i></i><i></i><div>12:27<br>20.11.2026</div></div></div>
</div></div></div>"""
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--allow-file-access-from-files"])
    pg = b.new_page(viewport={"width": 1560, "height": 780}, device_scale_factor=2)
    open("/tmp/desk.html", "w").write(HTML.replace("SPARK", spark).replace("LOGO", logo))
    pg.goto("file:///tmp/desk.html"); pg.wait_for_timeout(500)
    pg.screenshot(path=out, omit_background=True); b.close()
