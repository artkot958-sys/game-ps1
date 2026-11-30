/* Браузер: история «Назад/Вперёд» и синхронизация видео между линзами. */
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
    // Простейший медиаплеер: jsdom не реализует play/pause/currentTime
    win.HTMLMediaElement.prototype.play = function () {
      this._paused = false;
      this.dispatchEvent(new win.Event("play"));
      return Promise.resolve();
    };
    win.HTMLMediaElement.prototype.pause = function () {
      if (this._paused) return;
      this._paused = true;
      this.dispatchEvent(new win.Event("pause"));
    };
    Object.defineProperty(win.HTMLMediaElement.prototype, "paused", { get() { return this._paused !== false; } });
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
  await sleep(800);

  const B = HSO.browser;
  const w = HSO.wm.open("browser");
  await sleep(300);
  ok("forward exists", typeof B.forward === "function");
  ok("back exists", typeof B.back === "function");
  ok("nav buttons flagged", w.q("[data-b-back]").l && w.q("[data-b-fwd]").r);

  const BACK = () => w.leftNode.querySelector("[data-b-back]");
  const FWD = () => w.leftNode.querySelector("[data-b-fwd]");
  ok("back dimmed on fresh window", BACK().classList.contains("dim"));
  ok("fwd dimmed on fresh window", FWD().classList.contains("dim"));

  B.navigate(w, "example.com");
  await sleep(120);
  B.navigate(w, "https://developer.mozilla.org");
  await sleep(120);
  B.navigate(w, "https://www.wikipedia.org");
  await sleep(120);
  ok("history length 3", (w.state.history || []).length === 3, JSON.stringify(w.state.history));
  ok("back enabled in both eyes", !BACK().classList.contains("dim") &&
     !w.rightNode.querySelector("[data-b-back]").classList.contains("dim"));
  ok("forward still dimmed", FWD().classList.contains("dim"));

  HSO.actions.run(BACK());
  await sleep(120);
  ok("back -> Mozilla", w.state.url === "https://developer.mozilla.org", w.state.url);
  ok("forward now enabled", !FWD().classList.contains("dim"));
  ok("back button still enabled", !BACK().classList.contains("dim"));

  HSO.actions.run(FWD());
  await sleep(120);
  ok("forward -> Wikipedia", w.state.url === "https://www.wikipedia.org", w.state.url);
  ok("forward dimmed again", FWD().classList.contains("dim"));

  HSO.actions.run(BACK());
  await sleep(120);
  HSO.actions.run(BACK());
  await sleep(120);
  ok("back twice -> example", w.state.url === "https://example.com", w.state.url);
  HSO.actions.run(BACK());
  await sleep(150);
  ok("back at root -> home", !!w.q(".bplaceholder").l, w.state.url);
  ok("url cleared at home", w.state.url === "");

  // Новая навигация после «назад» отрезает «вперёд»
  B.navigate(w, "https://example.com/a");
  await sleep(80);
  B.navigate(w, "https://example.com/b");
  await sleep(80);
  B.back(w);
  await sleep(80);
  B.navigate(w, "https://example.com/c");
  await sleep(80);
  ok("history trimmed on new navigation", !B.canForward(w) &&
     w.state.history[w.state.history.length - 1] === "https://example.com/c", JSON.stringify(w.state.history));

  // Видео: один плеер на две линзы
  B.video(w, "https://cdn.pixabay.com/video/x.mp4");
  await sleep(150);
  const vids = [w.q(".bview video").l, w.q(".bview video").r].filter(Boolean);
  ok("video in both eyes", vids.length === 2);
  vids[0]._paused = true;
  vids[1]._paused = true;
  vids[0].play();
  await sleep(60);
  ok("play syncs to second lens", vids[1]._paused === false);
  vids[1].pause();
  await sleep(60);
  ok("pause syncs back to first lens", vids[0]._paused === true);
  // перемотка одного плеера подтягивает второй
  vids[0].currentTime = 42;
  vids[0].dispatchEvent(new win.Event("seeked"));
  await sleep(60);
  ok("seek syncs", Math.abs((vids[1].currentTime || 0) - 42) < 0.01, "t=" + vids[1].currentTime);

  console.log(out.join("\n"));
  console.log("ERRORS:", errors.length);
  errors.slice(0, 8).forEach((e) => console.log("  " + e));
  console.log("SUMMARY fails=" + out.filter((l) => l.startsWith("FAIL")).length + " total=" + out.length);
  process.exit(0);
})();
