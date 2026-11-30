const { JSDOM } = require("jsdom");
const fs = require("fs");

const html = fs.readFileSync("/home/user/game-ps1/index.html", "utf8");

const errors = [];
const vc = new (require("jsdom").VirtualConsole)();
vc.on("jsdomError", (e) => { errors.push("jsdomError: " + (e && e.message)); });
vc.on("error", (...a) => errors.push("console.error: " + a.join(" ")));
vc.on("warn", (...a) => { /* ignore noisy warnings */ });

const dom = new JSDOM(html, {
  runScripts: "dangerously",
  pretendToBeVisual: true,
  url: "https://localhost/index.html",
  virtualConsole: vc,
  beforeParse(win) {
    win.requestAnimationFrame = (cb) => setTimeout(() => cb(performance.now()), 16);
    win.cancelAnimationFrame = (id) => clearTimeout(id);
    const doc = win.document;
    win.navigator.mediaDevices = {
      getUserMedia: async () => { throw new Error("no cam in test"); }
    };
    win.HTMLCanvasElement.prototype.getContext = function () {
      return {
        drawImage() {}, clearRect() {}, setTransform() {}, scale() {}, beginPath() {},
        moveTo() {}, lineTo() {}, stroke() {}, arc() {}, fill() {}, createLinearGradient() {
          return { addColorStop() {} };
        },
        setLineDash() {}
      };
    };
    win.Element.prototype.requestFullscreen = function () { return Promise.resolve(); };
    win.DeviceOrientationEvent = function () {};
    win.BatteryManager = function () {};
    Object.defineProperty(win.navigator, "getBattery", { value: undefined, configurable: true });
    Object.defineProperty(win.screen, "orientation", { value: { angle: 90, type: "landscape-primary" }, configurable: true });
    win.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
    win.onerror = (msg) => { errors.push("window.onerror: " + msg); };
    win.addEventListener("error", (e) => {
      errors.push("error event: " + (e.message || e.error));
    });
    win.addEventListener("unhandledrejection", (e) => {
      errors.push("unhandledrejection: " + (e.reason && e.reason.message));
    });
  }
});

const win = dom.window;
const doc = win.document;

