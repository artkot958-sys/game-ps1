#!/usr/bin/env python3
"""Собрать "чемоданчик" для установки APK без ссылки: один файл, внутри APK.

Зачем: иногда прокси-предпросмотр или GitHub недоступны с телефона.
Тогда достаточно скачать ОДИН html-файл и открыть его на телефоне — страница
сама соберёт APK из встроенных base64-чанков и отдаст его на скачивание.

    python3 tools/bundle_apk.py            # → download/horizon-apk-bundle.html
    python3 tools/bundle_apk.py --out x.html

Размер: APK + ~34 % (base64). Готовый файл открывается офлайн, без сервера.
"""
import argparse
import base64
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEFAULT_APK = os.path.join(ROOT, "download", "horizon-spatial-os.apk")
DEFAULT_OUT = os.path.join(ROOT, "download", "horizon-apk-bundle.html")
CHUNK = 512 * 1024  # строки по 512 КиБ base64 — браузер не давится длинной строкой


def build(apk_path, out_path):
    raw = open(apk_path, "rb").read()
    b64 = base64.b64encode(raw).decode("ascii")
    chunks = [b64[i:i + CHUNK] for i in range(0, len(b64), CHUNK)]
    total_mb = len(raw) / (1024 * 1024)
    app = {
        "name": "HorizonSpatialOS.apk",
        "size": len(raw),
        "chunks": len(chunks),
    }

    parts = []
    parts.append("""<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Horizon Spatial OS · APK одним файлом</title>
<style>
  :root{--meta:#0081FB;--bg:#050A18;--line:rgba(140,190,255,.16);--txt:#EAF3FF;--dim:#9DB2CE;--ok:#3DDC97}
  *{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
  html,body{margin:0;min-height:100%;background:var(--bg);color:var(--txt);
    font-family:"Inter",-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif}
  body{display:flex;align-items:center;justify-content:center;padding:22px 16px;
    background:radial-gradient(90% 60% at 50% -10%,rgba(0,129,251,.32),transparent 62%),
      radial-gradient(70% 50% at 90% 108%,rgba(0,178,255,.18),transparent 60%),var(--bg)}
  .card{width:100%;max-width:500px;background:rgba(18,28,52,.72);border:1px solid var(--line);
    border-radius:24px;padding:24px 20px 18px;backdrop-filter:blur(20px);
    box-shadow:0 24px 64px -22px rgba(0,10,40,.95),inset 0 1px 0 rgba(255,255,255,.08)}
  h1{margin:0 0 4px;font-size:18px;letter-spacing:-.2px}
  .sub{margin:0 0 18px;font-size:12.5px;color:var(--dim);line-height:1.45}
  button{margin-bottom:8px;display:flex;align-items:center;justify-content:center;gap:10px;width:100%;
    padding:16px;border:0;border-radius:16px;font:inherit;font-size:16px;font-weight:750;color:#fff;
    background:linear-gradient(135deg,var(--meta),#0057CC 60%,#003F9E);
    box-shadow:0 14px 34px -14px rgba(0,129,251,.95),inset 0 1px 0 rgba(255,255,255,.3);cursor:pointer}
  button:disabled{opacity:.55;cursor:default;box-shadow:none}
  button:active{transform:scale(.98)}
  .bar{height:6px;border-radius:99px;background:rgba(255,255,255,.08);overflow:hidden;margin:10px 0 8px}
  .bar i{display:block;height:100%;width:0;border-radius:99px;
    background:linear-gradient(90deg,var(--meta),#4FC3FF);transition:width .2s ease}
  .st{font-size:11.5px;color:var(--dim);text-align:center;min-height:16px}
  .st.ok{color:var(--ok)}
  .pill{display:inline-block;font-size:11px;color:#C6DAF5;padding:5px 9px;border-radius:9px;
    background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.07);margin:0 4px 4px 0}
  #out{font-size:12px}
  #out a{display:block;margin:12px 0 6px;padding:13px;border-radius:14px;text-align:center;
    color:#fff;text-decoration:none;font-weight:700;background:rgba(0,129,251,.25);border:1px solid rgba(0,129,251,.5)}
  .hint{margin-top:12px;font-size:11px;color:#7E93AE;line-height:1.5;text-align:center}
</style>
</head>
<body>
<div class="card">
  <h1>Horizon Spatial OS</h1>
  <p class="sub">APK встроен в этот файл. Нажмите кнопку — он соберётся на телефоне
     и сразу предложит установку. Интернет не нужен.</p>
  <div>
    <span class="pill" id="pSize"></span>
    <span class="pill">Android 8.0+</span>
    <span class="pill">Ландшафт</span>
  </div>
  <button id="btn" type="button">Собрать и скачать APK</button>
  <div class="bar"><i id="prog"></i></div>
  <div class="st" id="st">Готово к сборке</div>
  <div id="out"></div>
  <p class="hint">Если браузер блокирует скачивание из локального файла — откройте этот
     файл по HTTPS или через любой файловый менеджер.</p>
</div>
""")

    parts.append('<script type="application/json" id="app-meta">')
    parts.append(_json(app))
    parts.append("</script>\n")

    # Данные: каждый чанк — отдельный <script type="text/plain"> — браузер их не парсит
    for i, ch in enumerate(chunks):
        parts.append('<script type="text/plain" id="c%d">' % i)
        parts.append(ch)
        parts.append("</script>\n")

    parts.append("""<script>
(function () {
  "use strict";
  var meta = JSON.parse(document.getElementById("app-meta").textContent);
  var btn = document.getElementById("btn");
  var st = document.getElementById("st");
  var prog = document.getElementById("prog");
  var out = document.getElementById("out");
  var pSize = document.getElementById("pSize");
  pSize.textContent = (meta.size / 1048576).toFixed(1).replace(".", ",") + " МБ · " +
                      meta.chunks + " частей";

  function say(t, cls) { st.textContent = t; st.className = "st" + (cls ? " " + cls : ""); }

  function decodeChunks() {
    var parts = [];
    for (var i = 0; i < meta.chunks; i++) {
      var node = document.getElementById("c" + i);
      if (!node) throw new Error("нет части " + i);
      parts.push(node.textContent.replace(/\\s+/g, ""));
    }
    var bin = atob(parts.join(""));
    var bytes = new Uint8Array(bin.length);
    for (var j = 0; j < bin.length; j++) bytes[j] = bin.charCodeAt(j);
    return bytes;
  }

  function download(blob, name) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { a.remove(); }, 0);
    // Ссылка остаётся на случай, если автоматическое скачивание заблокировано
    out.innerHTML = "";
    var link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.textContent = "Скачать ещё раз (" + (meta.size / 1048576).toFixed(1).replace(".", ",") + " МБ)";
    out.appendChild(link);
    var tip = document.createElement("div");
    tip.className = "hint";
    tip.textContent = "Если файл не появился — нажмите ссылку выше.";
    out.appendChild(tip);
  }

  btn.addEventListener("click", function () {
    btn.disabled = true;
    say("Собираю APK…");
    prog.style.width = "8%";
    // Даём браузеру отрисовать прогресс перед тяжёлой синхронной работой
    setTimeout(function () {
      var bytes;
      try {
        bytes = decodeChunks();
      } catch (e) {
        say("Ошибка сборки: " + e.message, "");
        btn.disabled = false;
        return;
      }
      prog.style.width = "88%";
      say("Проверяю целостность…");
      setTimeout(function () {
        if (bytes.length !== meta.size) {
          say("Размер не совпал: " + bytes.length + " вместо " + meta.size, "");
          btn.disabled = false;
          return;
        }
        var blob = new Blob([bytes], { type: "application/vnd.android.package-archive" });
        download(blob, meta.name);
        prog.style.width = "100%";
        say("Готово: " + (bytes.length / 1048576).toFixed(1).replace(".", ",") + " МБ. Откройте файл в шторке.", "ok");
        btn.disabled = false;
      }, 40);
    }, 60);
  });
})();
</script>
</body>
</html>
""")
    html = "".join(parts)
    with open(out_path, "w", encoding="utf-8") as f:
        f.write(html)
    return len(raw), len(chunks), len(html.encode("utf-8"))


def _json(o):
    import json
    return json.dumps(o, ensure_ascii=False)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--apk", default=DEFAULT_APK)
    ap.add_argument("--out", default=DEFAULT_OUT)
    a = ap.parse_args()
    if not os.path.exists(a.apk):
        print("нет файла:", a.apk)
        sys.exit(1)
    raw, chunks, total = build(a.apk, a.out)
    print("APK %.1f МБ → %s (%.1f МБ, %d частей)" %
          (raw / 1048576, a.out, total / 1048576, chunks))
