import assert from "node:assert/strict";
﻿import fs from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";
import { startServer } from "./helpers.mjs";

const pass = process.argv[2] || "after";
const output = process.env.NP_SCREENSHOTS_ROOT || "screenshots";
const sizes = [[1440, 900], [1280, 720], [960, 540], [390, 844]].filter(
  (size) => !process.env.NP_VIEWPORT || size.join("x") === process.env.NP_VIEWPORT
);
assert.ok(sizes.length, "NP_VIEWPORT must be one of the standard screenshot sizes");
const colors = ["#137575", "#b15931", "#785891", "#687634", "#406782", "#9e545d"];
const names = ["Mika", "Jules", "Samira", "Ren", "Val", "Imani", "Jin", "Charlie", "Noor", "Dani", "Alex", "Alexandria The Extremely Long Display Name"];
const characters = ["The Night Courier", "Captain Tangerine", "Professor Plum", "The Moss Keeper", "River Scout", "Lady Velvet"];
const players = (count, ready = false) => names.slice(0, count).map((name, i) => ({
  id: String(i + 1), name, avatar: null, uploaded: ready ? 3 : 0, score: 0, wrong: 0,
  online: true, status: "playing", lastPoints: 0, hist: [0, 0, 0],
}));
const saved = [false, false, false].map((value) => ({ saved: value }));
const guess = (guesserId) => ({ guesserId, yes: 0, no: 0, needed: 2, myVote: null });
const server = await startServer();
let browser;
try {
  browser = await chromium.launch();
  for (const [width, height] of sizes) {
    const dir = path.resolve(output, pass, width + "x" + height);
    await fs.mkdir(dir, { recursive: true });
    const page = await browser.newPage({ viewport: { width, height }, isMobile: width === 390, hasTouch: width === 390 });
    const offOrigin = new Set();
    page.on("request", (r) => {
      if (/^https?:/.test(r.url()) && !r.url().startsWith(server.base + "/")) offOrigin.add(r.url());
    });
    let releaseInfo;
    const infoReady = new Promise((resolve) => { releaseInfo = resolve; });
    await page.route("**/.proxy/api/info", async (route) => { await infoReady; await route.continue(); });
    let socket;
    await page.routeWebSocket("**/.proxy/ws?*", (ws) => { socket = ws; });
    await page.goto(server.base + "/?np_dev=Mika&np_id=1&np_room=screenshot", { waitUntil: "domcontentloaded" });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const measurements = [];
    const shot = async (name, settle = 150) => {
      if (settle) await page.waitForTimeout(settle);
      await page.evaluate(() => document.fonts.ready);
      measurements.push(await page.evaluate((name) => {
        const main = document.querySelector("main");
        const dock = document.querySelector("#dock");
        const mainBox = main.getBoundingClientRect();
        const dockBox = dock.getBoundingClientRect();
        return {
          state: name, width: innerWidth, scrollWidth: document.documentElement.scrollWidth,
          height: innerHeight, scrollHeight: document.documentElement.scrollHeight,
          mainOverflow: main.scrollWidth > main.clientWidth,
          dockOverlapsTable: dockBox.height > 0 && dockBox.top < mainBox.bottom - .5,
          smallControls: [...document.querySelectorAll("button")].filter((b) => {
            const r = b.getBoundingClientRect();
            return r.width && r.height && r.top < innerHeight && r.bottom > 0 && (r.width < 43.5 || r.height < 43.5);
          }).map((b) => b.getAttribute("aria-label") || b.textContent.trim()),
        };
      }, name));
      await page.screenshot({ path: path.join(dir, name + ".png"), scale: "css" });
    };
    const push = (message) => socket.send(JSON.stringify(message));
    const state = (phase, roster, changes = {}) => push({
      type: "state", epoch: "snapshot", phase, round: 1, totalRounds: 3, minPlayers: 2, cardsPerPlayer: 3,
      you: { id: "1", slots: saved }, hostId: "1", players: roster, table: [],
      turn: null, guess: null, events: [], roundDone: false, log: "", ...changes,
    });
    const click = (s) => page.locator(s).click();
    const close = (id) => page.locator(id + " [data-close]").first().click();
    await shot("01-loading");
    releaseInfo();
    await page.locator("#playBtn").waitFor();
    await shot("02-menu", 560);
    await click("#howBtn");
    await shot("03-help");
    await close("#dlgHow");
    await click("#setBtn");
    await shot("04-settings");
    await close("#dlgSettings");
    await click("#playBtn");
    await page.waitForTimeout(80);
    push({ type: "error", message: "A game is already running. Wait for it to end." });
    await shot("05-game-already-running");
    await click("#playBtn");
    await page.waitForTimeout(80);
    state("LOBBY", []);
    await shot("06-empty-roster");
    state("LOBBY", players(1));
    await shot("07-lobby-one");
    state("LOBBY", players(2));
    await shot("08-lobby-two");
    const large = players(12, true);
    large[8].online = false;
    state("LOBBY", large);
    await shot("09-lobby-twelve");
    state("LOBBY", players(3));
    const photos = await page.evaluate(({colors, characters}) => colors.map((color, i) => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 240;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 240, 240);
      ctx.fillStyle = "#f4ebd5";
      ctx.beginPath(); ctx.arc(120, 92, 46, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.roundRect(60, 139, 120, 110, 38); ctx.fill();
      ctx.fillStyle = "#222630";
      ctx.fillRect(90, 85, 62, 18);
      ctx.fillStyle = "#f4ebd5";
      ctx.font = "11px sans-serif";
      ctx.fillText(characters[i].toUpperCase(), 14, 20);
      return canvas.toDataURL("image/jpeg", 0.8);
    }), {colors, characters});
    const slot = page.locator("#slots .frame").first();
    await slot.locator("button").click();
    await shot("10-upload-error");
    const file = slot.locator("input[type=file]");
    await page.evaluate(() => { window.originalRead = FileReader.prototype.readAsDataURL; FileReader.prototype.readAsDataURL = function () {}; });
    const payload = { name: "fixture.jpg", mimeType: "image/jpeg", buffer: Buffer.from(photos[0].split(",")[1], "base64") };
    await file.setInputFiles(payload);
    await shot("11-upload-loading");
    await page.evaluate(() => { FileReader.prototype.readAsDataURL = window.originalRead; });
    await file.setInputFiles(payload);
    await slot.locator("input[type=text]").fill(characters[0]);
    await shot("12-upload-preview");
    const ready = saved.map((_, i) => ({ saved: true, name: characters[i] }));
    state("LOBBY", players(3, true), { you: { id: "1", slots: ready } });
    await shot("13-upload-locked");
    const table = (roster) => roster.filter((p) => p.id !== "1" || p.status !== "playing").map((p, i) => ({
      holderId: p.id, name: characters[i % characters.length], key: "card" + p.id,
      image: photos[i % photos.length],
    }));
    const round = (roster, turn, extra = {}) => state("ROUND", roster, { turn: { currentId: turn, order: roster.map((p) => p.id) }, table: table(roster), ...extra });
    const three = players(3, true);
    round(three, "1", { events: [{ id: 1, type: "roundStart", playerId: "1" }] });
    await shot("14-round-title", 180);
    await shot("15-table-three-your-turn", 3100);
    await page.locator(".zoombtn:visible").first().click();
    await shot("16-zoom");
    await close("#dlgZoom");
    round(players(2, true), "2");
    await shot("17-table-two");
    const six = players(6, true);
    six[1].status = "solved"; six[1].score = 6; six[1].lastPoints = 6; six[2].status = "out"; six[2].wrong = 3; six[3].online = false;
    round(six, "5");
    await shot("18-table-six-solutions");
    await page.locator("#screen-game").focus();
    round(large, "12");
    await shot("19-table-twelve-long-turn");
    const rail = page.locator("#table");
    await page.waitForFunction(() => document.querySelector("#table").scrollLeft > 0);
    if (width === 390) {
      await rail.focus();
      await page.keyboard.press("Home");
      await rail.evaluate((node) => { node.scrollLeft = node.scrollWidth; });
      await page.keyboard.press("ArrowLeft");
    } else {
      await click("#railPrev");
    }
    await page.waitForFunction(() => {
      const rail = document.querySelector("#table");
      return rail.scrollLeft < rail.scrollWidth - rail.clientWidth - 1;
    });
    await shot("19b-film-rail-browsing");
    round(three, "1", { guess: guess("1") });
    await shot("20-guess-guesser");
    round(three, "2", { guess: guess("2") });
    await shot("21-guess-voter");
    await click("#gActs button:first-child");
    round(three, "2", { guess: { ...guess("2"), yes: 1, myVote: true } });
    await shot("21b-vote-receipt");
    round(three, "1", { events: [{ id: 2, type: "react", playerId: "2", to: "1", value: "yes" }, { id: 3, type: "react", playerId: "3", to: "2", value: "no" }, { id: 4, type: "react", playerId: "2", to: "3", value: "maybe" }] });
    await shot("22-quick-answers", 260);
    const solved = three.map((player, i) => i === 0 ? { ...player, status: "solved", score: 3, lastPoints: 3 } : player);
    round(solved, "2", { log: "Mika guessed right! +3 points", events: [{ id: 5, type: "correct", playerId: "1", points: 3 }] });
    await shot("23-correct-confetti");
    await shot("23b-your-file-revealed", 1750);
    round(three, "1", { log: "Jules guessed wrong (1/3)", events: [{ id: 6, type: "wrong", playerId: "2", wrong: 1 }] });
    await shot("24-wrong");
    round(three, null, { roundDone: true });
    await shot("25-round-complete", 850);
    const scored = three.map((p, i) => ({ ...p, score: 9 - i * 2, hist: i ? [2, 2, 1] : [3, 3, 3] }));
    state("GAME_END", scored, { round: 3 });
    await shot("26-winner-suspense", 100);
    await page.locator("#winnerCard").waitFor();
    await shot("27-winner-reveal");
    await page.locator("#resultActions").waitFor();
    await shot("28-winner-and-standings");
    state("GAME_END", scored.map((p, i) => i === 1 ? { ...p, score: 9 } : p));
    await shot("29-results-tie");
    state("GAME_END", three);
    await shot("30-results-zero");
    await socket.close();
    await page.locator("#net").waitFor();
    await shot("31-reconnect", 80);
    await fs.writeFile(path.join(dir, "checks.json"), JSON.stringify({ measurements, offOrigin: [...offOrigin], errors }, null, 2));
    assert.deepEqual(errors, [], "page errors");
    assert.deepEqual([...offOrigin], [], "off-origin requests");
    for (const view of measurements) {
      assert.ok(view.scrollWidth <= view.width && !view.mainOverflow, view.state + " has horizontal viewport overflow");
      assert.equal(view.dockOverlapsTable, false, view.state + " has dock overlap");
      assert.deepEqual(view.smallControls, [], view.state + " has undersized buttons");
    }
    console.log(pass + " " + width + "x" + height + " " + measurements.length + " screenshots");
    await page.close();
  }
} finally {
  await browser?.close();
  await server.stop();
}
