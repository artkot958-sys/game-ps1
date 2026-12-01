/* Проверка пространственной привязки окон (комната, а не HUD) и оптимизаций.
   11-й набор тестов: то, из-за чего прошлая версия была отклонена. */
const { JSDOM, VirtualConsole } = require("jsdom");
const fs = require("fs");
const html = fs.readFileSync("/home/user/game-ps1/index.html", "utf8");
const errors = [];
const vc = new VirtualConsole();
vc.on("jsdomError", (e) => errors.push("jsdomError: " + (e && e.message)));
vc.on("error", (...a) => errors.push("console.error: " + a.join(" ")));

const dom = new JSDOM(html, {
  runScripts: "dangerously", pretendToBeVisual: true, url: "https://localhost/", virtualConsole: vc,
  beforeParse(win) {
    win.requestAnimationFrame = (cb) => setTimeout(() => cb(performance.now()), 16);
    win.navigator.mediaDevices = { getUserMedia: async () => { throw new Error("no cam"); } };
    win.Element.prototype.requestFullscreen = () => Promise.resolve();
    win.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
    win.HTMLCanvasElement.prototype.getContext = () => ({
      drawImage() {}, clearRect() {}, setTransform() {}, scale() {}, beginPath() {}, moveTo() {}, lineTo() {},
      stroke() {}, arc() {}, fill() {}, save() {}, restore() {}, translate() {},
      createLinearGradient() { return { addColorStop() {} }; }, setLineDash() {}
    });
    const rect = { left: 0, top: 0, width: 800, height: 400, right: 800, bottom: 400, x: 0, y: 0 };
    const orig = win.Element.prototype.getBoundingClientRect;
    win.Element.prototype.getBoundingClientRect = function () {
      if (this.id === "eyeL") return rect;
      if (this.id === "eyeR") return { left: 800, top: 0, width: 800, height: 400, right: 1600, bottom: 400, x: 800, y: 0 };
      return orig.call(this);
    };
  }
});

const win = dom.window, doc = win.document;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = [];
const ok = (n, c, e) => out.push((c ? "PASS " : "FAIL ") + n + (e ? " :: " + e : ""));

