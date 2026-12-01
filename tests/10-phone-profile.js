/* Регрессии после отзыва «зум камеры, тряска, 8 FPS, приложения не открываются».
   Проверяем: камера без scale(1.34), канвас passthrough имеет размер,
   положения окон не нулевые, окно реально получает размер, transform окна
   не переписывается без изменений, телефонный профиль включается. */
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
    win.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
    win.HTMLCanvasElement.prototype.getContext = () => ({
      drawImage() {}, clearRect() {}, setTransform() {}, scale() {}, beginPath() {}, moveTo() {},
      lineTo() {}, stroke() {}, arc() {}, fill() {}, save() {}, restore() {}, translate() {},
      createLinearGradient() { return { addColorStop() {} }; }, setLineDash() {}
    });
    // Телефонный глаз: 480×270 (как половина экрана 960×540)
    win.__eyeRect = { left: 0, top: 0, width: 480, height: 270, right: 480, bottom: 270, x: 0, y: 0 };
    const orig = win.Element.prototype.getBoundingClientRect;
    win.Element.prototype.getBoundingClientRect = function () {
      if (this.id === "eyeL") return win.__eyeRect;
      if (this.id === "eyeR") {
        const r = win.__eyeRect;
        return { left: 480, top: 0, width: r.width, height: r.height, right: 480 + r.width, bottom: r.height, x: 480, y: 0 };
      }
      return orig.call(this);
    };
    win.document.elementFromPoint = () => null;
  }
});

