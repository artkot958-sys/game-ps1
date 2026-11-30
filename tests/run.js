#!/usr/bin/env node
/* Запуск всех jsdom-проверок Horizon Spatial OS.
   Требуется: npm i jsdom@24   (в корне репозитория или рядом)
   Использование: node tests/run.js [--verbose]
*/
const { spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const dir = __dirname;
const files = fs.readdirSync(dir).filter((f) => /^\d\d-.*\.js$/.test(f)).sort();
const verbose = process.argv.includes("--verbose");
let total = 0, failed = 0, errorsTotal = 0;

for (const f of files) {
  const res = spawnSync(process.execPath, [path.join(dir, f)], { encoding: "utf8", timeout: 180000 });
  const out = (res.stdout || "") + (res.stderr || "");
  const failLines = out.split("\n").filter((l) => l.startsWith("FAIL"));
  const summary = out.match(/SUMMARY fails=(\d+) total=(\d+)/);
  const errs = out.match(/ERRORS: (\d+)/);
  const nf = summary ? Number(summary[1]) : failLines.length;
  const nt = summary ? Number(summary[2]) : 0;
  total += nt; failed += nf; errorsTotal += errs ? Number(errs[1]) : 0;
  const mark = nf === 0 ? "OK  " : "FAIL";
  console.log(mark + "  " + f + "  " + (nt - nf) + "/" + nt + " проверок" +
    (errs ? ", JS-ошибок: " + errs[1] : ""));
  if (verbose || nf > 0) {
    out.split("\n").filter((l) => l.startsWith("FAIL") || l.startsWith("  jsdom") || l.includes("error event")).forEach((l) => console.log("      " + l));
  }
}

console.log("-".repeat(60));
console.log("Итого: " + (total - failed) + "/" + total + " проверок пройдено, JS-ошибок: " + errorsTotal);
process.exit(failed === 0 && errorsTotal === 0 ? 0 : 1);
