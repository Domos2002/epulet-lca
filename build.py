"""Épület-LCA – a program elkészítése a forrásból.

Forrás:   src/template.html (a program), src/materials.json (ÖKOBAUDAT-adatok), src/platform.js (belépés, felhős mentés)
          config.json (Supabase-kapcsolat)
Kimenet:  web/index.html + web/version.json   – az önálló (webes / telepíthető) változat, ezt teszi közzé a GitHub Pages
          dist/claude-artifact.html            – a Claude-oldalon futó változat (keret és platformréteg nélkül)

Futtatás: python3 build.py
"""
import json
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).parent
SRC = ROOT / "src"
cfg = json.loads((ROOT / "config.json").read_text(encoding="utf-8"))
tpl = (SRC / "template.html").read_text(encoding="utf-8")
data = (SRC / "materials.json").read_text(encoding="utf-8")
plat = (SRC / "platform.js").read_text(encoding="utf-8")


def rep(t, a, b):
    assert t.count(a) == 1, (a[:60], t.count(a))
    return t.replace(a, b)


base = tpl.replace("__DATA__", data.replace("</", "<\\/"))

# --- Claude-oldali változat
(ROOT / "dist").mkdir(exist_ok=True)
(ROOT / "dist" / "claude-artifact.html").write_text(base, encoding="utf-8")

# --- önálló változat
version = datetime.now(timezone.utc).strftime("%Y.%m.%d-%H%M")
cfg_js = json.dumps({**cfg, "version": version}, ensure_ascii=False)
html = rep(base, '<script type="application/json" id="lca-data">',
           f'<script>window.LCA_CONFIG = {cfg_js};</script>\n<script>\n{plat}\n</script>\n<script type="application/json" id="lca-data">')
html = rep(html, "Az automatikus kitöltés itt nem érhető el (engedélyezni kell, hogy az oldal Claude-ot használjon). Az űrlap kézzel kitölthető.",
           "Az automatikus kitöltéshez add meg az Anthropic API-kulcsot a ⋯ menü „MI-funkciók” pontjában. Az űrlap kézzel is kitölthető.")
html = rep(html, "A beépített szótár ezt a szót nem ismeri. Próbáld meg egy rövidebb vagy általánosabb szóval.",
           "A beépített szótár ezt a szót nem ismeri. Próbáld meg egy rövidebb vagy általánosabb szóval, vagy kapcsold be az MI-fordítást a ⋯ menü „MI-funkciók” pontjában.")
html = ('<!doctype html>\n<html lang="hu">\n<head>\n<meta charset="utf-8">\n'
        '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n'
        '<meta name="theme-color" content="#1d6a5a">\n<link rel="icon" type="image/png" href="icon.png">\n'
        '<link rel="apple-touch-icon" href="icon.png">\n<link rel="manifest" href="manifest.webmanifest">\n' + html)
i = html.index("</style>") + len("</style>")
html = html[:i] + "\n</head>\n<body>" + html[i:] + "\n</body>\n</html>\n"

out = ROOT / "web"
(out / "index.html").write_text(html, encoding="utf-8")
(out / "version.json").write_text(json.dumps({"version": version}), encoding="utf-8")
print(f"web/index.html és dist/claude-artifact.html kész · verzió {version} · {len(html.encode()) / 1e6:.2f} MB")
