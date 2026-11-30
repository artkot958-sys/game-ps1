const { JSDOM, VirtualConsole } = require("jsdom");
const fs = require("fs");

const html = fs.readFileSync("/home/user/game-ps1/index.html", "utf8");
const errors = [];
const vc = new VirtualConsole();
vc.on("jsdomError", (e) => errors.push("jsdomError: " + (e && e.message)));
vc.on("error", (...a) => errors.push("console.error: " + a.join(" ")));

const dom = new JSDOM(html, {
  runScripts: "dangerously",
  pretendToBeVisual: true,
  url: "https://localhost/index.html",
  virtualConsole: vc,
  beforeParse(win) {
    win.requestAnimationFrame = (cb) => setTimeout(() => cb(performance.now()), 16);
    win.cancelAnimationFrame = (id) => clearTimeout(id);
    win.navigator.mediaDevices = { getUserMedia: async () => { throw new Error("no cam"); } };
    win.HTMLCanvasElement.prototype.getContext = function () {
      return {
        drawImage() {}, clearRect() {}, setTransform() {}, scale() {}, beginPath() {},
        moveTo() {}, lineTo() {}, stroke() {}, arc() {}, fill() {},
        save() {}, restore() {}, translate() {},
        createLinearGradient() { return { addColorStop() {} }; },
        setLineDash() {}
      };
    };
    win.Element.prototype.requestFullscreen = function () { return Promise.resolve(); };
    win.DeviceOrientationEvent = function () {};
    win.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
    win.addEventListener("error", (e) => errors.push("error event: " + (e.message || e.error)));
    win.addEventListener("unhandledrejection", (e) => errors.push("unhandledrejection: " + (e.reason && e.reason.message)));
  }
});
const win = dom.window, doc = win.document;
const q = (s, r) => (r || doc).querySelector(s);
const qa = (s, r) => Array.from((r || doc).querySelectorAll(s));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function mkEv(win, type, props) {
  if (typeof win.PointerEvent === "function") return new win.PointerEvent(type, props);
  const e = new win.Event(type, { bubbles: !!props.bubbles });
  Object.keys(props).forEach((k) => {
    if (k === "bubbles") return;
    try { Object.defineProperty(e, k, { value: props[k], configurable: true }); } catch (err) {}
  });
  return e;
}

