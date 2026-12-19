import { chromium } from "playwright-core";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const root = path.resolve("..");
const server = http.createServer((request, response) => {
  const url = new URL(request.url, "http://localhost");
  const file = path.resolve(root, "." + url.pathname);
  if (!file.startsWith(root + path.sep) || url.pathname === "/favicon.ico") {
    response.writeHead(404).end();
    return;
  }
  const types = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json" };
  response.setHeader("Content-Type", types[path.extname(file)] ?? "application/octet-stream");
  const stream = fs.createReadStream(file);
  stream.on("error", () => response.writeHead(404).end());
  stream.pipe(response);
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
server.unref();
const PAGE_URL = `http://127.0.0.1:${server.address().port}/3d/index.html`;
const TOTAL = 1080; // 18.00 s * 60 fps
const OUT = "frames3d";

fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  args: ["--enable-unsafe-swiftshader", "--enable-webgl", "--ignore-gpu-blocklist", "--disable-dev-shm-usage"],
});
const page = await browser.newPage({ viewport: { width: 1600, height: 600 }, deviceScaleFactor: 1 });
page.on("pageerror", (e) => console.log("PAGEERROR", e.message));
page.on("console", (msg) => { if (msg.type() === "error") console.log(msg.text()); });
await page.goto(PAGE_URL, { waitUntil: "load" });
await page.waitForFunction(() => window.__ready === true, null, { timeout: 180000 });
console.log("ready", await page.evaluate(() => {
  const gl = document.getElementById("c").getContext("webgl2");
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : "WebGL 2";
}));
const filename = (i) => `${OUT}/${String(i).padStart(5, "0")}.png`;
let start = 0;
while (start < TOTAL && fs.existsSync(filename(start))) start++;
start = Math.max(0, start - 120);
const t0 = Date.now();
for (let i = start; i < TOTAL; i++) {
  const data = await page.evaluate((t) => window.renderAt(t), i / 60);
  fs.writeFileSync(filename(i) + ".tmp", Buffer.from(data.split(",")[1], "base64"));
  fs.renameSync(filename(i) + ".tmp", filename(i));
  if (i % 60 === 0) {
    const el = (Date.now() - t0) / 1000;
    console.log(`${i}/${TOTAL}  ${el.toFixed(1)}s  eta ${((el / (i - start + 1)) * (TOTAL - i - 1)).toFixed(0)}s`);
  }
}
console.log("done", ((Date.now() - t0) / 1000).toFixed(1), "s");
await browser.close();