function q(sel, root) { return (root || doc).querySelector(sel); }
function qa(sel, root) { return Array.from((root || doc).querySelectorAll(sel)); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  await sleep(400);

  const HSO = win.HSO;
  const out = [];
  const ok = (name, cond, extra) => out.push((cond ? "PASS " : "FAIL ") + name + (extra ? " :: " + extra : ""));

  ok("HSO exists", !!HSO);
  ok("WM exists", !!(HSO && HSO.wm));
  ok("right eye cloned", qa("#eyeR .dock-inner").length === 1);
  ok("right eye has world", qa("#eyeR [data-world]").length === 1);
  ok("right eye has vkb", qa("#eyeR [data-vkb]").length === 1);
  ok("two passthrough canvases", qa("[data-ptc]").length === 2);
  ok("two laser canvases", qa("[data-laser]").length === 2);
  ok("mode btn has act", q("#eyeL [data-mode]") && q("#eyeL [data-mode]").getAttribute("data-act") === "mode:toggle");

  // launch
  win.HSO.boot = win.HSO.boot || null;
  const btn = q("#btnLaunch");
  ok("launch btn", !!btn);
  btn.click();
  await sleep(700);
  ok("stereo on", q("#stereoRoot").classList.contains("on"));
  ok("start hidden", q("#startScreen").classList.contains("gone"));

  await sleep(600);
  const wins = qa("#eyeL .win");
  ok("windows opened", wins.length >= 1, "count=" + wins.length);
  ok("windows cloned in right eye", qa("#eyeR .win").length === wins.length,
     "L=" + wins.length + " R=" + qa("#eyeR .win").length);

  // open each app
  for (const app of ["calc", "notes", "gallery", "browser", "library"]) {
    HSO.wm.open(app);
    await sleep(260);
  }
  await sleep(300);
  const lw = qa("#eyeL .win");
  const rw = qa("#eyeR .win");
  ok("max 3 windows", lw.length <= 3, "count=" + lw.length);
  ok("window parity", lw.length === rw.length, lw.length + " vs " + rw.length);

  // check calc works
  HSO.wm.open("calc");
  await sleep(300);
  const calcWin = HSO.wm.get("calc");
  ok("calc win exists", !!calcWin);
  if (calcWin) {
    const press = (k) => HSO.calc.press(calcWin, k);
    ["7", "*", "8", "="].forEach(press);
    await sleep(60);
    const outTxt = calcWin.q(".calc-out") && calcWin.q(".calc-out").l ? calcWin.q(".calc-out").l.textContent : "";
    ok("calc 7*8=56", outTxt === "56", "got=" + outTxt);
  }

  // notes
  HSO.wm.open("notes");
  await sleep(300);
  const notesWin = HSO.wm.get("notes");
  ok("notes exists", !!notesWin);
  if (notesWin) {
    const before = notesWin.state.items.length;
    const inp = notesWin.q("[data-n-input]").l;
    inp.value = "Тестовая задача";
    HSO.notes.add(notesWin);
    await sleep(60);
    ok("note added", notesWin.state.items.length === before + 1);
    ok("dbl notes mirrored", notesWin.q("[data-n-list]").r.innerHTML.length > 0);
  }

  // browser quick shortcut
  const browserWin = HSO.wm.get("browser");
  if (browserWin) {
    HSO.browser.navigate(browserWin, "https://example.com");
    await sleep(50);
    ok("browser normalized", browserWin.state.url === "https://example.com", browserWin.state.url);
    ok("browser iframe in both", browserWin.q("[data-b-frame]").l && browserWin.q("[data-b-frame]").r);
  }

  // mode toggle via actions
  const modeBtn = q("#eyeL [data-mode]");
  HSO.actions.run(modeBtn);
  await sleep(80);
  ok("mode toggled to vr", HSO.state.mode === "vr", HSO.state.mode);
  const venv = q("#eyeL [data-venv]");
  ok("venv visible class", venv.classList.contains("on"));
  ok("mode btn vr class both", q("#eyeL [data-mode]").classList.contains("vr") && q("#eyeR [data-mode]").classList.contains("vr"));
  HSO.actions.run(q("#eyeR [data-mode]"));
  await sleep(60);

  // windows close/min
  HSO.wm.close("calc");
  await sleep(500);
  ok("calc closed", !HSO.wm.get("calc"));

  // dock clock
  ok("clock has text", q("#eyeL [data-clock]").textContent.match(/\d\d:\d\d/) != null, q("#eyeL [data-clock]").textContent);
  ok("clock mirrored", q("#eyeR [data-clock]").textContent === q("#eyeL [data-clock]").textContent);

  // vkb
  HSO.vkb.attachTo(q("#eyeL input.ninput"));
  await sleep(60);
  ok("vkb open", q("#eyeL [data-vkb]").classList.contains("on"));
  ok("vkb mirrored", q("#eyeR [data-vkb]").classList.contains("on"));
  HSO.vkb.close();

  // help sheet
  HSO.ui.openHelp();
  await sleep(40);
  ok("help open", q("#helpSheet").classList.contains("on"));
  HSO.ui.closeModal();

  // калибровочные метки + паритет в обоих глазах
  ok("calib marks both eyes", qa("[data-calib]").length === 2);
  const calibOn = HSO.ui.toggleCalib();
  ok("calib toggle", calibOn === false && win.document.documentElement.classList.contains("calib-off"));
  HSO.ui.toggleCalib(true);

  // layout
  HSO.layout.recalc();
  ok("eyeW > 0", HSO.layout.eyeW > 0, String(HSO.layout.eyeW));

  // right eye interaction must not fire twice
  console.log(out.join("\n"));
  console.log("ERRORS:", errors.length);
  errors.slice(0, 40).forEach((e) => console.log("  " + e));
  const fails = out.filter((l) => l.startsWith("FAIL"));
  console.log("SUMMARY fails=" + fails.length + " total=" + out.length);
  process.exit(0);
})();
