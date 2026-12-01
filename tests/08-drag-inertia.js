/* Инерция перетаскивания и сохранение пользовательского поворота окна:
   1) бросок окна пальцем — окно продолжает ехать и плавно останавливается;
   2) бросок в стену — компонент скорости обнуляется и окно не выходит за глаз;
   3) поворот кнопками ↺/↻ переживает перетаскивание (не сбрасывается в 0);
   4) resetLayout гасит инерцию. */
const { JSDOM, VirtualConsole } = require("jsdom");
const fs = require("fs");
const path = require("path");
const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");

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
    win.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
    win.HTMLCanvasElement.prototype.getContext = () => ({
      drawImage() {}, clearRect() {}, setTransform() {}, scale() {}, beginPath() {}, moveTo() {},
      lineTo() {}, stroke() {}, arc() {}, fill() {}, save() {}, restore() {}, translate() {},
      createLinearGradient() { return { addColorStop() {} }; }, setLineDash() {}
    });
    win.__hit = null;
    win.document.elementFromPoint = () => win.__hit;
    const rect = { left: 0, top: 0, width: 960, height: 540, right: 960, bottom: 540, x: 0, y: 0 };
    const orig = win.Element.prototype.getBoundingClientRect;
    win.Element.prototype.getBoundingClientRect = function () {
      if (this.id === "eyeL") return rect;
      if (this.id === "eyeR") return { left: 960, top: 0, width: 960, height: 540, right: 1920, bottom: 540, x: 960, y: 0 };
      return orig.call(this);
    };
  }
});

const win = dom.window, doc = win.document;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function ev(type, props) {
  const e = new win.Event(type, { bubbles: true, cancelable: true });
  Object.keys(props || {}).forEach((k) => {
    try { Object.defineProperty(e, k, { value: props[k], configurable: true }); } catch (err) {}
  });
  return e;
}

(async () => {
  const HSO = win.HSO, out = [];
  const ok = (n, c, e) => out.push((c ? "PASS " : "FAIL ") + n + (e ? " :: " + e : ""));
  await sleep(300);
  doc.querySelector("#btnLaunch").click();
  await sleep(900);

  // Окна теперь стоят в комнате веером, поэтому для проверки броска нужен
  // ОДИН свободный окно по центру: закрываем стартовую «Библиотеку».
  HSO.wm.order.slice().forEach((id) => { if (id !== "calc") HSO.wm.close(id, true); });
  await sleep(500);
  const w = HSO.wm.open("calc");
  await sleep(400);
  const D = HSO.dragWin;
  ok("drag api present", !!(D && D.updateInertia && D.startInertia && D.stopInertia));

  /* ---- 1. бросок ---- */
  const grab = w.leftNode.querySelector('[data-drag="win"]') || w.leftNode.querySelector(".win-grab-top");
  ok("grab bar found", !!grab);
  grab.dispatchEvent(ev("pointerdown", { clientX: 480, clientY: 200, pointerType: "touch", button: 0 }));
  await sleep(30);
  ok("drag started", D.active === true && D.win === w);
  // резкое движение влево
  for (let i = 1; i <= 6; i++) {
    await sleep(20);
    win.dispatchEvent(ev("pointermove", { clientX: 480 - i * 26, clientY: 200, pointerType: "touch" }));
  }
  const xAtRelease = w.tx;
  win.dispatchEvent(ev("pointerup", { clientX: 480 - 156, clientY: 200, pointerType: "touch" }));
  await sleep(30);
  ok("drag released", D.active === false);
  ok("inertia armed", D.inertWin === w, "v=" + Math.round(D.inertV.x));
  await sleep(420);
  ok("window keeps moving after release", w.tx < xAtRelease - 40, xAtRelease.toFixed(0) + " -> " + w.tx.toFixed(0));
  await sleep(2600);
  ok("inertia stops by itself", D.inertWin === null);
  const xStop = w.tx;
  await sleep(300);
  ok("window stays still after stop", Math.abs(w.tx - xStop) < 1.5, (w.tx - xStop).toFixed(2));

  /* ---- 2. бросок в стену ---- */
  grab.dispatchEvent(ev("pointerdown", { clientX: 480, clientY: 200, pointerType: "touch", button: 0 }));
  await sleep(30);
  for (let i = 1; i <= 6; i++) {
    await sleep(20);
    win.dispatchEvent(ev("pointermove", { clientX: 480 + i * 120, clientY: 200, pointerType: "touch" }));
  }
  win.dispatchEvent(ev("pointerup", { clientX: 1200, clientY: 200, pointerType: "touch" }));
  await sleep(1500);
  const limX = 960 * 0.58;
  ok("window clamped inside eye", w.tx <= limX + 0.6 && w.tx >= -limX - 0.6, "tx=" + w.tx.toFixed(0) + " lim=" + limX.toFixed(0));
  ok("x velocity killed at wall", Math.abs(D.inertV.x) < 1, "vx=" + D.inertV.x.toFixed(2));

  /* ---- 3. поворот переживает перетаскивание ---- */
  D.stopInertia();
  HSO.dragWin.rotateWin(w, 16);
  await sleep(60);
  ok("rotation set", Math.abs(w.userRy - 16) < 0.01, "userRy=" + w.userRy);
  grab.dispatchEvent(ev("pointerdown", { clientX: 480, clientY: 200, pointerType: "touch", button: 0 }));
  await sleep(30);
  win.dispatchEvent(ev("pointermove", { clientX: 520, clientY: 210, pointerType: "touch" }));
  win.dispatchEvent(ev("pointerup", { clientX: 520, clientY: 210, pointerType: "touch" }));
  await sleep(60);
  // Окно закреплено в комнате, поэтому итоговый наклон = собственный поворот
  // (userRy) + наклон из-за смещения по азимуту (мал, ≤ 6°).
  ok("tilt keeps user rotation", Math.abs(w.try_ - w.userRy) <= 6,
     "try_=" + w.try_.toFixed(2) + " userRy=" + w.userRy + " (допуск 6°)");
  ok("tilt not reset to zero", w.try_ !== 0, "try_=" + w.try_.toFixed(2));

  /* ---- 4. reset гасит инерцию ---- */
  D.startInertia(w, 900, 0);
  ok("inertia test armed", D.inertWin === w);
  D.resetLayout();
  await sleep(40);
  ok("reset kills inertia", D.inertWin === null && w.free === false && w.userRy === 0);

  console.log(out.join("\n"));
  console.log("ERRORS:", errors.length);
  errors.slice(0, 8).forEach((e) => console.log("  " + e));
  console.log("SUMMARY fails=" + out.filter((l) => l.startsWith("FAIL")).length + " total=" + out.length);
  process.exit(0);
})();
