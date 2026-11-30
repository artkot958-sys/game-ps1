#!/usr/bin/env python3
"""Упаковать APK без сжатия resources.arsc (требование Android 11+, targetSdk >= 30).

    python3 tools/pack_apk.py <папка-распаковки> <выходной.apk>

Раскладываем так:
  1. resources.arsc  — первым, только STORED (без сжатия), выравнивание 4 байта;
  2. AndroidManifest.xml, res/**;
  3. ассеты (index.html, MediaPipe);
  4. classes*.dex;
  5. всё остальное.

Сжатый resources.arsc приводит к молчаливому «Приложение не установлено»
на Android 11+, а zipalign это не исправляет.
"""
import os
import sys
import zipfile

ALIGN = 4
STORED = {"resources.arsc"}


def collect(src):
    out = []
    for root, _dirs, files in os.walk(src):
        for f in files:
            full = os.path.join(root, f)
            rel = os.path.relpath(full, src).replace(os.sep, "/")
            out.append(rel)
    return out


def rank(rel):
    if rel == "resources.arsc":
        return (0, rel)
    if rel == "AndroidManifest.xml":
        return (1, rel)
    if rel.startswith("res/"):
        return (2, rel)
    if rel.startswith("assets/"):
        return (3, rel)
    if rel.startswith("classes") and rel.endswith(".dex"):
        return (4, rel)
    return (5, rel)


def main(src, out):
    entries = sorted(collect(src), key=rank)
    if "resources.arsc" not in entries:
        print("ОШИБКА: в папке нет resources.arsc", file=sys.stderr)
        return 1

    with zipfile.ZipFile(out, "w") as z:
        for rel in entries:
            full = os.path.join(src, rel)
            with open(full, "rb") as fh:
                data = fh.read()
            info = zipfile.ZipInfo(rel, date_time=(1980, 1, 1, 0, 0, 0))
            info.external_attr = 0o644 << 16
            if rel in STORED:
                info.compress_type = zipfile.ZIP_STORED
            else:
                info.compress_type = zipfile.ZIP_DEFLATED
            # Заголовок локального файла: 30 байт + имя + extra. Чтобы данные
            # начинались с кратного 4 смещения, добавляем extra-поле нужной длины
            # (zipalign потом подтвердит/поправит, но лучше сразу ровно).
            info.extra = b""
            head = 30 + len(rel.encode("utf-8"))
            pad = (-head) % ALIGN
            if pad:
                # валидное extra-поле: id 0xD935, размер, данные
                pad = 4 if pad < 4 else pad
                info.extra = (0xD935).to_bytes(2, "little") + (pad - 4).to_bytes(2, "little") + b"\x00" * (pad - 4)
            z.writestr(info, data, compress_type=info.compress_type)

    print("упаковано файлов:", len(entries))
    return 0


if __name__ == "__main__":
    if len(sys.argv) != 3:
        print(__doc__)
        sys.exit(2)
    sys.exit(main(sys.argv[1], sys.argv[2]))