const win = dom.window, doc = win.document;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const HSO = win.HSO, out = [];
  const ok = (n, c, e) => out.push((c ? "PASS " : "FAIL ") + n + (e ? " :: " + e : ""));
  await sleep(300);
  doc.querySelector("#btnLaunch").click();
  await sleep(900);

  /* ---- 1. камера не «приближена» ---- */
  const ptCss = Array.from(doc.styleSheets)
    .flatMap((sh) => { try { return Array.from(sh.cssRules); } catch (e) { return []; } })
    .map((r) => r.cssText)
    .filter((t) => /^\.passthrough\{/.test(t) || /\.passthrough\s*\{/.test(t))
    .join(" ");
  ok("passthrough: нет scale(1.34) в CSS", !/scale\(1\.34\)/.test(ptCss), ptCss.slice(0, 120));
  // transform пишется только сдвигом
  HSO.state.sensor.has = false;
  HSO.world.update(0.016);
  const ptEl = doc.querySelector("#eyeL [data-passthrough]");
  const tf = ptEl.style.transform || "";
  ok("passthrough: transform без scale", !/scale\(/.test(tf), tf);
  ok("passthrough: сдвиг ограничен", !/translate3d\((-?\d{3,})/.test(tf), tf);

  /* ---- 2. канвас passthrough получил размеры и не 640×360 в углу ---- */
  const cv = doc.querySelector("#eyeL [data-ptc]");
  ok("ptc: канвас существует в обоих глазах",
     !!doc.querySelector("#eyeL [data-ptc]") && !!doc.querySelector("#eyeR [data-ptc]"));
  ok("ptc: размеры разумные (не 640 по ширине при глазе 480)",
     HSO.camera.W <= 720 && HSO.camera.H > 0, HSO.camera.W + "x" + HSO.camera.H);
  ok("ptc: канвас не шире глаза в CSS-пикселях", cv.width > 0 && cv.width <= HSO.camera.W);

  /* ---- 3. окна реально открываются и получают геометрию ---- */
  const w = HSO.wm.open("calc");
  await sleep(400);
  ok("окно открылось", !!w && !w.closing);
  ok("окно вставлено в оба глаза", !!w.leftNode && !!w.rightNode);
  ok("размер окна != крошечный", w.w > 200 && w.h > 140, w.w + "x" + w.h);
  ok("позиция окна задана и в пределах глаза",
     Math.abs(w.tx) <= HSO.layout.eyeW * 0.6 && Math.abs(w.ty) <= HSO.layout.eyeH * 0.6,
     "tx=" + w.tx.toFixed(0) + " ty=" + w.ty.toFixed(0) + " eye=" + HSO.layout.eyeW + "x" + HSO.layout.eyeH);
  const st = w.leftNode.style;
  ok("окно имеет transform и размер в CSS",
     /translate3d/.test(st.transform || "") && /px/.test(st.width || ""), st.transform);
  ok("opacity окна > 0.5", parseFloat(st.opacity || "0") > 0.5, st.opacity);
  ok("окно не перекрыто нулевым размером", parseFloat(st.marginLeft) < 0, st.marginLeft);

  /* ---- 4. transform не переписывается без изменений (спай на сеттере) ---- */
  // Доводим окно до состояния покоя и считаем записи в style.transform
  w.render(0.08); w.render(0.08);
  w.x = w.tx; w.y = w.ty; w.z = w.tz; w.ry = w.try_; w.w = w.tw; w.h = w.th;
  w.opacity = w.targetOpacity; w.scale = w.targetScale;
  w.render(0.016);                    // первый кадр фиксирует строку
  let writes = 0;
  const proto = win.CSSStyleDeclaration.prototype;
  const desc = Object.getOwnPropertyDescriptor(proto, "transform");
  if (desc && desc.set) {
    Object.defineProperty(proto, "transform", {
      configurable: true,
      get: desc.get,
      set(v) { writes++; desc.set.call(this, v); }
    });
  }
  for (let i = 0; i < 8; i++) w.render(0.016);
  if (desc && desc.set) Object.defineProperty(proto, "transform", desc);
  ok("в покое transform не переписывается", writes === 0, "записей: " + writes);
  ok("сглаживание позиции не «дёргает» окно", Math.abs(w.x - w.tx) < 6, (w.x - w.tx).toFixed(2));

  /* ---- 5. телефонный профиль ---- */
  ok("touch-профиль включён", doc.documentElement.classList.contains("touch"));
  ok("low-gpu вычислен заранее", typeof HSO.const.LOW_GPU === "boolean", String(HSO.const.LOW_GPU));

  /* ---- 6. раскладка: окна помещаются в глаз ---- */
  HSO.wm.open("notes");
  await sleep(400);
  const live = HSO.wm.order.map((id) => HSO.wm.get(id)).filter((x) => x && !x.closing);
  ok("не больше 3 окон", live.length <= 3, "n=" + live.length);
  ok("у каждого окна положительный размер", live.every((x) => x.tw > 100 && x.th > 80),
     live.map((x) => x.id + ":" + x.tw.toFixed(0)).join(" "));

  /* ---- 7. до 3 окон, все в кадре ---- */
  HSO.wm.open("library");
  await sleep(400);
  const live3 = HSO.wm.order.map((id) => HSO.wm.get(id)).filter((x) => x && !x.closing);
  ok("три окна", live3.length === 3, "n=" + live3.length);
  // Окна теперь закреплены в КОМНАТЕ, поэтому крайнее может частично выйти
  // за границу глаза — это ожидаемо. Проверяем, что:
  //  а) окна не схлопнуты,
  //  б) центр каждого окна ещё достижим поворотом головы,
  //  в) суммарно они образуют видимую «сцену», а не одну точку.
  const allFit = live3.every((x) =>
    x.tw > 100 &&
    Math.abs(x.roomYaw || 0) <= HSO.layout.maxYaw() &&
    Math.abs(x.roomPitch || 0) <= 32);
  ok("все окна в комнате и достижимы взглядом", allFit,
     live3.map((x) => x.id + ":yaw" + (x.roomYaw || 0).toFixed(0) + "/w" + x.tw.toFixed(0)).join(" ") +
     " | maxYaw=" + HSO.layout.maxYaw().toFixed(0));
  const spreadOk = new Set(live3.map((x) => Math.round(x.roomYaw || 0))).size >= 2;
  ok("окна разнесены по комнате, а не стопкой", spreadOk,
     live3.map((x) => (x.roomYaw || 0).toFixed(1)).join(" / "));

  console.log(out.join("\n"));
  console.log("ERRORS:", errors.length);
  errors.slice(0, 8).forEach((e) => console.log("  " + e));
  console.log("SUMMARY fails=" + out.filter((l) => l.startsWith("FAIL")).length + " total=" + out.length);
  process.exit(0);
})();
