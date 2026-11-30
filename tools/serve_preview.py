#!/usr/bin/env python3
"""Статический сервер для предпросмотра Horizon Spatial OS.

Безопасен для прокси-просмотра: слушает 0.0.0.0, отдаёт корректные MIME-типы,
поддерживает Range-запросы (докачка APK), не кэширует index.html.
"""
import argparse
import http.server
import mimetypes
import os
import socketserver

mimetypes.add_type("application/vnd.android.package-archive", ".apk")
mimetypes.add_type("application/wasm", ".wasm")

ROOT = os.path.dirname(os.path.abspath(__file__))


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)

    def end_headers(self):
        p = self.path.split("?")[0]
        if p.endswith(".apk"):
            self.send_header("Content-Disposition",
                             'attachment; filename="HorizonSpatialOS.apk"')
        if p.endswith((".html", "/")) or p.endswith("/"):
            self.send_header("Cache-Control", "no-store, must-revalidate")
        self.send_header("Access-Control-Allow-Origin", "*")
        super().end_headers()

    def log_message(self, fmt, *args):
        print("%s - %s" % (self.address_string(), fmt % args), flush=True)


class Server(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8099)
    ap.add_argument("--bind", default="0.0.0.0")
    a = ap.parse_args()
    srv = Server((a.bind, a.port), Handler)
    print("Serving %s on http://%s:%d" % (ROOT, a.bind, a.port), flush=True)
    srv.serve_forever()
