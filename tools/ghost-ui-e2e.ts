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
  let evaluationCalls = 0;
  let releaseFirst!: () => void;
  const firstEvaluation = new Promise<void>((resolve) => { releaseFirst = resolve; });
  const waitForEvaluations = async (count: number) => {
    const deadline = Date.now() + 10000;
    while (evaluationCalls < count) { if (Date.now() > deadline) throw new Error("Memory evaluation did not start"); await new Promise((resolve) => setTimeout(resolve, 20)); }
  };
  await context.route("**/ollama/api/chat", async (route) => {
    const body = route.request().postDataJSON();
    const memory = body.messages[0].content.includes("evaluating a message for Ghost");
    if (memory) {
      evaluationCalls++;
      const input = JSON.parse(body.messages[1].content);
      if (evaluationCalls === 1) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        try { await Promise.race([firstEvaluation, new Promise((resolve) => { timer = setTimeout(resolve, 45000); })]); }
        finally { clearTimeout(timer); }
      }
      if (evaluationCalls === 2) return route.fulfill({ json: { message: { content: '<think>malformed reasoning</think>' + JSON.stringify({ quote: input.eligibleQuotes[0] }) } } });
      if (evaluationCalls === 3) return route.fulfill({ status: 503, body: "unavailable" });
      return route.fulfill({ json: { message: { content: JSON.stringify({ quote: input.eligibleQuotes[0] }) } } });
    }
    conversationCalls++;
    assert(!body.messages[0].content.includes("legacy reasoning marker"), "legacy reasoning is excluded from chat context");
    // Keep the conversation request in flight long enough to close/dock the controls.
    await new Promise((resolve) => setTimeout(resolve, 700));
    await route.fulfill({ json: { message: { content: "Hello, Nathan." } } });
  });
  const page = await context.newPage();
  const stats = () => page.evaluate(() => (window as unknown as { ghostTestMedia: { requests: MediaStreamConstraints[]; stops: number } }).ghostTestMedia);
  await page.goto(url);
  await page.getByRole("button", { name: "Ghost display", exact: true }).click();
  await page.getByRole("heading", { name: "Ghost", exact: true }).waitFor();
  assert.equal((await stats()).requests.length, 0, "devices start off");
  await page.evaluate(() => {
    localStorage.setItem("ghost-pending-memories", JSON.stringify([
      { id: "ghost-test-memory", content: "Nathan likes synthetic tea.", createdAt: new Date().toISOString() },
      { id: "legacy-pending", content: "<think>legacy pending reasoning</think>", createdAt: new Date().toISOString() },
    ]));
    localStorage.setItem("ghost-long-term-memory", JSON.stringify([
      { id: "legacy-saved", content: "<think>legacy reasoning marker</think>", createdAt: new Date().toISOString(), source: "automatic" },
    ]));
  });
  const prompt = page.getByLabel("Message to Ghost");
  const firstPrompt = "I enjoy collecting cards.";
  await prompt.fill(firstPrompt);
  await page.getByRole("button", { name: /Review memory/ }).click();
  const invalid = page.locator(".ghost-memory-item").filter({ hasText: "legacy pending reasoning" });
  await invalid.getByRole("button", { name: "Review & edit" }).click();
  assert.equal(await invalid.getByRole("button", { name: "Accept reviewed fact" }).isDisabled(), true);
  await invalid.getByRole("button", { name: "Cancel" }).click();
  const reviewItem = page.locator(".ghost-memory-item").filter({ hasText: "Nathan likes synthetic tea." });
  await reviewItem.getByRole("button", { name: "Review & edit" }).click();
  await page.getByLabel("Review and edit candidate").fill("Nathan prefers green tea.");

  // Simulate browser popup blocking: the existing textarea must remain usable.
  await page.evaluate(() => { window.open = () => null; });
  await page.getByRole("button", { name: "Open controls window" }).click();
  await page.getByText(/Popup blocked/).waitFor();
  assert.equal(await prompt.inputValue(), firstPrompt);
  await page.evaluate(() => { window.open = (window as unknown as { ghostTestOpen: typeof window.open }).ghostTestOpen; });

  const opened = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Open controls window" }).click();
  const popup = await opened;
  await popup.getByLabel("Message to Ghost").waitFor();
  assert.equal(await popup.getByLabel("Message to Ghost").inputValue(), firstPrompt);
  assert.equal(await popup.getByRole("button", { name: /Hide memory/ }).getAttribute("aria-expanded"), "true");
  assert.equal(await popup.getByLabel("Review and edit candidate").inputValue(), "Nathan prefers green tea.");
  await popup.getByRole("button", { name: "Accept reviewed fact", exact: true }).click();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("ghost-long-term-memory") ?? "[]"));
  assert.equal(saved.length, 2, "approval in the popup updates the original memory store without removing legacy records");
  assert.equal(saved[0].id, "legacy-saved");
  assert.equal(saved[1].content, "Nathan prefers green tea.");
  const savedItem = popup.locator(".ghost-memory-item").filter({ hasText: "Nathan prefers green tea." });
  await savedItem.getByRole("button", { name: "Edit", exact: true }).click();
  await popup.getByLabel("Edit saved fact").fill("Nathan prefers black tea.");
  await popup.getByRole("button", { name: "Save changes", exact: true }).click();
  const editedItem = popup.locator(".ghost-memory-item").filter({ hasText: "Nathan prefers black tea." });
  await editedItem.getByRole("button", { name: "Delete", exact: true }).click();
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("ghost-long-term-memory") ?? "[]").length), 2, "delete waits for confirmation");
  await editedItem.getByRole("button", { name: "Cancel", exact: true }).click();
  await editedItem.getByRole("button", { name: "Delete", exact: true }).click();
  await editedItem.getByRole("button", { name: "Confirm delete", exact: true }).click();
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("ghost-long-term-memory") ?? "[]").length), 1);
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
  assert.equal(await prompt.inputValue(), firstPrompt);
  assert.equal(await page.getByRole("button", { name: /Hide memory/ }).getAttribute("aria-expanded"), "true");
  const reopened = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Open controls window" }).click();
  const popup2 = await reopened;
  await popup2.getByLabel("Message to Ghost").waitFor();
  assert.equal(await popup2.getByLabel("Message to Ghost").inputValue(), firstPrompt);
  assert.equal((await stats()).requests.length, 2, "reopening never reacquires devices");
  await waitForEvaluations(1);
  // Independent same-origin app boot (not a controls portal): the real browser lock must
  // prevent recovery of the primary's running job, writes, and a second chat request.
  const other = await context.newPage();
  const protectedKeys = ["ghost-long-term-memory", "ghost-pending-memories", "ghost-memory-evaluation-queue", "ghost-conversation-history"];
  const protectedBytes = () => page.evaluate((keys) => keys.map((key) => localStorage.getItem(key)), protectedKeys);
  const whileRunning = await protectedBytes();
  assert.equal(JSON.parse(whileRunning[2]!)[0].status, "running");
  await other.goto(url);
  await other.getByRole("button", { name: "Ghost display", exact: true }).click();
  await other.getByText(/another tab owns companion memory/).waitFor();
  await other.getByLabel("Message to Ghost").fill("Remember that I own a piano.");
  assert.equal(await other.getByRole("button", { name: "Ask Ghost", exact: true }).isDisabled(), true);
  await other.getByLabel("Message to Ghost").press("Control+Enter");
  await other.getByRole("button", { name: /Review memory/ }).click();
  assert.equal(await other.getByRole("button", { name: "Review & edit" }).first().isDisabled(), true);
  assert.equal(await other.getByRole("button", { name: "Delete", exact: true }).first().isDisabled(), true);
  assert.deepEqual(await protectedBytes(), whileRunning, "blocked tab leaves running job, saved/pending bytes and history unchanged");
  assert.equal(conversationCalls, 1);
  assert.equal(evaluationCalls, 1);
  await popup2.getByLabel("Message to Ghost").fill("I live in Colorado.");
  await popup2.getByRole("button", { name: "Ask Ghost", exact: true }).click();
  await popup2.getByText("Hello, Nathan.", { exact: true }).waitFor();
  assert.equal(evaluationCalls, 1, "second turn waits behind first evaluation; reply does not wait");
  assert.equal(conversationCalls, 2);
  await popup2.close(); // close while evaluator is still in flight
  releaseFirst();
  await waitForEvaluations(2);
  await page.getByText("Nathan enjoys collecting cards.", { exact: true }).waitFor();
  await page.getByText(/Evaluator output rejected: not a valid source-backed fact/).waitFor();
  await page.waitForFunction(() => JSON.parse(localStorage.getItem("ghost-memory-evaluation-queue") ?? "[]").some((job: { status: string }) => job.status === "failed"));
  await page.getByRole("button", { name: "Discard evaluation", exact: true }).click();
  await page.waitForFunction(() => JSON.parse(localStorage.getItem("ghost-memory-evaluation-queue") ?? "[]").length === 0);
  const pendingAfter = await page.evaluate(() => JSON.parse(localStorage.getItem("ghost-pending-memories") ?? "[]"));
  assert.equal(pendingAfter.length, 2, "legacy pending preserved; tagged response rejected");
  assert.equal(pendingAfter[0].id, "legacy-pending");
  assert.equal(pendingAfter[1].content, "Nathan enjoys collecting cards.");
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("ghost-long-term-memory") ?? "[]").length), 1, "automatic candidate was not accepted");

  const beforeOptOut = await protectedBytes();
  const privacyPrompt = "I like chess. Please don’t remember this.";
  await prompt.fill(privacyPrompt);
  await page.getByRole("button", { name: "Ask Ghost", exact: true }).click();
  await page.getByText("Hello, Nathan.", { exact: true }).waitFor();
  await page.waitForFunction(() => JSON.parse(localStorage.getItem("ghost-conversation-history") ?? "[]").some((item: { content: string }) => item.content.includes("Please don’t remember this.")));
  assert.equal(conversationCalls, 3, "private turn still uses ordinary conversation");
  assert.deepEqual((await protectedBytes()).slice(0, 3), beforeOptOut.slice(0, 3), "opt-out leaves queue/saved/pending bytes unchanged");
  assert.equal(evaluationCalls, 2, "private turn never reaches evaluation");

  await prompt.fill("I prefer coffee.");
  await page.getByRole("button", { name: "Ask Ghost", exact: true }).click();
  await page.getByRole("button", { name: "Retry evaluation", exact: true }).waitFor();
  await page.getByRole("button", { name: "Retry evaluation", exact: true }).click();
  await page.getByText("Nathan prefers coffee.", { exact: true }).waitFor();
  assert.equal(evaluationCalls, 4);
  await prompt.fill("Remember that I own a guitar.");
  await page.getByRole("button", { name: "Ask Ghost", exact: true }).click();
  await page.getByText("I own a guitar.", { exact: true }).waitFor();
  assert.equal(conversationCalls, 4, "explicit memory uses the existing direct command");
  assert.equal(evaluationCalls, 4, "explicit memory is not evaluated again");

  const thirdWindow = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Open controls window" }).click();
  const popup3 = await thirdWindow;
  await popup3.getByLabel("Message to Ghost").waitFor();
  await popup3.getByRole("button", { name: "Return controls to main window" }).click();
  await page.getByLabel("Message to Ghost").waitFor();

  await page.setViewportSize({ width: 320, height: 740 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, "narrow display fits");
  await page.getByRole("button", { name: "Technical view" }).click();
  await page.getByRole("button", { name: "Ghost display", exact: true }).waitFor();
  assert.equal(await prompt.inputValue(), "Remember that I own a guitar.");
  const persisted = () => page.evaluate(() => ["ghost-long-term-memory", "ghost-pending-memories", "ghost-memory-evaluation-queue"].map((key) => localStorage.getItem(key)));
  const beforeReload = await persisted();
  await page.reload();
  await page.getByRole("button", { name: "Ghost display", exact: true }).click();
  await page.getByRole("button", { name: /Review memory/ }).click();
  await page.getByText("I own a guitar.", { exact: true }).waitFor();
  await page.getByText("Nathan prefers coffee.", { exact: true }).waitFor();
  assert.deepEqual(await persisted(), beforeReload, "opening/reading memories after reload does not rewrite them");
  assert.equal(evaluationCalls, 4, "completed evaluations are not reissued on reload");
  await page.close(); // browser releases document ownership; no unlocked async handoff
  await other.reload();
  await other.getByRole("button", { name: "Ghost display", exact: true }).click();
  await other.getByLabel("Message to Ghost").fill("Hello");
  await other.waitForFunction(() => Array.from(document.querySelectorAll("button")).some((button) => button.textContent === "Ask Ghost" && !button.disabled));
  assert.deepEqual(await other.evaluate(() => ["ghost-long-term-memory", "ghost-pending-memories", "ghost-memory-evaluation-queue"].map((key) => localStorage.getItem(key))), beforeReload);
  console.log("Ghost UI/memory smoke test passed (blocked popup, review, in-flight FIFO, cross-tab ownership and reload, turn-wide opt-out, explicit memory, mocked devices, responsive view).");
} finally {
  await browser.close();
}
