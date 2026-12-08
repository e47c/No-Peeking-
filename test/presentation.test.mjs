import test from "node:test";
import assert from "node:assert/strict";
import { readdir, stat, writeFile } from "node:fs/promises";
import { chromium } from "playwright";
import { createServer } from "vite";
import { buildTheGame, startServer } from "./helpers.mjs";
import { effectCues, bedCues } from "../src/audio-cues.js";

const countAssets = async (root, pattern) => {
  const files = await readdir(root, { recursive: true, withFileTypes: true });
  const sizes = await Promise.all(files.filter((f) => f.isFile() && pattern.test(f.name)).map(async (f) => (await stat(f.parentPath + "/" + f.name)).size));
  return sizes.reduce((sum, size) => sum + size, 0);
};

test("the bundled sound mix decodes and measures under the budget", async (t) => {
  buildTheGame({ cloudflare: true });
  const server = await startServer();
  let browser;
  t.after(async () => { try { await browser?.close(); } finally { await server.stop(); } });
  browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto(server.base + "/?np_dev=Meter&np_id=meter&np_room=audio-design");
  await page.waitForFunction(() => Boolean(window.__npAudio));
  const cues = [...Object.keys(effectCues), ...Object.keys(bedCues)];
  const rows = [];
  for (const name of cues) {
    const row = await page.evaluate((name) => window.__npAudio.measureSfx(name, 18, undefined, true), name);
    assert.ok(row?.activeRms > .0006, name + " should decode and have audible signal");
    assert.ok(row.peak < .45, name + " exceeds the mix ceiling");
    assert.ok(row.hfRatio < .30, name + " has excess high-frequency energy");
    rows.push(row);
  }
  const fonts = await countAssets("public/fonts", /\.woff2$/);
  const audio = await countAssets("public/audio", /\.mp3$/);
  const total = await countAssets("dist", /\.(?:js|css|woff2|mp3|html|svg|webp)$/);
  assert.ok(fonts < 150_000);
  assert.ok(audio < 1_000_000);
  assert.ok(total < 1_500_000);
  assert.equal((await fetch(server.base + "/sound-lab.html")).status, 404);
  console.log({ fonts, audio, total });
  if (process.env.NP_AUDIO_REPORT === "1") {
    const header = "# Audio measurement\n\nChromium offline Web Audio render through the shipped mix at 75% volume. Peak and active RMS are linear full-scale amplitudes. Duration is the last sample above −54 dBFS. Each row is a decoded MP3 cue. Peak 1.0 is clipping.\n\n";
    const budgets = `Bundled audio **${audio.toLocaleString("en")} bytes**, fonts **${fonts.toLocaleString("en")} bytes**, and the production asset set **${total.toLocaleString("en")} bytes**.\n\n`;
    const table = ["| # | Cue | Peak | RMS | Duration (s) | Clipped |", "| --- | --- | --- | --- | --- | --- |",
      ...rows.map((r, i) => `| ${i + 1} | ${r.name} | ${r.peak.toFixed(4)} | ${r.activeRms.toFixed(4)} | ${r.seconds.toFixed(3)} | ${r.peak >= 1 ? "Yes" : "No"} |`)];
    await writeFile("AUDIO-LEVELS.md", header + budgets + table.join("\n") + "\n");
  }
});

test("the Vite-only sound lab exposes and plays every cue and mood", async (t) => {
  const dev = await createServer({ server: { host: "127.0.0.1", port: 0, hmr: false } });
  await dev.listen();
  let browser;
  t.after(async () => { try { await browser?.close(); } finally { await dev.close(); } });
  browser = await chromium.launch();
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const origin = "http://127.0.0.1:" + dev.httpServer.address().port;
  await page.goto(origin + "/sound-lab.html");
  const buttons = page.locator(".lab-grid button");
  assert.equal(await buttons.count(), Object.keys(effectCues).length + Object.keys(bedCues).length);
  const foley = page.waitForResponse(origin + "/audio/foley.mp3");
  await buttons.first().click();
  assert.ok((await foley).ok());
  const beds = page.waitForResponse(origin + "/audio/beds.mp3");
  await page.locator("#music button").first().click();
  assert.ok((await beds).ok());
  for (const button of await buttons.all()) await button.click();
  await page.getByRole("button", { name: "Stop music" }).click();
  assert.equal(await page.locator("#playing").textContent(), "Music stopped.");
  assert.deepEqual(errors, []);
});
