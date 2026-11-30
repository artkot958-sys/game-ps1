const { JSDOM, VirtualConsole } = require("jsdom");
const fs = require("fs");
const html = fs.readFileSync("/home/user/game-ps1/index.html", "utf8");
const errors = [];
const vc = new VirtualConsole();
vc.on("jsdomError", (e) => errors.push("jsdomError: " + (e && e.message)));
vc.on("error", (...a) => errors.push("console.error: " + a.join(" ")));
const dom = new JSDOM(html, { runScripts: "dangerously", pretendToBeVisual: true, url: "https://localhost/", virtualConsole: vc,
  beforeParse(win) {
    win.requestAnimationFrame = (cb) => setTimeout(() => cb(performance.now()), 16);
    win.navigator.mediaDevices = { getUserMedia: async () => { throw new Error("no cam"); } };
    win.Element.prototype.requestFullscreen = () => Promise.resolve();
    win.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
    win.HTMLCanvasElement.prototype.getContext = () => ({ drawImage(){}, clearRect(){}, setTransform(){}, scale(){}, beginPath(){}, moveTo(){}, lineTo(){}, stroke(){}, arc(){}, fill(){}, save(){}, restore(){}, translate(){}, createLinearGradient(){return{addColorStop(){}}}, setLineDash(){} });
  }});
const win = dom.window, doc = win.document;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const HSO = win.HSO, out = [];
  const ok = (n, c, e) => out.push((c ? "PASS " : "FAIL ") + n + (e ? " :: " + e : ""));
  await sleep(300);
  doc.querySelector("#btnLaunch").click();
  await sleep(900);

  const w = HSO.wm.open("calc");
  await sleep(350);
  console.log("DBG rotL counts:", w.leftNode.querySelectorAll('[data-act="win:rotL"]').length,
    w.rightNode && w.rightNode.querySelectorAll('[data-act="win:rotL"]').length,
    doc.querySelectorAll('[data-act="win:rotL"]').length);
  ok("rotate buttons in both eyes", doc.querySelectorAll('#eyeL [data-act="win:rotL"]').length >= 1 &&
     doc.querySelectorAll('#eyeR [data-act="win:rotL"]').length >= 1);
  const ry0 = w.try_;
  const rotL = w.leftNode.querySelector('[data-act="win:rotL"]');
  const rotR = w.leftNode.querySelector('[data-act="win:rotR"]');
  HSO.actions.run(rotL);
  HSO.actions.run(rotR);
  HSO.actions.run(rotR);
  await sleep(400);
  ok("rotation applied", Math.abs(w.try_ - ry0) >= 7, ry0.toFixed(1) + " -> " + w.try_.toFixed(1));
  ok("window becomes free", w.free === true);

  // Поворот переживает перестройку раскладки
  const before = w.userRy;
  HSO.wm.relayout(true);
  HSO.wm.focus("calc", true);
  await sleep(300);
  ok("rotation survives relayout", w.userRy === before && before !== 0, "userRy=" + w.userRy);

  // Сброс
  HSO.dragWin.resetLayout();
  await sleep(300);
  ok("reset clears rotation", w.userRy === 0 && w.free === false);

  console.log(out.join("\n"));
  console.log("ERRORS:", errors.length);
  errors.slice(0, 8).forEach((e) => console.log("  " + e));
  console.log("SUMMARY fails=" + out.filter((l) => l.startsWith("FAIL")).length + " total=" + out.length);
  process.exit(0);
})();
