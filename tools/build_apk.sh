#!/usr/bin/env bash
# ==============================================================================
#  Horizon Spatial OS — сборка APK из единого index.html
# ==============================================================================
#  Требуется:
#    • JDK 17                     (JAVA_HOME или java в PATH)
#    • Android SDK build-tools    (aapt2, d8, zipalign, apksigner)
#    • android.jar                (platform android-34)
#
#  Переменные окружения:
#    ANDROID_HOME    путь к SDK (…/Android/Sdk) — инструменты ищутся в build-tools
#    BUILD_TOOLS     конкретная версия, например 34.0.0
#    ANDROID_JAR     прямой путь к android.jar (перекрывает ANDROID_HOME)
#    KEYSTORE        keystore для подписи (по умолчанию tools/horizon.keystore)
#    KS_PASS/KEY_PASS/KS_ALIAS — пароли и алиас (по умолчанию horizonos/horizon)
#
#  Результат: download/horizon-spatial-os.apk
# ==============================================================================
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP="$ROOT/tools/app"
OUT="$ROOT/download"
WORK="$ROOT/.apk-build"

KS_ALIAS="${KS_ALIAS:-horizon}"
KS_PASS="${KS_PASS:-horizonos}"
KEY_PASS="${KEY_PASS:-$KS_PASS}"
KEYSTORE="${KEYSTORE:-$ROOT/tools/horizon.keystore}"

log() { printf "\033[1;34m==>\033[0m %s\n" "$*"; }
die() { printf "\033[1;31mERROR:\033[0m %s\n" "$*" >&2; exit 1; }

# ---------- 1. инструменты -----------------------------------------------------
command -v javac  >/dev/null 2>&1 || die "javac не найден (нужен JDK 17)"
command -v java   >/dev/null 2>&1 || die "java не найден (нужен JDK 17)"

BT=""
if [ -n "${BUILD_TOOLS:-}" ] && [ -n "${ANDROID_HOME:-}" ]; then
  BT="$ANDROID_HOME/build-tools/$BUILD_TOOLS"
elif [ -n "${ANDROID_HOME:-}" ] && [ -d "$ANDROID_HOME/build-tools" ]; then
  BT="$(ls -d "$ANDROID_HOME"/build-tools/* 2>/dev/null | sort -V | tail -n1)"
fi
for tool in aapt2 d8 zipalign apksigner; do
  if [ -n "$BT" ] && [ -x "$BT/$tool" ]; then
    export PATH="$BT:$PATH"
  fi
done
command -v aapt2     >/dev/null 2>&1 || die "aapt2 не найден (задайте ANDROID_HOME и BUILD_TOOLS)"
command -v d8        >/dev/null 2>&1 || die "d8 не найден"
command -v zipalign  >/dev/null 2>&1 || die "zipalign не найден"
command -v apksigner >/dev/null 2>&1 || die "apksigner не найден"

ANDROID_JAR="${ANDROID_JAR:-${ANDROID_HOME:-}/platforms/android-34/android.jar}"
[ -f "$ANDROID_JAR" ] || die "android.jar не найден: $ANDROID_JAR (задайте ANDROID_JAR)"

log "JDK:        $(javac -version 2>&1)"
log "build-tools: ${BT:-PATH}"
log "android.jar: $ANDROID_JAR"

# ---------- 2. подготовка ------------------------------------------------------
rm -rf "$WORK"
mkdir -p "$WORK"/{classes,dex,gen,assets,zip} "$OUT"

log "Копирую index.html и ассеты MediaPipe…"
cp "$ROOT/index.html" "$WORK/assets/index.html"
cp -r "$ROOT/mediapipe" "$WORK/assets/mediapipe"

# Скрываем кнопку скачивания APK внутри приложения (мы уже в нём)
python3 - "$WORK/assets/index.html" <<'PY'
import sys
p = sys.argv[1]
src = open(p, encoding="utf-8").read()
marker = "<!-- IN_APP_ASSET -->"
inject = ('<script>' + marker + '\n'
          'document.documentElement.classList.add("in-app");\n'
          '</script>')
