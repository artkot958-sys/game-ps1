/* Проверка размеров/раскладки при разных экранах (jsdom не считает CSS-layout,
   поэтому проверяем формулы движка напрямую) */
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
  }
});
const win = dom.window, doc = win.document;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  await sleep(300);
  const HSO = win.HSO;
  const out = [];
  const ok = (n, c, e) => out.push((c ? "PASS " : "FAIL ") + n + (e ? " :: " + e : ""));

  doc.querySelector("#btnLaunch").click();
  await sleep(700);

  // Подменяем метрики глаза для трёх типовых телефонов
  const cases = [
    { name: "1080x2400 landscape (eye 1200x1080)", w: 1200, h: 1080 },
    { name: "720x1600 landscape (eye 800x720)",   w: 800,  h: 720  },
    { name: "compact (eye 640x360)",              w: 640,  h: 360  }
  ];

  for (const c of cases) {
    HSO.layout.eyeW = c.w; HSO.layout.eyeH = c.h;
    const sz3 = HSO.layout.baseSize(false);
    const sz1 = HSO.layout.baseSize(true);
    ok("size sane " + c.name, sz3.w >= 240 && sz3.h >= 180 && sz3.w <= c.w * 0.8 && sz3.h <= c.h * 0.75,
       sz3.w + "x" + sz3.h + " (expanded " + sz1.w + "x" + sz1.h + ")");
    // 3 windows must fit in the eye horizontally
    const slots = HSO.layout.slots(
      [{ id: "a", expanded: false }, { id: "b", expanded: false }, { id: "c", expanded: false }], "a");
    const leftEdge = slots.get("b").x - slots.get("b").w / 2;
    const rightEdge = slots.get("c").x + slots.get("c").w / 2;
    ok("3-window bundle fits " + c.name,
       leftEdge >= -c.w * 0.55 && rightEdge <= c.w * 0.55,
       "edges " + leftEdge.toFixed(0) + ".." + rightEdge.toFixed(0) + " of ±" + (c.w * 0.55).toFixed(0));
  }

  // 2-оконный режим
  HSO.layout.eyeW = 800; HSO.layout.eyeH = 720;
  const s2 = HSO.layout.slots([{ id: "a", expanded: false }, { id: "b", expanded: false }], "a");
  ok("2 windows anchored left", s2.get("a").x < 0 && s2.get("b").x > 0);
  ok("2 windows no overlap", Math.abs(s2.get("a").x - s2.get("b").x) >= s2.get("a").w * 0.95);

  // Перетаскивание: перевод экранного смещения в мир
  const w = HSO.wm.open("calc");
  await sleep(300);
  w.tz = 0;
  const d0 = HSO.dragWin.toWorld(100, 0);
  ok("drag scale z=0", Math.abs(d0.x - 100) < 1, String(d0.x));
  HSO.dragWin.win = w;
  w.tz = -600;
  const d1 = HSO.dragWin.toWorld(100, 0);
  ok("drag scale z=-600 (faster)", d1.x > d0.x * 1.4, d0.x.toFixed(1) + " -> " + d1.x.toFixed(1));

  console.log(out.join("\n"));
  console.log("ERRORS:", errors.length);
  errors.slice(0, 10).forEach((e) => console.log("  " + e));
  console.log("SUMMARY fails=" + out.filter((l) => l.startsWith("FAIL")).length + " total=" + out.length);
  process.exit(0);
})();
