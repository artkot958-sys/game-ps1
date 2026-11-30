#!/usr/bin/env python3
"""Проверить, что APK пройдёт установку на современном Android.

    python3 tools/check_apk.py download/horizon-spatial-os.apk

Проверяем то, из-за чего установщик молча пишет «Приложение не установлено»:
  • resources.arsc существует и лежит БЕЗ сжатия;
  • данные resources.arsc начинаются со смещения, кратного 4;
  • есть AndroidManifest.xml и classes.dex;
  • все записи читаются (zip не битый).
"""
import sys
import zipfile

ALIGN = 4


def check(path):
    problems = []
    notes = []
    try:
        z = zipfile.ZipFile(path)
    except zipfile.BadZipFile:
        return ["файл повреждён (не zip)"], notes

    names = set(z.namelist())
    for need in ("AndroidManifest.xml", "classes.dex", "resources.arsc"):
        if need not in names:
            problems.append("нет " + need)

    arsc = z.getinfo("resources.arsc") if "resources.arsc" in names else None
    if arsc is not None:
        data_off = arsc.header_offset + 30 + len(arsc.filename.encode("utf-8")) + len(arsc.extra)
        notes.append("resources.arsc: method=%d, data_offset=%d (%%4=%d)"
                     % (arsc.compress_type, data_off, data_off % ALIGN))
        if arsc.compress_type != zipfile.ZIP_STORED:
            problems.append("resources.arsc СЖАТ (нужен STORED) — Android 11+ не установит")
        if data_off % ALIGN:
            problems.append("resources.arsc не выровнен по %d байта" % ALIGN)

    # целостность
    bad = z.testzip()
    if bad:
        problems.append("повреждена запись: " + bad)

    return problems, notes


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(2)
    rc = 0
    for p in sys.argv[1:]:
        problems, notes = check(p)
        for n in notes:
            print("  " + n)
        if problems:
            for x in problems:
                print("ОШИБКА: " + x)
            rc = 1
        else:
            print("OK: %s — установка не будет отвергнута из-за упаковки" % p)
    sys.exit(rc)
