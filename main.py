#!/usr/bin/env python3
"""
Horizon Spatial OS — точка входа.

Поднимает локальный HTTPS-сервер (камера и гироскоп требуют secure context)
и открывает приложение. Также пробует включить adb-reverse, чтобы открыть
интерфейс на подключённом телефоне по https://localhost:8443 — это самый
простой путь получить «настоящий» secure context на Android без сертификатов.

Запуск:
    python3 main.py                 # сервер + открыть локально
    python3 main.py --port 8443     # свой порт
    python3 main.py --no-open       # только сервер
"""
import argparse
import os
import shutil
import subprocess
import sys
import threading
import time
import webbrowser

ROOT = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(ROOT, "tools"))


def try_adb_reverse(port):
    """adb reverse tcp:<port> tcp:<port> → телефон откроет https://localhost:<port>."""
    adb = shutil.which("adb")
    if not adb:
        return False
    try:
        out = subprocess.run([adb, "devices"], capture_output=True, text=True, timeout=5).stdout
        if "\tdevice" not in out:
            return False
        subprocess.run([adb, "reverse", "tcp:%d" % port, "tcp:%d" % port],
                       capture_output=True, timeout=5)
        subprocess.run([adb, "shell", "am", "start", "-a", "android.intent.action.VIEW",
                        "-d", "https://localhost:%d/index.html" % port],
                       capture_output=True, timeout=8)
        return True
    except Exception:
        return False


def main():
    ap = argparse.ArgumentParser(description="Horizon Spatial OS")
    ap.add_argument("--port", type=int, default=8443)
    ap.add_argument("--no-open", action="store_true")
    ap.add_argument("--no-tls", action="store_true", help="отключить HTTPS (не для телефона)")
    args = ap.parse_args()

    if try_adb_reverse(args.port):
        print("[main] adb reverse включён — телефону доступен https://localhost:%d" % args.port)

    # Открываем браузер чуть позже старта сервера
    if not args.no_open:
        scheme = "http" if args.no_tls else "https"
        def opener():
            time.sleep(1.2)
            try:
                webbrowser.open("%s://localhost:%d/index.html" % (scheme, args.port))
            except Exception:
                pass
        threading.Thread(target=opener, daemon=True).start()

    import serve_https
    sys.argv = ["serve_https", "--port", str(args.port)]
    if args.no_tls:
        sys.argv.append("--no-tls")
    serve_https.main()


if __name__ == "__main__":
    main()