if marker not in src:
    src = src.replace("</body>", inject + "\n</body>", 1)
    open(p, "w", encoding="utf-8").write(src)
PY

# ---------- 3. ресурсы + манифест ---------------------------------------------
log "aapt2 compile / link…"
aapt2 compile --dir "$APP/res" -o "$WORK/res.zip"
aapt2 link -o "$WORK/base.apk" \
  -I "$ANDROID_JAR" \
  --manifest "$APP/AndroidManifest.xml" \
  -A "$WORK/assets" \
  --java "$WORK/gen" \
  "$WORK/res.zip"

# ---------- 4. java → dex ------------------------------------------------------
log "javac / d8…"
javac -encoding UTF-8 -source 8 -target 8 \
  -bootclasspath "$ANDROID_JAR" -classpath "$ANDROID_JAR" \
  -d "$WORK/classes" \
  "$WORK/gen/com/horizonspatial/os/R.java" \
  "$APP/src/com/horizonspatial/os/MainActivity.java" 2>&1 | grep -v 'bootstrap\|deprecat' || true

mapfile -t CLASSES < <(find "$WORK/classes" -name '*.class')
d8 --min-api 26 --release --output "$WORK/dex" "${CLASSES[@]}"

# ---------- 5. упаковка --------------------------------------------------------
# ВАЖНО: с Android 11 (targetSdk >= 30) установщик требует, чтобы resources.arsc
# лежал в APK БЕЗ сжатия и был выровнен по 4 байта. Иначе — молчаливое
# «Приложение не установлено». `zipalign` это НЕ лечит: он выравнивает смещения,
# но не меняет способ упаковки (сжатый arsc остаётся сжатым). Поэтому архив
# собираем сами: arsc кладём первым и только STORED, дальше всё остальное.
log "Упаковка APK (resources.arsc без сжатия)…"
( cd "$WORK/zip" && unzip -q ../base.apk && cp ../dex/classes.dex classes.dex && rm -rf META-INF )

python3 "$ROOT/tools/pack_apk.py" "$WORK/zip" "$WORK/unsigned.apk"

zipalign -f -p 4 "$WORK/unsigned.apk" "$WORK/aligned.apk"

# ---------- 5b. контроль требований установщика --------------------------------
python3 "$ROOT/tools/check_apk.py" "$WORK/aligned.apk"

# ---------- 6. подпись ---------------------------------------------------------
if [ ! -f "$KEYSTORE" ]; then
  log "Создаю отладочный keystore: $KEYSTORE"
  keytool -genkeypair -v -keystore "$KEYSTORE" -alias "$KS_ALIAS" \
    -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass "$KS_PASS" -keypass "$KEY_PASS" \
    -dname "CN=Horizon Spatial OS, OU=Cardboard, O=HorizonSpatial, C=RU" >/dev/null
fi

log "Подпись apksigner (v1+v2+v3)…"
rm -f "$OUT/horizon-spatial-os.apk"
apksigner sign --ks "$KEYSTORE" --ks-key-alias "$KS_ALIAS" \
  --ks-pass "pass:$KS_PASS" --key-pass "pass:$KEY_PASS" \
  --min-sdk-version 26 --max-sdk-version 34 \
  --v1-signing-enabled true --v2-signing-enabled true --v3-signing-enabled true \
  --out "$OUT/horizon-spatial-os.apk" "$WORK/aligned.apk"

apksigner verify --verbose "$OUT/horizon-spatial-os.apk" | head -n 6 || true
python3 "$ROOT/tools/check_apk.py" "$OUT/horizon-spatial-os.apk"

SIZE=$(du -h "$OUT/horizon-spatial-os.apk" | cut -f1)
log "Готово: download/horizon-spatial-os.apk ($SIZE)"
log "Установка: adb install -r download/horizon-spatial-os.apk"