(async () => {
  await sleep(300);
  const HSO = win.HSO;
  const out = [];
  const ok = (n, c, e) => out.push((c ? "PASS " : "FAIL ") + n + (e ? " :: " + e : ""));

  q("#btnLaunch").click();
  await sleep(800);

  // 1) dock icon tap opens app; second tap minimizes (Quest-like)
  const calcBtnL = q('#eyeL .dock-app[data-app="calc"]');
  calcBtnL.click();
  await sleep(400);
  ok("dock opens calc", HSO.wm.isOpen("calc"));
  q('#eyeL .dock-app[data-app="calc"]').click();
  await sleep(400);
  const cw = HSO.wm.get("calc");
  ok("second tap minimizes", cw && cw.minimized);
  q('#eyeL .dock-app[data-app="calc"]').click();
  await sleep(400);
  ok("third tap restores", cw && !cw.minimized);

  // 2) tap on right eye should NOT trigger double action
  const before = HSO.wm.order.length;
  const notesBtnR = q('#eyeR .dock-app[data-app="notes"]');
  notesBtnR.click();
  await sleep(350);
  ok("right eye click works (single action)", HSO.wm.order.length === before + 1 && HSO.wm.isOpen("notes"),
     "len " + before + " -> " + HSO.wm.order.length);
  ok("both eyes show notes", qa('#eyeL .win[data-win-id="notes"]').length === 1 && qa('#eyeR .win[data-win-id="notes"]').length === 1);

  // 3) touch drag via pointerdown on grab bar
  console.log("WINS:", qa(".win").map((n) => (n.closest(".eye") || {}).id + "|" + n.dataset.winId + "|" + n.className).join(" ;; "));
  console.log("ORDER:", HSO.wm.order.join(","), "open:", HSO.wm.isOpen("calc"));
  const winNode = q('#eyeL .win[data-win-id="calc"]');
  const grab = winNode.querySelector(".win-grab-bottom");
  const startTx = cw.tx;
  grab.dispatchEvent(mkEv(win, "pointerdown", { bubbles: true, clientX: 300, clientY: 300, pointerType: "touch", button: 0 }));
  await sleep(30);
  ok("drag started", HSO.dragWin.active, "mode=" + HSO.dragWin.mode);
  win.dispatchEvent(mkEv(win, "pointermove", { bubbles: true, clientX: 380, clientY: 330, pointerType: "touch" }));
  await sleep(60);
  ok("drag moved window", cw.tx !== startTx, startTx + " -> " + cw.tx);
  ok("pill visible", q('#eyeL [data-pill]').classList.contains("on"));
  win.dispatchEvent(mkEv(win, "pointerup", { bubbles: true, clientX: 380, clientY: 330, pointerType: "touch" }));
  await sleep(60);
  ok("drag ended", !HSO.dragWin.active);
  ok("window marked free", cw.free === true);

  // 4) reset layout action
  HSO.actions.run(q('#eyeL [data-pill]'));
  await sleep(80);
  ok("layout reset", cw.free === false);

  // 5) mock hand → gesture gun + pointer + laser canvas paint
  HSO.handsLib.mockStart();
  await sleep(400);
  ok("mock hand visible", HSO.state.handVisible === true);
  ok("gesture detected", ["gun", "pinch", "point"].indexOf(HSO.state.gesture) >= 0, HSO.state.gesture);
  ok("pointer shown", q('#eyeL [data-ptr]').classList.contains("on"));
  ok("laser mirrored", qa('#eyeR [data-laser]').length === 1);
  HSO.handsLib.mockStop();

  // 6) gaze fallback starts and doesn't crash
  HSO.gaze.start();
  await sleep(120);
  HSO.gaze.stop();
  ok("gaze toggles", true);

  // 7) keyboard shortcuts
  win.dispatchEvent(new win.KeyboardEvent("keydown", { key: "3" }));
  await sleep(250);
  ok("key 3 opens calc", HSO.wm.isOpen("calc"));

  // 8) vkb typing into both eyes
  HSO.wm.open("notes");
  await sleep(350);
  const nw = HSO.wm.get("notes");
  const inpL = nw.q("[data-n-input]").l;
  inpL.value = "";
  HSO.vkb.attachTo(inpL);
  HSO.vkb.press("п");
  HSO.vkb.press("р");
  HSO.vkb.press("и");
  await sleep(50);
  const inpR = nw.q("[data-n-input]").r;
  ok("vkb mirrors typing", inpL.value === "при" && inpR.value === "при", inpL.value + " / " + inpR.value);
  ok("vkb backspace", (HSO.vkb.press("\u232B"), inpL.value === "пр"));
  HSO.vkb.close();

  // 9) window title / shell present in both eyes
  ok("shell mirrored", qa('#eyeR .win[data-win-id="notes"] .win-grab-bottom').length === 1);

  // 10) battery + wifi text present
  ok("battery text", /%|AC/.test(q('#eyeL [data-batt-txt]').textContent) || q('#eyeL [data-batt-txt]').textContent.length > 0,
     q('#eyeL [data-batt-txt]').textContent);

  // 11) max 3 limit still enforced after many opens
  ["browser", "gallery", "library", "notes", "calc"].forEach((a) => HSO.wm.open(a));
  await sleep(400);
  ok("3 window cap", qa("#eyeL .win:not(.closing)").length <= 3, String(qa("#eyeL .win:not(.closing)").length));

  console.log(out.join("\n"));
  console.log("ERRORS:", errors.length);
  errors.slice(0, 20).forEach((e) => console.log("  " + e));
  console.log("SUMMARY fails=" + out.filter((l) => l.startsWith("FAIL")).length + " total=" + out.length);
  process.exit(0);
})();
