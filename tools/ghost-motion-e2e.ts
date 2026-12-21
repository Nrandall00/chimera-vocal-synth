/** Offline, isolated preview of the built app. Use an existing browser:
 * GHOST_CHROME=<path> GHOST_DIST=<dist path> bun tools/ghost-motion-e2e.ts
 * No real model calls, media access, audio startup, memory writes or screen capture. */
import { strict as assert } from "node:assert";
import { existsSync } from "node:fs";
import { extname, resolve, sep } from "node:path";
import { chromium, type Locator } from "playwright-core";

const root = resolve(process.env.GHOST_DIST ?? "dist");
const origin = "http://127.0.0.1:5318";
assert(existsSync(resolve(root, "index.html")), "Build a staged dist first");
const browser = await chromium.launch({ headless: true, executablePath: process.env.GHOST_CHROME || undefined,
  args: ["--mute-audio", "--disable-background-networking", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });

try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: "reduce" });
  const requests: string[] = [];
  const mime: Record<string, string> = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".wasm": "application/wasm", ".otf": "font/otf", ".woff2": "font/woff2", ".json": "application/json", ".svg": "image/svg+xml", ".txt": "text/plain" };
  await context.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin || url.pathname.startsWith("/ollama/")) {
      requests.push(url.pathname);
      return route.abort();
    }
    const path = resolve(root, decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname).slice(1));
    if (!path.startsWith(root + sep) || !existsSync(path)) return route.fulfill({ status: 404 });
    return route.fulfill({ path, contentType: mime[extname(path)] ?? "application/octet-stream" });
  });
  await context.addInitScript(() => {
    const stats = { media: 0, writes: 0 };
    Object.assign(window, { motionTestStats: stats });
    if (navigator.mediaDevices) for (const name of ["getUserMedia", "getDisplayMedia"]) {
      Object.defineProperty(navigator.mediaDevices, name, { configurable: true, value: () => {
        stats.media++;
        return Promise.reject(new Error("Media access is forbidden in this smoke test"));
      } });
    }
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith("ghost-")) { stats.writes++; throw new Error("Ghost storage writes forbidden"); }
      return original.call(this, key, value);
    };
  });
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  await page.goto(origin);
  await page.getByRole("button", { name: "Ghost display", exact: true }).click();
  const canvas = page.locator(".ghost-head-canvas canvas");
  await canvas.waitFor();

  // Look only at the app's own synthetic canvas pixels, never a desktop screenshot. The outline
  // bounds should move in a stationary host when motion is on, and settle when it is reduced.
  async function bounds(c: Locator, frames: number) {
    return c.evaluate(async (el: HTMLCanvasElement, n) => {
      for (let i = 0; i < n; i++) await new Promise<number>(resolve => requestAnimationFrame(resolve));
      const { width, height } = el, data = el.getContext("2d")!.getImageData(0, 0, width, height).data;
      let top = height, bottom = 0, left = width, right = 0;
      for (let y = 0; y < height; y += 2) for (let x = 0; x < width; x += 2) {
        const i = (y * width + x) * 4;
        if (Math.max(data[i], data[i + 1], data[i + 2]) < 45) continue;
        top = Math.min(top, y); bottom = Math.max(bottom, y);
        left = Math.min(left, x); right = Math.max(right, x);
      }
      // CSS pixels, independent of the backing store's DPR.
      const b = el.getBoundingClientRect();
      return { top: top * b.height / height, bottom: bottom * b.height / height, left: left * b.width / width, right: right * b.width / width, w: b.width, h: b.height };
    }, frames);
  }
  const initial = await bounds(canvas, 8);
  assert(initial.bottom > initial.top + 50, "real 3D canvas painted");
  const originalCanvas = await canvas.elementHandle();
  assert(originalCanvas);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const samples = [];
  for (let i = 0; i < 5; i++) samples.push(await bounds(canvas, 24));
  assert(samples.some(b => Math.abs(b.top - initial.top) >= 2 && Math.abs(b.bottom - initial.bottom) >= 2), "ambient motion moves the whole head");
  assert(samples.every(b => b.w === initial.w && b.h === initial.h && b.top > 1 && b.bottom < b.h - 1 && b.left > 1 && b.right < b.w - 1), "head moves within the same host without touching edges");
  await page.emulateMedia({ reducedMotion: "reduce" });
  const stopped = await bounds(canvas, 80), later = await bounds(canvas, 24);
  assert(Math.abs(stopped.top - initial.top) <= 3 && Math.abs(stopped.bottom - initial.bottom) <= 3, "live reduced motion returns to neutral");
  assert(Math.abs(later.top - stopped.top) <= 2 && Math.abs(later.bottom - stopped.bottom) <= 2, "outline stays at rest");
  assert(await originalCanvas.evaluate(el => el.isConnected && el === document.querySelector(".ghost-head-canvas canvas")), "preference changes preserve renderer canvas");

  // Orbit with ambient motion enabled, hold still until damping/ambient settle, then
  // explicitly return home. No programmatic device or voice enable.
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await bounds(canvas, 30);
  const box = await canvas.boundingBox();
  assert(box);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 45, box.y + box.height / 2 + 10, { steps: 5 });
  const held = await bounds(canvas, 80), heldLater = await bounds(canvas, 24);
  assert(Math.abs(held.top - initial.top) > 2 || Math.abs(held.left - initial.left) > 2 || Math.abs(held.right - initial.right) > 2, "orbit changes the view");
  assert(Math.abs(held.top - heldLater.top) <= 2 && Math.abs(held.bottom - heldLater.bottom) <= 2, "ambient outline settles during a held drag");
  await page.mouse.up();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await canvas.dblclick();
  const home = await bounds(canvas, 40);
  assert(Math.abs(home.top - initial.top) <= 3 && Math.abs(home.bottom - initial.bottom) <= 3, "home restores neutral framing");
  const prompt = page.getByLabel("Message to Ghost");
  await prompt.fill("Unsaved motion test draft");
  const opened = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Open controls window" }).click();
  const popup = await opened;
  await popup.getByLabel("Message to Ghost").waitFor();
  assert.equal(await popup.getByLabel("Message to Ghost").inputValue(), "Unsaved motion test draft");
  assert.equal(await popup.locator("canvas").count(), 0);
  assert(await originalCanvas.evaluate(el => el.isConnected), "detaching does not remount the head");
  await popup.getByRole("button", { name: "Return controls to main window" }).click();
  await prompt.waitFor();
  assert.equal(await prompt.inputValue(), "Unsaved motion test draft");
  await page.setViewportSize({ width: 320, height: 740 });
  const narrow = await bounds(canvas, 12);
  assert(narrow.bottom > narrow.top + 50 && narrow.top > 1 && narrow.bottom < narrow.h - 1 && narrow.left > 1 && narrow.right < narrow.w - 1, "narrow home fits");
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "no horizontal page overflow");
  await page.getByRole("button", { name: "Switch to 2D" }).click();
  await page.locator(".ghost-head-canvas .anatomy:not(.three) canvas").waitFor();
  await page.getByRole("button", { name: "Technical view" }).click();
  await page.getByRole("button", { name: "Ghost display", exact: true }).waitFor();
  assert.equal(await prompt.inputValue(), "Unsaved motion test draft");
  assert.deepEqual(await page.evaluate(() => (window as unknown as { motionTestStats: object }).motionTestStats), { media: 0, writes: 0 });
  assert.deepEqual(requests, [], "no model or remote network requests");
  console.log("Ghost motion preview passed: reduced motion, stable canvas, outline motion and fit, orbit/home, detach/dock, mobile, 2D, technical view, no capture or memory writes.");
} finally {
  await browser.close();
}
