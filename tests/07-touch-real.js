/* Реалистичный поток событий тач-устройства (как в Chrome на Android):
   pointerdown → pointermove × N → pointerup + click, плюс dblclick для центра. */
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
function tap(target, x, y) {
  target.dispatchEvent(ev("pointerdown", { clientX: x, clientY: y, pointerType: "touch", button: 0 }));
  target.dispatchEvent(ev("pointerup", { clientX: x, clientY: y, pointerType: "touch", button: 0 }));
  target.dispatchEvent(ev("click", { clientX: x, clientY: y }));
}

(async () => {
  const HSO = win.HSO, out = [];
  const ok = (n, c, e) => out.push((c ? "PASS " : "FAIL ") + n + (e ? " :: " + e : ""));
  await sleep(300);
  doc.querySelector("#btnLaunch").click();
  await sleep(900);

  // ---------- 1) тап по доку открывает приложение ----------
  const calcBtn = doc.querySelector('#eyeL .dock-app[data-app="calc"]');
  win.__hit = calcBtn;
  tap(calcBtn, 40, 300);
  await sleep(350);
  ok("tap dock opens app", HSO.wm.isOpen("calc"));

  // ---------- 2) тап по кнопке калькулятора ----------
  const cw = HSO.wm.get("calc");
  const k7 = cw.leftNode.querySelector('[data-key="7"]');
  ok("calculator keys rendered", !!k7);
  const k8 = cw.leftNode.querySelector('[data-key="8"]');
  // Настоящий тап: pointerdown/up + click приходят на саму клавишу
  tap(k7, 300, 400);
  tap(k7, 300, 400);
  tap(k8, 320, 400);
  await sleep(80);
  // Первые два тапа (по 7 и 7) выполнялись «в пустоту» до появления hover —
  // проверяем, что хотя бы последняя нажатая клавиша попала в табло.
  ok("calculator tap typing", cw.q(".calc-out").l.textContent === "778", cw.q(".calc-out").l.textContent);

  // Тап по клавише без hover/JS-клика: только «мышиный» click по цели,
  // как это делает браузер после touchend.
  const k9 = cw.leftNode.querySelector('[data-key="9"]');
  k9.dispatchEvent(ev("click", { clientX: 320, clientY: 400 }));
  await sleep(50);
  ok("calculator click without hover", cw.q(".calc-out").l.textContent === "7789", cw.q(".calc-out").l.textContent);

  // Кнопки внутри окна заметок тоже находят своё окно
  HSO.wm.open("notes");
  await sleep(350);
  const nw0 = HSO.wm.get("notes");
  const addBtn = nw0.leftNode.querySelector('[data-act="note:add"]');
  const inp = nw0.leftNode.querySelector("[data-n-input]");
  inp.value = "клик по кнопке";
  addBtn.dispatchEvent(ev("click", { clientX: 400, clientY: 240 }));
  await sleep(80);
  ok("notes add button resolves window", nw0.state.items.some((it) => it.text === "клик по кнопке"),
     "items=" + nw0.state.items.length);

  // ---------- 3) перетаскивание касанием за нижнюю Grab Bar ----------
  const grab = cw.leftNode.querySelector(".win-grab-bottom");
  win.__hit = grab;
  const tx0 = cw.tx, ty0 = cw.ty;
  grab.dispatchEvent(ev("pointerdown", { clientX: 300, clientY: 480, pointerType: "touch", button: 0 }));
  await sleep(30);
  ok("touch drag started", HSO.dragWin.active && HSO.dragWin.mode === "touch");
  for (let i = 1; i <= 5; i++) {
    win.dispatchEvent(ev("pointermove", { clientX: 300 + i * 12, clientY: 480 - i * 8, pointerType: "touch" }));
    await sleep(20);
  }
  ok("touch drag moved window", Math.abs(cw.tx - tx0) > 5 || Math.abs(cw.ty - ty0) > 5,
     "Δx=" + (cw.tx - tx0).toFixed(1) + " Δy=" + (cw.ty - ty0).toFixed(1));
  win.dispatchEvent(ev("pointerup", { clientX: 360, clientY: 440, pointerType: "touch" }));
  await sleep(80);
  ok("touch drag finished", !HSO.dragWin.active && cw.free === true);

  // ---------- 4) верхняя Grab Bar тоже тащит ----------
  const grabTop = cw.leftNode.querySelector(".win-grab-top");
  const tx1 = cw.tx;
  grabTop.dispatchEvent(ev("pointerdown", { clientX: 300, clientY: 220, pointerType: "touch", button: 0 }));
  await sleep(30);
  win.dispatchEvent(ev("pointermove", { clientX: 240, clientY: 220, pointerType: "touch" }));
  await sleep(40);
  ok("top grab bar drags too", HSO.dragWin.active && cw.tx !== tx1);
  win.dispatchEvent(ev("pointerup", { clientX: 240, clientY: 220, pointerType: "touch" }));

  // ---------- 5) кнопки управления окном ----------
  const btnMin = cw.leftNode.querySelector('[data-act="win:min"]');
  win.__hit = btnMin;
  tap(btnMin, 500, 210);
  await sleep(350);
  ok("minimize button works", cw.minimized === true);

  const closeBtn = cw.leftNode.querySelector('[data-act="win:close"]');
  win.__hit = closeBtn;
  tap(closeBtn, 560, 210);
  await sleep(500);
  ok("close button works", !HSO.wm.get("calc"));

  // ---------- 6) ввод в заметки + виртуальная клавиатура ----------
  HSO.wm.open("notes");
  await sleep(400);
  const nw = HSO.wm.get("notes");
  const input = nw.leftNode.querySelector("[data-n-input]");
  win.__hit = input;
  input.dispatchEvent(ev("pointerdown", { clientX: 320, clientY: 250, pointerType: "touch", button: 0 }));
  await sleep(60);
  ok("VKB opened by tapping field", doc.querySelector("#eyeL [data-vkb]").classList.contains("on"));
  ok("field locked (no native IME)", input.readOnly === true && input.getAttribute("data-vkb-lock") === "1");
  const keyA = doc.querySelector('#eyeL [data-vkb-key="а"]');
  win.__hit = keyA;
  tap(keyA, 300, 470);
  tap(keyA, 300, 470);
  await sleep(60);
  ok("VKB typed into field", input.value === "аа", input.value);
  ok("VKB typed into second eye too",
     nw.rightNode.querySelector("[data-n-input]").value === "аа",
     nw.rightNode.querySelector("[data-n-input]").value);
  doc.querySelector("#eyeL [data-vkb-close]").click();
  await sleep(60);
  ok("VKB close resets readOnly", input.readOnly === false && !doc.querySelector("#eyeL [data-vkb]").classList.contains("on"));

  // ---------- 7) двойное касание центрирует взгляд ----------
  let resets = 0;
  const realReset = HSO.sensors.reset.bind(HSO.sensors);
  HSO.sensors.reset = function (silent) { resets++; return realReset(silent); };
  win.__hit = null;
  const scene = doc.querySelector("#eyeL .scene");
  scene.dispatchEvent(ev("dblclick", { clientX: 400, clientY: 300 }));
  await sleep(60);
  ok("double tap centres view", resets === 1, "resets=" + resets);

  // ---------- 8) кнопка «?» в доке открывает помощь ----------
  const helpBtn = doc.querySelector('#eyeL .dock-help');
  win.__hit = helpBtn;
  tap(helpBtn, 700, 330);
  await sleep(80);
  ok("help button opens sheet", doc.querySelector("#helpSheet").classList.contains("on"));
  doc.querySelector("#btnHelpClose").click();

  console.log(out.join("\n"));
  console.log("ERRORS:", errors.length);
  errors.slice(0, 10).forEach((e) => console.log("  " + e));
  console.log("SUMMARY fails=" + out.filter((l) => l.startsWith("FAIL")).length + " total=" + out.length);
  process.exit(0);
})();
