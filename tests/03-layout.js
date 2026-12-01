/* Проверка размеров/раскладки при разных экранах (jsdom не считает CSS-layout,
   поэтому проверяем формулы движка напрямую).

   ВАЖНО: с версии 2.0 окна живут в МИРОВЫХ координатах комнаты.
   Layout.slots() возвращает не пиксели экрана, а углы yaw/pitch и дистанцию d.
   Поэтому здесь проверяется:
     1) размеры окон вменяемые на всех телефонах;
     2) окна в раскладке разнесены по углам и не наезжают друг на друга;
     3) проекция мира в экран: поворот головы уводит окно за край,
        а возврат головы ставит его ровно на прежнее место. */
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
       sz3.w + "x" + sz3.h + " (expanded " + sz1.w + "x" + sz1.h + ")" + " fovX=" + HSO.layout.fovX().toFixed(1) + "°");
  }

  // Раскладка из 3 окон: углы разнесены, суммарная ширина влезает в глаз
  HSO.layout.eyeW = 800; HSO.layout.eyeH = 720;
  const s3 = HSO.layout.slots(
    [{ id: "a", expanded: false }, { id: "b", expanded: false }, { id: "c", expanded: false }], "a");
  const A = s3.get("a"), B = s3.get("b"), Cc = s3.get("c");
  ok("3 windows spread across room angles",
     B.yaw < A.yaw && Cc.yaw > A.yaw && (Cc.yaw - B.yaw) >= 12,
     "yaw b=" + B.yaw.toFixed(1) + " a=" + A.yaw.toFixed(1) + " c=" + Cc.yaw.toFixed(1));
  // экранные края для случая «смотрим прямо на центральное окно»
  const yaw0 = HSO.state.sensor.yawS = A.yaw;
  const px = (slot) => {
    const w = { roomYaw: slot.yaw, roomPitch: slot.pitch, roomD: slot.d, userRy: 0 };
    return HSO.layout.worldPos(w).x;
  };
  HSO.state.sensor.yawS = yaw0;
  const eL = px(B) - B.w / 2, eR = px(Cc) + Cc.w / 2;
  ok("3-window bundle fits one eye",
     eL >= -800 * 0.55 && eR <= 800 * 0.55,
     "edges " + eL.toFixed(0) + ".." + eR.toFixed(0) + " of ±" + (800 * 0.55).toFixed(0));

  // 2-оконный режим
  const s2 = HSO.layout.slots([{ id: "a", expanded: false }, { id: "b", expanded: false }], "a");
  const a2 = s2.get("a"), b2 = s2.get("b");
  ok("2 windows anchored left", a2.yaw < b2.yaw, "yaw " + a2.yaw.toFixed(1) + " / " + b2.yaw.toFixed(1));
  HSO.state.sensor.yawS = (a2.yaw + b2.yaw) / 2;
  const cx = (slot) => HSO.layout.worldPos({ roomYaw: slot.yaw, roomPitch: slot.pitch, roomD: slot.d }).x;
  ok("2 windows no overlap", Math.abs(cx(a2) - cx(b2)) >= a2.w * 0.95,
     "расстояние " + Math.abs(cx(a2) - cx(b2)).toFixed(0) + " при ширине " + a2.w);

  /* --- ГЛАВНОЕ: окно закреплено в комнате, а не в HUD --- */
  const w = HSO.wm.open("calc");
  await sleep(250);
  const S = HSO.state.sensor;
  S.yawS = 0; S.pitchS = 0;
  w.pinned = true; w.roomYaw = 0; w.roomPitch = 0; w.roomD = HSO.layout.D;
  w.syncFromWorld(true);
  const p0 = { x: w.tx, y: w.ty };
  S.yawS = 25; w.syncFromWorld(false);
  const pMove = { x: w.tx, y: w.ty };
  S.yawS = 0; w.syncFromWorld(false);
  ok("window leaves screen when head turns",
     Math.abs(pMove.x) > HSO.layout.eyeW * 0.5 && Math.abs(pMove.x) > Math.abs(p0.x),
     "tx " + p0.x.toFixed(0) + " → " + pMove.x.toFixed(0) + " при eyeW " + HSO.layout.eyeW);
  ok("window returns to same room spot",
     Math.abs(w.tx - p0.x) < 0.5 && Math.abs(w.ty - p0.y) < 0.5,
     "tx " + w.tx.toFixed(2) + " vs " + p0.x.toFixed(2));
  ok("world yaw unchanged by head movement",
     w.roomYaw === 0 && w.roomPitch === 0, "yaw=" + w.roomYaw + " pitch=" + w.roomPitch);

  // «Центрировать перед собой»
  S.yawS = 40; S.pitchS = 5;
  HSO.wm.centerOnView("calc");
  ok("center button re-anchors to gaze",
     Math.abs(w.roomYaw - 40) < 1 && Math.abs(w.roomPitch - 5) < 1,
     "yaw=" + w.roomYaw.toFixed(1) + " pitch=" + w.roomPitch.toFixed(1) + " (взгляд 40/5)");
  S.yawS = 0; S.pitchS = 0;

  // Перетаскивание: экранное смещение → мировые углы
  const d0 = HSO.dragWin.toWorld(100, 0);
  ok("drag scale z=0", Math.abs(d0.x - 100) < 1, String(d0.x));
  HSO.dragWin.win = w;
  w.roomD = HSO.layout.D - 600; w.tz = -600;
  const d1 = HSO.dragWin.toWorld(100, 0);
  ok("drag scale z=-600 (faster)", d1.x > d0.x * 1.4, d0.x.toFixed(1) + " -> " + d1.x.toFixed(1));
  w.roomD = HSO.layout.D; w.tz = 0;

  // Обратный перевод: поставили окно мышкой → угол в комнате запомнился
  S.yawS = 0;
  w.pinned = false; w.tx = 160; w.ty = -40; w.tz = 0;
  HSO.layout.fromScreen(w);
  ok("drag release stores world angle",
     Math.abs(w.roomYaw) > 1 && Math.abs(w.roomPitch) > 0.5,
     "yaw=" + w.roomYaw.toFixed(1) + " pitch=" + w.roomPitch.toFixed(1));

  console.log(out.join("\n"));
  console.log("ERRORS:", errors.length);
  errors.slice(0, 10).forEach((e) => console.log("  " + e));
  console.log("SUMMARY fails=" + out.filter((l) => l.startsWith("FAIL")).length + " total=" + out.length);
  process.exit(0);
})();
