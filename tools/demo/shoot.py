# Screenshots of the demo pages. Usage: python3 -I shoot.py OUTDIR
import sys, os
from playwright.sync_api import sync_playwright

out = sys.argv[1]
shots = [
    ("demo-qmd.html", "qmd-split-light.png", {}, None),
    ("demo-qmd.html", "qmd-split-dark.png", {"color_scheme": "dark"}, None),
    ("demo-track.html", "qmd-track.png", {}, None),
    ("demo-r.html", "r-split.png", {}, None),
    ("demo-three.html", "three-way.png", {}, None),
    ("demo-qmd.html", "qmd-unified-nowrap.png", {}, "uw"),
    ("demo-qmd.html", "qmd-help.png", {}, "?"),
]
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    for page_file, png, ctx_opts, keys in shots:
        ctx = b.new_context(viewport={"width": 1400, "height": 860}, device_scale_factor=1, **ctx_opts)
        pg = ctx.new_page()
        errors = []
        pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        pg.goto("file://" + os.path.join(out, page_file))
        pg.wait_for_timeout(300)
        if keys:
            pg.locator(".wd-root").focus()
            for k in keys:
                pg.keyboard.press(k)
                pg.wait_for_timeout(150)
        else:
            pg.locator(".wd-root").focus()
            pg.keyboard.press("n")
            pg.wait_for_timeout(500)
        pg.screenshot(path=os.path.join(out, png))
        print(png, "errors:", errors)
        ctx.close()
    b.close()
