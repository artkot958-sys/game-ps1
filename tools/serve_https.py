#!/usr/bin/env python3
"""
HTTPS-сервер для запуска Horizon Spatial OS на телефоне.

Камера (getUserMedia) и датчики ориентации в Chrome работают ТОЛЬКО в
secure context: HTTPS или localhost. Этот скрипт поднимает HTTPS с
самоподписанным сертификатом для вашей локальной сети.

Использование:
    python3 tools/serve_https.py                 # порт 8443
    python3 tools/serve_https.py --port 9000
    python3 tools/serve_https.py --no-tls        # просто HTTP (localhost/ПК)

Скрипт напечатает адреса вида:
    https://192.168.1.42:8443

На телефоне откройте этот адрес, примите предупреждение о сертификате
(«Дополнительно» → «Перейти на сайт») и нажмите «Запустить Meta Horizon OS».
"""
import argparse
import http.server
import ipaddress
import os
import socket
import ssl
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CERT_DIR = os.path.join(ROOT, ".certs")
CERT_FILE = os.path.join(CERT_DIR, "dev-cert.pem")
KEY_FILE = os.path.join(CERT_DIR, "dev-key.pem")


class Handler(http.server.SimpleHTTPRequestHandler):
    """Раздача файлов репозитория + правильные MIME-типы и CORS."""

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        self.send_header("Access-Control-Allow-Origin", "*")
        # Разрешаем WebAssembly-потоки MediaPipe без COOP/COEP-танцев
        self.send_header("Cross-Origin-Opener-Policy", "same-origin")
        self.send_header("Cross-Origin-Embedder-Policy", "credentialless")
        self.send_header("Permissions-Policy", "camera=*, gyroscope=*, accelerometer=*, microphone=()")
        super().end_headers()

    def guess_type(self, path):
        lower = path.lower()
        if lower.endswith(".apk"):
            return "application/vnd.android.package-archive"
        if lower.endswith(".wasm"):
            return "application/wasm"
        if lower.endswith((".tflite", ".data", ".binarypb")):
            return "application/octet-stream"
        if lower.endswith(".js"):
            return "application/javascript"
        return super().guess_type(path)

    def log_message(self, fmt, *args):
        sys.stderr.write("[HTTPS] " + (fmt % args) + "\n")


def local_ips():
    ips = set()
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            ips.add(info[4][0])
    except Exception:
        pass
    # «Основной» адрес — через фиктивное соединение
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ips.add(s.getsockname()[0])
        s.close()
    except Exception:
        pass
    out = []
    for ip in sorted(ips):
        try:
            a = ipaddress.ip_address(ip)
        except ValueError:
            continue
        if a.is_loopback or a.is_link_local:
            continue
        out.append(ip)
    return out


def ensure_cert():
    os.makedirs(CERT_DIR, exist_ok=True)
    if os.path.exists(CERT_FILE) and os.path.exists(KEY_FILE):
        return True
    sans = ["DNS:localhost", "IP:127.0.0.1"]
    for ip in local_ips():
        sans.append("IP:" + ip)
    cmd = [
        "openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes",
        "-keyout", KEY_FILE, "-out", CERT_FILE, "-days", "825",
        "-subj", "/CN=Horizon Spatial OS Dev",
        "-addext", "subjectAltName=" + ",".join(sans),
    ]
    try:
        subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        return True
    except Exception as e:
        print("Не удалось создать сертификат:", e, file=sys.stderr)
        return False


def main():
    ap = argparse.ArgumentParser(description="HTTPS-сервер для Horizon Spatial OS")
    ap.add_argument("--port", type=int, default=8443)
    ap.add_argument("--bind", default="0.0.0.0")
    ap.add_argument("--no-tls", action="store_true", help="запустить без TLS (HTTP)")
    args = ap.parse_args()

    httpd = http.server.ThreadingHTTPServer((args.bind, args.port), Handler)

    scheme = "http"
    if not args.no_tls:
        if ensure_cert():
            ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
            ctx.load_cert_chain(CERT_FILE, KEY_FILE)
            httpd.socket = ctx.wrap_socket(httpd.socket, server_side=True)
            scheme = "https"
        else:
            print("TLS недоступен (нет openssl) — работаю по HTTP.", file=sys.stderr)

    print("=" * 62)
    print(" Horizon Spatial OS — сервер запущен")
    print("=" * 62)
    print(" Локально:      %s://localhost:%d/index.html" % (scheme, args.port))
    for ip in local_ips():
        print(" С телефона:    %s://%s:%d/index.html" % (scheme, ip, args.port))
    print("-" * 62)
    print(" APK (1 клик):  %s://localhost:%d/download/horizon-spatial-os.apk" % (scheme, args.port))
    print("-" * 62)
    if scheme == "https":
        print(" Примите предупреждение о самоподписанном сертификате.")
    print(" Ctrl+C — остановить.")
    print("=" * 62)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nОстановлено.")


if __name__ == "__main__":
    main()
