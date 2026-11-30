/* Сквозной сценарий руки: наведение лучом → клик pinch → drag за Grab Bar */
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
    win.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
    win.HTMLCanvasElement.prototype.getContext = () => ({
      drawImage(){}, clearRect(){}, setTransform(){}, scale(){}, beginPath(){}, moveTo(){}, lineTo(){},
      stroke(){}, arc(){}, fill(){}, save(){}, restore(){}, translate(){},
      createLinearGradient(){ return { addColorStop(){} }; }, setLineDash(){}
    });
    // «Экран» для elementFromPoint: отдаём заранее заданный элемент
    win.__hitEl = null;
    win.document.elementFromPoint = () => win.__hitEl;
    // Геометрия «глаза» — как на телефоне в ландшафте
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

(async () => {
  const HSO = win.HSO;
  const out = [];
  const ok = (n, c, e) => out.push((c ? "PASS " : "FAIL ") + n + (e ? " :: " + e : ""));

  await sleep(300);
  doc.querySelector("#btnLaunch").click();
  await sleep(900);

  // Камера «подключена» для проекции
  HSO.camera.running = true;
  HSO.camera.mirror = false;
  HSO.camera.video = { videoWidth: 1280, videoHeight: 720, readyState: 4 };

  // ---- 1) Наведение и клик по иконке дока ----
  const dockBtn = doc.querySelector('#eyeL .dock-app[data-app="calc"]');
  win.__hitEl = dockBtn;

  // «Пистолет»: указательный внизу-центре, большой отведён, прочие согнуты
  const gun = () => {
    const a = [];
    const add = (x, y) => a.push({ x, y, z: 0 });
    add(0.56, 0.80); add(0.52, 0.78); add(0.47, 0.76); add(0.42, 0.74); add(0.38, 0.72); // 0-4
    add(0.575, 0.74); add(0.585, 0.70); add(0.59, 0.66); add(0.595, 0.62);             // 5-8 указательный
    add(0.545, 0.71); add(0.55, 0.73); add(0.54, 0.75); add(0.53, 0.77);               // 9-12 согнут
    add(0.52, 0.71); add(0.52, 0.73); add(0.51, 0.75); add(0.50, 0.77);                // 13-16
    add(0.50, 0.71); add(0.49, 0.73); add(0.485, 0.75); add(0.48, 0.77);               // 17-20
    return a;
  };
  // «Pinch»: большой подтянут к указательному (landmark 4 → 6/8)
  const pinch = () => {
    const a = gun();
    a[4] = { x: 0.593, y: 0.628, z: 0 };
    return a;
  };

  const results = (lms) => HSO.handsLib.onResults({ multiHandLandmarks: [lms], multiHandedness: [{ label: "Right" }] });

  results(gun());
  await sleep(120);
  ok("gesture gun detected", HSO.state.gesture === "gun", HSO.state.gesture);
  ok("pointer visible", doc.querySelector('#eyeL [data-ptr]').classList.contains("on"));
  const beforeHover = HSO.pointer.hoverEl;
  ok("hover on dock button", beforeHover === dockBtn, beforeHover ? beforeHover.className : "null");
  ok("hover mirrored to right eye",
     doc.querySelector('#eyeR .dock-app[data-app="calc"]').classList.contains("hot"));

  // Клик — сведение пальцев
  const openBefore = HSO.wm.isOpen("calc");
  results(pinch());
  await sleep(150);
  console.log("DBG hover:", HSO.pointer.hoverEl && HSO.pointer.hoverEl.outerHTML.slice(0, 160));
  console.log("DBG gesture:", HSO.state.gesture, "calc open:", HSO.wm.isOpen("calc"), "order:", HSO.wm.order.join(","));
  ok("pinch performed action (calc opened)", HSO.wm.isOpen("calc") !== openBefore,
     "before=" + openBefore + " after=" + HSO.wm.isOpen("calc"));

  // ---- 2) Перетаскивание окна рукой за Grab Bar ----
  const cw = HSO.wm.get("calc");
  await sleep(400);
  const grabBar = cw.leftNode.querySelector(".win-grab-bottom");
  win.__hitEl = grabBar;
  // чуть другая точка указательного, чтобы hover «обновился»
  results(gun());
  await sleep(120);
  ok("hover on grab bar", HSO.pointer.hoverEl === grabBar, HSO.pointer.hoverEl ? HSO.pointer.hoverEl.className : "null");
  const startTx = cw.tx;

  // Удерживаем pinch 300+ мс → старт drag
  for (let i = 0; i < 6; i++) { results(pinch()); await sleep(70); }
  ok("hand drag started", HSO.dragWin.active && HSO.dragWin.mode === "hand",
     "active=" + HSO.dragWin.active + " mode=" + HSO.dragWin.mode);

  // Ведём рукой: сдвигаем кисть в кадре вправо
  const shifted = pinch().map((p) => ({ x: p.x + 0.10, y: p.y, z: p.z }));
  for (let i = 0; i < 5; i++) { results(shifted); await sleep(60); }
  ok("window followed hand", Math.abs(cw.tx - startTx) > 6, startTx.toFixed(1) + " -> " + cw.tx.toFixed(1));

  // Разжимаем — окно фиксируется
  for (let i = 0; i < 4; i++) { results(gun()); await sleep(70); }
  ok("hand drag ended", !HSO.dragWin.active);
  ok("window pinned in space", cw.free === true);

  // ---- 3) Луч рисуется и синхронен у обоих глаз ----
  ok("laser canvases both", doc.querySelectorAll("[data-laser]").length === 2);
  ok("pointer mirrored position",
     doc.querySelector('#eyeL [data-ptr]').style.transform === doc.querySelector('#eyeR [data-ptr]').style.transform,
     doc.querySelector('#eyeL [data-ptr]').style.transform);

  // ---- 4) Рука ушла из кадра ----
  results(gun());
  HSO.handsLib.onResults({ multiHandLandmarks: [], multiHandedness: [] });
  await sleep(100);
  ok("pointer hidden when hand lost", !doc.querySelector('#eyeL [data-ptr]').classList.contains("on"));

  console.log(out.join("\n"));
  console.log("ERRORS:", errors.length);
  errors.slice(0, 12).forEach((e) => console.log("  " + e));
  console.log("SUMMARY fails=" + out.filter((l) => l.startsWith("FAIL")).length + " total=" + out.length);
  process.exit(0);
})();
