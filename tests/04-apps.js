/* Прыжок во времени: часы, батарея, задержки, утечки интервалов */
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
    // Battery Status API
    const listeners = {};
    win.navigator.getBattery = async () => ({
      level: 0.64, charging: false,
      addEventListener: (k, f) => { (listeners[k] = listeners[k] || []).push(f); },
      removeEventListener: () => {}
    });
    win.__battListeners = listeners;
  }
});
const win = dom.window, doc = win.document;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const q = (s) => doc.querySelector(s);
const qa = (s) => Array.from(doc.querySelectorAll(s));

(async () => {
  const HSO = win.HSO;
  const out = [];
  const ok = (n, c, e) => out.push((c ? "PASS " : "FAIL ") + n + (e ? " :: " + e : ""));

  await sleep(400);
  q("#btnLaunch").click();
  await sleep(900);

  // 1) Батарея: реальное значение и оба глаза
  await sleep(200);
  const b1 = q("#eyeL [data-batt-txt]").textContent;
  const b2 = q("#eyeR [data-batt-txt]").textContent;
  ok("battery 64% in both eyes", b1 === "64%" && b2 === "64%", b1 + " / " + b2);
  const fillW = q("#eyeL [data-batt] .fill").getAttribute("width");
  ok("battery fill scaled", parseFloat(fillW) > 10 && parseFloat(fillW) < 14, "width=" + fillW);
  const fillColor = q("#eyeL [data-batt] .fill").style.fill;
  ok("battery color ok", !!fillColor, fillColor);

  // 2) Часы идут (проверяем формат и синхронность)
  const t1 = q("#eyeL [data-clock]").textContent;
  ok("clock format", /^\d{2}:\d{2}$/.test(t1), t1);
  ok("clock mirrored", q("#eyeR [data-clock]").textContent === t1);

  // 3) Все пять приложений открываются по очереди и рисуют контент
  const apps = ["calc", "notes", "browser", "gallery", "library"];
  for (const id of apps) {
    HSO.wm.open(id);
    await sleep(320);
    const w = HSO.wm.get(id);
    ok("app renders " + id, !!(w && w.leftNode && w.leftNode.querySelector("[data-content]").children.length > 0));
    ok("app mirrored " + id, !!(w && w.rightNode && w.rightNode.querySelector("[data-content]").children.length > 0));
  }

  // 4) Калькулятор: цепочка операций и проценты
  const cw = HSO.wm.open("calc");
  await sleep(300);
  ["1","2","+","3","*","4","="].forEach((k) => HSO.calc.press(cw, k)); // 12 + 3 × 4 = 24
  await sleep(50);
  const calcOut = cw.q(".calc-out").l.textContent;
  ok("calc precedence", calcOut === "24", calcOut);
  HSO.calc.press(cw, "ac");
  ["5","0","pct"].forEach((k) => HSO.calc.press(cw, k));
  ok("calc percent", cw.q(".calc-out").l.textContent === "0.5", cw.q(".calc-out").l.textContent);
  HSO.calc.press(cw, "ac");
  ["8","/","0","="].forEach((k) => HSO.calc.press(cw, k));
  ok("calc div by zero", cw.q(".calc-out").l.textContent === "Ошибка", cw.q(".calc-out").l.textContent);
  HSO.calc.press(cw, "ac");
  ["9","*","9","="].forEach((k) => HSO.calc.press(cw, k));
  ok("calc reset after error", cw.q(".calc-out").l.textContent === "81", cw.q(".calc-out").l.textContent);

  // 5) Заметки: добавление/удаление/очистка + сохранение
  const nw = HSO.wm.open("notes");
  await sleep(300);
  const countBefore = nw.state.items.length;
  const inp = nw.q("[data-n-input]").l;
  inp.value = "Проверка сохранения";
  HSO.notes.add(nw);
  await sleep(60);
  ok("note persisted to storage", (win.localStorage.getItem("hso.notes.v1") || "").indexOf("Проверка сохранения") > -1);
  nw.state.items.forEach((it) => HSO.notes.remove(nw, it.id));
  await sleep(60);
  ok("notes cleared by remove", nw.state.items.length === 0);
  HSO.notes.add(nw); // пустой ввод → предупреждение, без падения
  ok("empty note guarded", nw.state.items.length === 0);
  HSO.notes.clear(nw);

  // 6) Браузер: нормализация адресов + iframe в обоих глазах
  const bw = HSO.wm.open("browser");
  await sleep(300);
  const cases = [
    ["example.com", "https://example.com"],
    ["https://mdn.dev", "https://mdn.dev"],
    ["квантовая физика", "https://www.bing.com/search?q="]
  ];
  cases.forEach(([inp, exp]) => {
    const norm = HSO.browser.normalize(inp);
    ok("url normalize " + inp, norm.indexOf(exp) === 0, norm);
  });
  HSO.browser.navigate(bw, "example.com");
  await sleep(100);
  ok("iframe both eyes", !!bw.q("[data-b-frame]").l && !!bw.q("[data-b-frame]").r);
  HSO.browser.video(bw, "https://cdn.pixabay.com/video/x.mp4");
  await sleep(60);
  ok("video player both eyes", !!bw.q("video").l && !!bw.q("video").r);

  // 7) Команды дока и максимум окон
  ["library","browser","calc","notes","gallery"].forEach((id) => HSO.wm.open(id));
  await sleep(500);
  ok("cap 3 windows", qa("#eyeL .win:not(.closing)").length <= 3, String(qa("#eyeL .win:not(.closing)").length));

  // 8) Переключение режима много раз (без утечек/ошибок)
  for (let i = 0; i < 6; i++) { HSO.scene.toggleMode(); await sleep(40); }
  ok("mode toggles stable", ["passthrough","vr"].indexOf(HSO.state.mode) >= 0, HSO.state.mode);

  // 9) Сворачивание/восстановление всех
  HSO.wm.order.slice().forEach((id) => HSO.wm.minimize(id));
  await sleep(400);
  HSO.wm.order.slice().forEach((id) => { HSO.wm.restore(id); });
  await sleep(400);
  ok("restore works", qa("#eyeL .win:not(.minimized)").length > 0);

  console.log(out.join("\n"));
  console.log("ERRORS:", errors.length);
  errors.slice(0, 12).forEach((e) => console.log("  " + e));
  console.log("SUMMARY fails=" + out.filter((l) => l.startsWith("FAIL")).length + " total=" + out.length);
  process.exit(0);
})();