(async () => {
  await sleep(300);
  const HSO = win.HSO;
  doc.querySelector("#btnLaunch").click();
  await sleep(900);
  const S = HSO.state.sensor;
  S.has = true; S.yawS = 0; S.pitchS = 0;

  /* ---------- 1. слой мира больше не вращается против головы ---------- */
  const worldEl = doc.querySelector("#eyeL .space3d .world");
  ok("слой мира существует", !!worldEl);
  HSO.world.update(0.016);
  const wTf = worldEl ? (worldEl.style.transform || "") : "";
  ok("слой мира не крутится за головой", !/rotate[XY]\(/.test(wTf), "transform=" + (wTf || "(пусто)"));

  /* ---------- 2. окно закреплено в комнате ---------- */
  HSO.wm.order.slice().forEach((id) => HSO.wm.close(id, true));
  await sleep(500);
  const w = HSO.wm.open("calc");
  await sleep(350);
  ok("окно закреплено (pinned)", w.pinned === true);
  ok("у окна есть мировые углы", typeof w.roomYaw === "number" && typeof w.roomPitch === "number" && w.roomD > 0,
     "yaw=" + w.roomYaw.toFixed(1) + " pitch=" + w.roomPitch.toFixed(1) + " d=" + w.roomD);

  const yawRoom = w.roomYaw;
  w.syncFromWorld(true);
  const x0 = w.tx;
  const eyeW2 = HSO.layout.eyeW / 2;

  S.yawS = 30;
  w.syncFromWorld(false);
  ok("поворот головы уводит окно с экрана", Math.abs(w.tx) > Math.abs(x0) + 40,
     x0.toFixed(0) + " → " + w.tx.toFixed(0) + " (полуширина " + eyeW2 + ")");
  ok("окно уходит за край глаза", Math.abs(w.tx) > eyeW2, "|tx|=" + Math.abs(w.tx).toFixed(0));
  ok("мировой угол не изменился", w.roomYaw === yawRoom, "yaw=" + w.roomYaw.toFixed(1));

  S.yawS = 0;
  w.syncFromWorld(false);
  ok("вернулись взглядом — окно на прежнем месте", Math.abs(w.tx - x0) < 0.5,
     w.tx.toFixed(2) + " vs " + x0.toFixed(2));

  /* ---------- 3. вертикаль тоже в мире ---------- */
  S.pitchS = 12;
  w.syncFromWorld(false);
  const yDown = w.ty;
  S.pitchS = -12;
  w.syncFromWorld(false);
  ok("наклон головы двигает окно по вертикали", Math.abs(w.ty - yDown) > 30,
     yDown.toFixed(0) + " → " + w.ty.toFixed(0));
  S.pitchS = 0;

  /* ---------- 4. перетаскивание запоминает угол в комнате ---------- */
  S.yawS = 0;
  w.pinned = false;
  w.tx = 180; w.ty = -30; w.tz = 0;
  HSO.layout.fromScreen(w);
  ok("после перетаскивания угол сохранён в комнате", Math.abs(w.roomYaw) > 2,
     "yaw=" + w.roomYaw.toFixed(1) + " pitch=" + w.roomPitch.toFixed(1));
  w.pinned = true;

  /* ---------- 5. кнопка «Центрировать перед собой» ---------- */
  S.yawS = -45;
  w.roomYaw = 10;
  HSO.wm.updateOffscreen();
  const ind = doc.querySelector("#eyeL [data-offscreen]");
  ok("индикатор «окно за спиной» появился", ind && ind.classList.contains("on"));
  const indName = ind ? ind.querySelector("[data-offscreen-name]").textContent : "";
  ok("в индикаторе имя окна", /Калькулятор/i.test(indName), indName || "(пусто)");
  ok("у кнопки есть подпись «Центрировать» для человека",
     ind && /Центрировать/i.test(ind.querySelector(".offs-btn").textContent));
  const btn = ind.querySelector(".offs-btn");
  ok("кнопка центрирования нажимается виртуальной рукой/пальцем", !!btn && btn.tagName === "BUTTON");
  btn.click();
  await sleep(200);
  ok("окно вернулось перед глазами", Math.abs(w.roomYaw - (-45)) < 1 && Math.abs(w.tx) < 6,
     "yaw=" + w.roomYaw.toFixed(1) + " (взгляд -45), tx=" + w.tx.toFixed(1));
  ok("индикатор погас после центрирования", !doc.querySelector("#eyeL [data-offscreen]").classList.contains("on"));

  const dockBtn = doc.querySelector("#eyeL .dock-app.dock-center");
  ok("кнопка центрирования есть в доке", !!dockBtn);
  S.yawS = 20; w.roomYaw = 0; w.syncFromWorld(false);
  dockBtn.click();
  await sleep(150);
  ok("док-кнопка ставит окно перед собой", Math.abs(w.roomYaw - 20) < 1, "yaw=" + w.roomYaw.toFixed(1));

  /* ---------- 6. окна дублируются в оба глаза, индикатор тоже ---------- */
  ok("индикатор в обоих глазах", doc.querySelectorAll("[data-offscreen]").length === 2,
     "найдено " + doc.querySelectorAll("[data-offscreen]").length);

  /* ---------- 7. камера не зумится, окна — отдельные слои ---------- */
  HSO.state.sensor.has = false;
  HSO.world.update(0.016);
  const pt = doc.querySelector("#eyeL [data-passthrough]");
  ok("passthrough без scale", !/scale\(/.test(pt.style.transform || ""), pt.style.transform || "(пусто)");
  const css = Array.from(doc.querySelectorAll("style")).map((s) => s.textContent).join("\n");
  ok("touch-профиль: у окна свой композитный слой",
     /html\.touch \.win\{[^}]*will-change:transform/.test(css));
  ok("touch-профиль: окно не режет сцену (overflow visible)",
     /html\.touch \.space3d\{[^}]*overflow:visible/.test(css));

  /* ---------- 8. MediaPipe: 320×240 и каждый 2-й кадр ---------- */
  ok("трекинг 320×240", HSO.hands.TP_W === 320 && HSO.hands.TP_H === 240,
     HSO.hands.TP_W + "×" + HSO.hands.TP_H);
  ok("обрабатывается каждый 2-й кадр", HSO.hands.frameSkip === 2, "skip=" + HSO.hands.frameSkip);
  const cv2 = HSO.hands.tpCanvas();
  ok("offline-канвас нужного размера", cv2.width === 320 && cv2.height === 240, cv2.width + "×" + cv2.height);

  /* ---------- 9. комната переживает перезапуск ---------- */
  ok("есть сохранение комнаты", typeof HSO.wm.saveRoom === "function" && typeof HSO.wm.restoreRoom === "function");
  HSO.wm.saveRoom();
  const saved = win.localStorage.getItem(HSO.const.STORE_KEYS.room);
  ok("углы записаны в localStorage", !!saved && saved.indexOf("yaw") > -1, (saved || "").slice(0, 80));

  console.log(out.join("\n"));
  console.log("ERRORS:", errors.length);
  errors.slice(0, 8).forEach((e) => console.log("  " + e));
  console.log("SUMMARY fails=" + out.filter((l) => l.startsWith("FAIL")).length + " total=" + out.length);
  process.exit(0);
})();
