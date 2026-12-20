/** Run against the local dev server: bun tools/ghost-ui-e2e.ts http://127.0.0.1:5317
 *  Optional GHOST_CHROME points to an existing Chrome/Edge executable. All AI and device
 *  requests are mocked in an isolated browser context; no actual capture or Ollama calls. */
import { chromium } from "playwright-core";
import { strict as assert } from "node:assert";
import { existsSync } from "node:fs";
import { extname, resolve, sep } from "node:path";

const url = process.argv[2] ?? "http://127.0.0.1:5317";
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.GHOST_CHROME || undefined,
  args: ["--autoplay-policy=no-user-gesture-required", "--mute-audio", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  // Optional: exercise a prebuilt dist without a listening server (e.g. in an offline sandbox).
  if (process.env.GHOST_DIST) {
    const root = resolve(process.env.GHOST_DIST);
    const mime: Record<string, string> = {
      ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".wasm": "application/wasm",
      ".json": "application/json", ".otf": "font/otf", ".woff2": "font/woff2", ".txt": "text/plain",
    };
    await context.route(`${new URL(url).origin}/**`, async (route) => {
      const pathname = decodeURIComponent(new URL(route.request().url()).pathname);
      const file = resolve(root, pathname === "/" ? "index.html" : pathname.slice(1));
      if (!file.startsWith(root + sep) || !existsSync(file)) return route.fulfill({ status: 404 });
      await route.fulfill({ path: file, contentType: mime[extname(file)] ?? "application/octet-stream" });
    });
  }
  await context.addInitScript(() => {
    const stats = { requests: [] as MediaStreamConstraints[], stops: 0 };
    Object.assign(window, { ghostTestMedia: stats, ghostTestOpen: window.open });
    if (!navigator.mediaDevices) return;
    // Fake, never forward to the original getUserMedia method.
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      configurable: true,
      value: async (constraints: MediaStreamConstraints) => {
        stats.requests.push(constraints);
        const track = new EventTarget();
        Object.assign(track, { readyState: "live", stop: () => { stats.stops++; } });
        return { getTracks: () => [track] };
      },
    });
  });
  let conversationCalls = 0;
  await context.route("**/ollama/api/chat", async (route) => {
    const body = route.request().postDataJSON();
    const memory = body.messages[0].content.includes("evaluating a message for Ghost");
    if (!memory) conversationCalls++;
    // Keep the conversation request in flight long enough to close/dock the controls.
    if (!memory) await new Promise((resolve) => setTimeout(resolve, 700));
    await route.fulfill({ json: { message: { content: memory ? "NONE" : "Hello, Nathan." } } });
  });
  const page = await context.newPage();
  const stats = () => page.evaluate(() => (window as unknown as { ghostTestMedia: { requests: MediaStreamConstraints[]; stops: number } }).ghostTestMedia);
  await page.goto(url);
  await page.getByRole("button", { name: "Ghost display", exact: true }).click();
  await page.getByRole("heading", { name: "Ghost", exact: true }).waitFor();
  assert.equal((await stats()).requests.length, 0, "devices start off");
  await page.evaluate(() => localStorage.setItem("ghost-pending-memories", JSON.stringify([
    { id: "ghost-test-memory", content: "A synthetic memory for the UI test.", createdAt: new Date().toISOString() },
  ])));
  const prompt = page.getByLabel("Message to Ghost");
  await prompt.fill("A draft preserved between windows.");
  await page.getByRole("button", { name: /Review memory/ }).click();

  // Simulate browser popup blocking: the existing textarea must remain usable.
  await page.evaluate(() => { window.open = () => null; });
  await page.getByRole("button", { name: "Open controls window" }).click();
  await page.getByText(/Popup blocked/).waitFor();
  assert.equal(await prompt.inputValue(), "A draft preserved between windows.");
  await page.evaluate(() => { window.open = (window as unknown as { ghostTestOpen: typeof window.open }).ghostTestOpen; });

  const opened = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Open controls window" }).click();
  const popup = await opened;
  await popup.getByLabel("Message to Ghost").waitFor();
  assert.equal(await popup.getByLabel("Message to Ghost").inputValue(), "A draft preserved between windows.");
  assert.equal(await popup.getByRole("button", { name: /Hide memory/ }).getAttribute("aria-expanded"), "true");
  await popup.getByRole("button", { name: "Remember", exact: true }).click();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("ghost-long-term-memory") ?? "[]"));
  assert.equal(saved.length, 1, "approval in the popup updates the original memory store");
  assert.equal(saved[0].content, "A synthetic memory for the UI test.");
  assert.equal(await page.getByLabel("Message to Ghost").count(), 0, "one controls surface");
  assert.equal(await popup.locator("canvas").count(), 0, "no second anatomy engine");
  assert.equal(await popup.evaluate(() => !!(window as unknown as { __chimeraEngine?: object }).__chimeraEngine), false);
  await popup.setViewportSize({ width: 320, height: 700 });
  assert.equal(await popup.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, "narrow popup fits");

  await popup.getByRole("button", { name: "Enable microphone" }).click();
  await popup.getByRole("button", { name: "Disable microphone" }).waitFor();
  await popup.getByRole("button", { name: "Enable camera" }).click();
  await popup.getByRole("button", { name: "Disable camera" }).waitFor();
  assert.deepEqual((await stats()).requests, [{ audio: true, video: false }, { audio: false, video: true }]);
  await popup.getByRole("button", { name: "Ask Ghost", exact: true }).click();
  await popup.getByRole("button", { name: /Thinking/ }).waitFor();
  await popup.close();
  await page.getByText(/Controls returned to this window/).waitFor();
  await page.getByText("Hello, Nathan.", { exact: true }).waitFor();
  assert.equal(conversationCalls, 1, "one request survived the close");
  assert.equal((await stats()).stops, 2, "both fake tracks were stopped on popup close");
  assert.equal(await prompt.inputValue(), "A draft preserved between windows.");
  assert.equal(await page.getByRole("button", { name: /Hide memory/ }).getAttribute("aria-expanded"), "true");
  const reopened = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Open controls window" }).click();
  const popup2 = await reopened;
  await popup2.getByLabel("Message to Ghost").waitFor();
  assert.equal(await popup2.getByLabel("Message to Ghost").inputValue(), "A draft preserved between windows.");
  assert.equal((await stats()).requests.length, 2, "reopening never reacquires devices");
  await popup2.getByRole("button", { name: "Return controls to main window" }).click();
  await page.getByLabel("Message to Ghost").waitFor();

  await page.setViewportSize({ width: 320, height: 740 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, "narrow display fits");
  await page.getByRole("button", { name: "Technical view" }).click();
  await page.getByRole("button", { name: "Ghost display", exact: true }).waitFor();
  assert.equal(await prompt.inputValue(), "A draft preserved between windows.");
  console.log("Ghost UI smoke test passed (blocked popup, detach, close in flight, memory expansion, device cleanup, responsive width, technical view).");
} finally {
  await browser.close();
}
