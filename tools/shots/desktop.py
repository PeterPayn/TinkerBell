#!/usr/bin/env python3
"""Marketing picture: the bottom-right corner of a light Windows 11 style desktop. Spark sits right above the taskbar,
a document and a call are open behind it and run off the top and left edges, which feather out (transparent PNG),
so it reads as a piece of a real screen where you can imagine the rest.
Usage: python3 -I tools/shots/desktop.py SPARK_PNG OUT_PNG   (SPARK_PNG: the `spark-desk` shot of `make shots-demo`, shot at scale 2)
Everything is drawn in CSS and only imitates the look. No Microsoft logos or artwork."""
import datetime, os, sys
from PIL import Image
from playwright.sync_api import sync_playwright

spark, out = os.path.abspath(sys.argv[1]), sys.argv[2]
logo = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "phone", "icon-192.png"))
HTML = """<!doctype html><meta charset=utf-8><style>
*{box-sizing:border-box} html,body{margin:0;background:transparent} body{width:1280px;height:520px;font:13px 'Segoe UI','Inter','DejaVu Sans',sans-serif;color:#1b1b1b}
.screen{position:absolute;inset:0;overflow:hidden;background:radial-gradient(ellipse 70% 90% at 60% 90%,#7fc4ff 0%,#4c8cf0 35%,#2c4fc0 70%,#1b2f86 100%)}
.fade{position:absolute;inset:0;-webkit-mask-image:linear-gradient(to right,transparent 0,#000 9%,#000 100%);mask-image:linear-gradient(to right,transparent 0,#000 9%,#000 100%)}
.fade2{position:absolute;inset:0;-webkit-mask-image:linear-gradient(to bottom,transparent 0,#000 16%,#000 100%);mask-image:linear-gradient(to bottom,transparent 0,#000 16%,#000 100%)}
.win{position:absolute;border-radius:8px;overflow:hidden;background:#fff;border:1px solid #cfcfcf;box-shadow:0 10px 32px rgba(0,0,0,.35)}
.bar{height:32px;display:flex;align-items:center;padding-left:11px;background:#f3f3f3;font-size:12px;gap:8px;border-bottom:1px solid #e2e2e2}
.ic{width:15px;height:15px;border-radius:3px}.ctl{margin-left:auto;display:flex;height:100%}.ctl i{width:40px;display:flex;align-items:center;justify-content:center;font-style:normal;color:#333;font-size:12px}
.tabs{display:flex;gap:18px;padding:6px 16px 0;background:#f3f3f3;font-size:12px;height:28px}.tabs span.on{border-bottom:3px solid #2b6bd6;padding-bottom:4px;font-weight:600}
.page{background:#e9e9e9;height:100%;padding:12px 40px}.sheet{background:#fff;height:100%;padding:20px 34px;font:14px Georgia,'DejaVu Serif',serif;line-height:1.5;box-shadow:0 1px 6px rgba(0,0,0,.25)}
.sheet h1{font-size:20px;margin:0 0 8px}.sheet table{border-collapse:collapse;width:100%;margin:8px 0;font-size:13px}.sheet td,.sheet th{border:1px solid #aaa;padding:3px 8px;text-align:left}
.typo{text-decoration:underline wavy #d13438;text-decoration-thickness:1px}
.callbar{height:34px;background:#2b2b40;color:#fff;display:flex;align-items:center;padding:0 14px;gap:12px;font-size:12px}.callbar .time{margin-left:auto}
.meet{display:flex;background:#1f1f2e;height:100%}.tiles{width:400px;padding:6px}.grid{display:grid;grid-template-columns:1fr 1fr;gap:6px}
.tile{border-radius:7px;display:flex;align-items:center;justify-content:center;position:relative;color:#fff;height:250px}
.av{width:56px;height:56px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:22px;font-weight:700;background:rgba(255,255,255,.22)}
.tile span{position:absolute;left:7px;bottom:6px;font-size:11px;background:rgba(0,0,0,.6);padding:2px 7px;border-radius:4px}
.ctrls{display:flex;gap:10px;align-items:center;justify-content:center;height:56px}.ctrls i{width:34px;height:34px;border-radius:50%;background:#4a4a68;display:block}.ctrls .leave{width:84px;border-radius:17px;background:#d13438;color:#fff;font-style:normal;font-size:12px;display:flex;align-items:center;justify-content:center}
.chat{flex:1;background:#262638;padding:10px 12px;color:#e9e9f2;font-size:12px;line-height:1.35;border-left:1px solid #3a3a52}
.msg{margin-bottom:8px}.msg b{display:block;font-size:11px;color:#9fa2e6;font-weight:600}
.task{position:absolute;left:0;right:0;bottom:0;height:56px;background:rgba(243,243,243,.96);border-top:1px solid #d6d6d6}
.icons{position:absolute;left:48px;top:10px;display:flex;gap:10px}
.app{width:36px;height:36px;border-radius:8px;position:relative;background:#e4e4e4}.app.on::after{content:"";position:absolute;left:10px;right:10px;bottom:-2px;height:3px;border-radius:2px;background:#2b6bd6}
.tray{position:absolute;right:16px;top:0;height:56px;display:flex;align-items:center;gap:12px;font-size:11px;line-height:1.25;text-align:right;color:#222}
.tray img{width:21px;height:21px;border-radius:5px}.tray i{width:14px;height:14px;border-radius:3px;background:#8a8a8a;display:block}
#caret{position:absolute;width:2px;background:#f2f2f2;border-radius:1px}
#spark{position:absolute;left:296px;top:344px;width:960px;border-radius:12px;box-shadow:0 10px 30px rgba(0,0,0,.55),0 0 0 1px rgba(0,0,0,.4)}
</style>
<div class=fade><div class=fade2><div class=screen>
<div class=win style="left:-110px;top:-190px;width:700px;height:660px"><div class=bar><div class=ic style="background:#2b6bd6"></div>Q4 Budget Review.docx<div class=ctl><i>&#8211;</i><i>&#9633;</i><i>&#10005;</i></div></div>
<div class=tabs><span class=on>Home</span><span>Insert</span><span>Layout</span><span>Review</span><span>View</span></div>
<div class=page><div class=sheet><h1>Q4 Budget Review: Avengers Initiative</h1>
<p>Prepared for the Stark Expo steering group. All figures in millions, all explosions accounted for (mostly).</p>
<table><tr><th>Project</th><th>Plan</th><th>Actual</th></tr><tr><td>Helicarrier refit</td><td>42.0</td><td>57.5</td></tr><tr><td>Avengers Tower upkeep</td><td>18.0</td><td>19.2</td></tr><tr><td>Quinjet repairs (parking)</td><td>1.5</td><td>6.8</td></tr></table>
<p>Variance is driven mainly by the <span class=typo>Helicarier</span> refit and one regrettable parking <span class=typo>incidnet</span>. Proofread by: Steve.</p><h2 style="font-size:16px;margin:10px 0 4px">Next steps</h2><ul style="margin:0;padding-left:22px"><li>Confirm the Expo budget with Pepper</li><li>Ask Fury nicely (again)</li><li>Keep Steve away from the Helicarrier keyboard</li></ul><h2 style="font-size:16px;margin:10px 0 4px">Risks</h2><table><tr><th>Risk</th><th>Owner</th><th>Status</th></tr><tr><td>Suit parking permit expired</td><td>Tony</td><td>Open</td></tr><tr><td>Lab insurance unsigned</td><td>Parker</td><td>Open</td></tr><tr><td>Cape caught in the Quinjet door</td><td>Thor</td><td>Closed</td></tr></table><p>Next review: Friday, same time, same snacks.</p></div></div></div>
<div class=win style="left:600px;top:-130px;width:660px;height:594px"><div class=bar><div class=ic style="background:#6264a7"></div>Helicarrier sync | Meeting<div class=ctl><i>&#8211;</i><i>&#9633;</i><i>&#10005;</i></div></div>
<div class=callbar><b>Helicarrier sync</b><span>5 people</span><span class=time>12:27</span></div>
<div class=meet><div class=tiles><div class=grid><div class=tile style="background:linear-gradient(135deg,#7a2020,#d9a62e)"><div class=av>IM</div><span>IronMan_Official</span></div><div class=tile style="background:#2f4a6e"><div class=av>S</div><span>Steve Rogers</span></div></div>
<div class=ctrls><i></i><i></i><i></i><i class=leave>Leave</i></div></div>
<div class=chat><div class=msg><b>Steve Rogers</b>helloooo?? can anyone heaar me</div><div class=msg><b>Steve Rogers</b>,jjkkk how do i ,ute</div><div class=msg><b>Steve Rogers</b>found the capslock</div><div class=msg><b>IronMan_Official</b>Steve. You are on mute.</div></div></div></div>
<img id=spark src="file://SPARK"><div id=caret style="left:CARETX;top:CARETY;height:CARETH"></div>
<div class=task><div class=icons><div class="app on" style="background:#2b6bd6"></div><div class="app on" style="background:#6264a7"></div></div>
<div class=tray><i></i><img src="file://LOGO"><i></i><i></i><div>12:27<br>DATE</div></div></div>
</div></div></div>"""
# The screenshot has no text cursor: find where the typed text ends and draw one there (Spark is drawn at half size, so 2x px = css px).
im = Image.open(spark).convert("RGB")
xs, ys = [], []
for y in range(int(im.height * 0.5), int(im.height * 0.8)):
    for x in range(60, im.width - 60):
        r, g, b = im.getpixel((x, y))
        if r > 190 and g > 190 and b > 160 and abs(r - g) < 40:
            xs.append(x); ys.append(y)
cx, y0, y1 = max(xs) + 6, min(ys) - 3, max(ys) + 3
SX, SY, SCALE = 296, 344, 960 / im.width
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--allow-file-access-from-files"])
    pg = b.new_page(viewport={"width": 1280, "height": 520}, device_scale_factor=2)
    open("/tmp/desk.html", "w").write(HTML.replace("SPARK", spark).replace("LOGO", logo).replace("CARETX", f"{SX + cx * SCALE:.1f}px").replace("CARETY", f"{SY + y0 * SCALE:.1f}px").replace("DATE", datetime.date.today().strftime("%d.%m.%Y")).replace("CARETH", f"{(y1 - y0) * SCALE:.1f}px"))
    pg.goto("file:///tmp/desk.html"); pg.wait_for_timeout(500)
    pg.screenshot(path=out, omit_background=True); b.close()
