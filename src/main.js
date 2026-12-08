import { DiscordSDK } from "@discord/embedded-app-sdk";
import "./style.css";
import { audio, sfx, music, measureSfx, sfxNames } from "./audio.js";
import { confetti, intro, flash, callout } from "./fx.js";

const $ = (id) => document.getElementById(id);
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
const NS = "http://www.w3.org/2000/svg";
function icon(id, cls) {
  const s = document.createElementNS(NS, "svg");
  if (cls) s.setAttribute("class", cls);
  s.setAttribute("aria-hidden", "true");
  const u = document.createElementNS(NS, "use");
  u.setAttribute("href", "#" + id);
  s.appendChild(u);
  return s;
}
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
function mark(node, symbol, text) {
  node.replaceChildren(icon(symbol), document.createTextNode(text));
  return node;
}
function scoreNode(tag, cls, points) { const node = el(tag, cls); score(node, points); return node; }
function score(node, points) {
  mark(node, "i-star", String(points));
  node.setAttribute("aria-label", `${points} ${points === 1 ? "point" : "points"}`);
}

const ACCENTS = Array.from({ length: 8 }, (_, i) => `var(--player-${i + 1})`);
// Reading a very large file into memory can crash a phone browser, so refuse it up front.
const MAX_PICK_BYTES = 25 * 1024 * 1024;
// The free hosting plan sleeps when nobody is playing and can take about a minute to wake.
const MAX_JOIN_TRIES = 20;
const MUSIC_BY_SCREEN = { menu: "menu", lobby: "lobby", game: "round", results: "results" };

const A = {
  sdk: null, user: null, token: null, instanceId: null, myId: null,
  ws: null, joined: false, fatal: false, retry: 0, retryTimer: 0,
  cur: null, prev: null, lastEv: null, screen: "loading",
  imgCache: new Map(), roster: new Map(), tiles: new Map(),
  slots: [], pending: [], pendingName: [], sending: new Set(), slotsBuilt: false,
  files: new Map(), railFocusId: null, dockSig: "", guessKey: "", guessActSig: "", resultsKey: "", armTimer: 0,
  epoch: null, confirmed: [], autoTried: [], resTimers: [], resIntervals: [],
};

// ---------- helpers ----------
const send = (o) => { if (A.ws && A.ws.readyState === 1) A.ws.send(JSON.stringify(o)); };
const accent = (s, id) => ACCENTS[Math.max(0, s.players.findIndex((p) => p.id === id)) % ACCENTS.length];
const nameOf = (s, id) => (s.players.find((p) => p.id === id) || { name: "Someone" }).name;
const announce = (t) => { const a = $("announcer"); a.textContent = ""; setTimeout(() => { a.textContent = t; }, 40); };

let toastTimer = 0;
function toast(msg, kind = "") {
  const t = $("toast");
  t.textContent = msg; t.className = "toast " + kind; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 4200);
}

function setAvatar(box, p) {
  const name = (p.name || "?").trim();
  if (box.dataset.key === name) return;
  box.dataset.key = name;
  box.textContent = Array.from(name)[0]?.toUpperCase() || "?";
  box.setAttribute("aria-hidden", "true");
}
function avatarEl(p, size = "") { const a = el("div", "avatar " + size); setAvatar(a, p); return a; }

function openDlg(id) { const d = $(id); if (!d.open) { d.showModal(); sfx.open(); } }
function closeDlg(d) { if (!d.open) return; d.classList.add("closing"); sfx.close(); setTimeout(() => { d.close(); d.classList.remove("closing"); }, 160); }

function armConfirm(btn, label, action) {
  const base = btn.textContent;
  btn.onclick = () => {
    if (btn.classList.contains("armed")) { clearTimeout(A.armTimer); btn.classList.remove("armed"); btn.textContent = base; action(); return; }
    btn.classList.add("armed"); btn.textContent = label;
    A.armTimer = setTimeout(() => { btn.classList.remove("armed"); btn.textContent = base; }, 3000);
  };
}

// ---------- screens ----------
function showScreen(name) {
  if (A.screen === name) return;
  A.screen = name;
  document.querySelectorAll(".screen").forEach((s) => s.classList.add("hidden"));
  const n = $("screen-" + name);
  n.classList.remove("hidden", "enter"); void n.offsetWidth; n.classList.add("enter");
  document.body.dataset.screen = name;
  $("hud").classList.toggle("hidden", name === "loading");
  $("dock").classList.toggle("hidden", name !== "game");
  $("roundLights").classList.toggle("hidden", name !== "game");
  $("roundLabel").classList.toggle("hidden", name !== "game");
  music.set(MUSIC_BY_SCREEN[name] || "off");
  window.scrollTo(0, 0);
  document.querySelector("main").scrollTop = 0;
  n.tabIndex = -1;
  n.focus({ preventScroll: true });
}

// ---------- menu ----------
function setMuteIcon() {
  const m = audio.state.muted;
  const b = $("muteBtn");
  b.replaceChildren(icon(m ? "i-mute" : "i-sound"));
  b.setAttribute("aria-pressed", String(m));
  b.setAttribute("aria-label", m ? "Unmute sound" : "Mute sound");
  $("muteChk").checked = m;
}

// ---------- uploads ----------
function resizeImage(file) {
  return new Promise((resolve, reject) => {
    const fail = () => reject(new Error("Could not open that picture. Try a JPG or PNG."));
    const reader = new FileReader();
    reader.onerror = fail;
    reader.onload = () => {
      const img = new Image();
      img.onerror = fail;
      img.onload = () => {
        if (!img.width || !img.height) return fail();
        const scale = Math.min(1, 640 / Math.max(img.width, img.height));
        const c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(img.width * scale)); c.height = Math.max(1, Math.round(img.height * scale));
        const g = c.getContext("2d");
        g.fillStyle = "#000"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL("image/jpeg", 0.82));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function setMsg(i, text, kind = "") { const m = A.slots[i].msg; m.textContent = text; m.className = "msg " + kind; }
function busy(i, on) { A.slots[i].busy.classList.toggle("hidden", !on); }
function saveLabel(i) { const f = A.slots[i]; f.save.textContent = f.card.classList.contains("locked") ? "Update" : "Lock it in"; }

function sendUpload(i, n) {
  const f = A.slots[i];
  A.sending.add(i); A.pendingName[i] = n; f.save.disabled = true; f.save.textContent = "Sending…"; setMsg(i, "");
  send({ type: "upload", slot: i, name: n, image: A.pending[i] });
  clearTimeout(f.timer);
  f.timer = setTimeout(() => {
    if (!A.sending.has(i)) return;
    A.sending.delete(i); f.save.disabled = false; saveLabel(i); setMsg(i, "No answer from the server. Try again.", "bad"); sfx.deny();
  }, 8000);
}

// the server confirmed the upload
function onUploaded(i) {
  const f = A.slots[i];
  if (!f || !A.sending.has(i)) return;
  A.sending.delete(i); clearTimeout(f.timer);
  A.confirmed[i] = A.pendingName[i]; A.autoTried[i] = false;
  f.save.disabled = false;
  f.card.classList.remove("thud"); void f.card.offsetWidth; f.card.classList.add("thud");
  setMsg(i, "Locked in", "ok"); sfx.save(); announce(`Card ${i + 1} locked in`);
}

function buildSlots(count) {
  if (A.slotsBuilt) return;
  A.slotsBuilt = true;
  for (let i = 0; i < count; i++) {
    const card = el("article", "frame");
    card.appendChild(el("div", "ticket", `Round ${i + 1}`));
    const drop = el("label", "drop");
    const file = document.createElement("input");
    file.type = "file"; file.accept = "image/*"; file.className = "sr-only";
    file.setAttribute("aria-label", `Choose a picture for round ${i + 1}`);
    const img = document.createElement("img"); img.alt = ""; img.className = "hidden";
    const ph = el("div", "ph"); ph.append(icon("i-camera"), el("span", "", "Add a picture"), el("small", "", "tap or drop one here"));
    const bz = el("div", "busy hidden"); bz.appendChild(el("span", "spinner"));
    drop.append(file, img, ph, bz, mark(el("div", "lockstamp"), "i-check", "Locked"));

    const name = document.createElement("input");
    name.type = "text"; name.className = "caption-in"; name.maxLength = 30; name.placeholder = "Who is it?";
    name.setAttribute("aria-label", `Character name for round ${i + 1}`);
    const save = el("button", "btn", "Lock it in"); save.type = "button";
    const msg = el("p", "msg"); msg.setAttribute("role", "status");
    card.append(drop, name, save, msg);
    $("slots").appendChild(card);
    A.slots[i] = { card, drop, file, img, ph, busy: bz, name, save, msg, timer: 0 };

    const handle = async (f) => {
      setMsg(i, "");
      if (!f) return;
      if (f.type && !f.type.startsWith("image/")) return setMsg(i, "That is not a picture.", "bad");
      if (f.size > MAX_PICK_BYTES) { sfx.deny(); return setMsg(i, "That picture is too big. Please pick one under 25 MB.", "bad"); }
      busy(i, true);
      try {
        A.pending[i] = await resizeImage(f);
        img.src = A.pending[i]; img.classList.remove("hidden"); ph.classList.add("hidden"); card.classList.add("has-pic");
      } catch (e) { setMsg(i, e.message, "bad"); sfx.deny(); }
      busy(i, false);
    };
    file.onchange = () => { const picked = file.files && file.files[0]; file.value = ""; handle(picked); };
    drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("over"); });
    drop.addEventListener("dragleave", () => drop.classList.remove("over"));
    drop.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("over"); handle(e.dataTransfer.files[0]); });
    name.addEventListener("keydown", (e) => { if (e.key === "Enter") save.click(); });

    save.onclick = () => {
      const n = name.value.trim();
      if (!A.pending[i] && !card.classList.contains("locked")) { sfx.deny(); return setMsg(i, "Pick a picture first.", "bad"); }
      if (!A.pending[i]) { sfx.deny(); return setMsg(i, "Choose the picture again to update this card.", "bad"); }
      if (!n) { sfx.deny(); name.focus(); return setMsg(i, "Write who it is.", "bad"); }
      if (!A.ws || A.ws.readyState !== 1) { sfx.deny(); return setMsg(i, "Not connected right now.", "bad"); }
      sendUpload(i, n);
    };
  }
}

function updateSlots(s) {
  s.you.slots.forEach((sl, i) => {
    const f = A.slots[i]; if (!f) return;
    f.card.classList.toggle("locked", sl.saved);
    if (sl.saved && !f.name.value) f.name.value = sl.name;
    if (!f.card.classList.contains("has-pic") && sl.saved) { f.ph.querySelector("span").textContent = "Picture locked in"; f.ph.querySelector("small").textContent = ""; }
    // The server forgets your cards if you were disconnected in the lobby. We still have the picture: send it again.
    if (!sl.saved && A.confirmed[i] && A.pending[i] && !A.sending.has(i) && !A.autoTried[i]) {
      A.autoTried[i] = true; sendUpload(i, A.confirmed[i]); return;
    }
    if (!A.sending.has(i)) { f.save.disabled = false; saveLabel(i); }
  });
}

function resetSlots() {
  A.sending.clear();
  A.slots.forEach((f, i) => {
    clearTimeout(f.timer);
    A.pending[i] = null; A.pendingName[i] = ""; A.confirmed[i] = null; A.autoTried[i] = false;
    f.file.value = ""; f.img.removeAttribute("src"); f.img.classList.add("hidden");
    f.ph.classList.remove("hidden"); f.ph.querySelector("span").textContent = "Add a picture"; f.ph.querySelector("small").textContent = "tap or drop one here";
    f.card.classList.remove("has-pic", "locked", "thud"); f.name.value = ""; f.save.disabled = false; f.save.textContent = "Lock it in"; setMsg(i, "");
  });
}

// ---------- lobby ----------
const isAllReady = (s) => s.players.length >= s.minPlayers && s.players.every((p) => p.uploaded >= s.cardsPerPlayer);

function renderLobby(s) {
  const ul = $("roster");
  const seen = new Set();
  s.players.forEach((p, i) => {
    let li = A.roster.get(p.id);
    if (!li) {
      li = el("li", "pass");
      li.append(el("div", "avatar lg"), el("div", "who"), el("div", "ready", "Ready"));
      const who = li.querySelector(".who");
      who.append(el("div", "pname"), el("div", "role"), el("div", "bulbs"));
      A.roster.set(p.id, li);
    }
    li.style.setProperty("--player-accent", accent(s, p.id));
    setAvatar(li.querySelector(".avatar"), p);
    li.querySelector(".pname").textContent = p.id === A.myId ? `${p.name} (you)` : p.name;
    const role = li.querySelector(".role");
    role.replaceChildren();
    if (p.id === s.hostId) { role.append(icon("i-crown"), document.createTextNode("HOST")); }
    const bulbs = li.querySelector(".bulbs");
    if (bulbs.children.length !== s.cardsPerPlayer) { bulbs.replaceChildren(); for (let k = 0; k < s.cardsPerPlayer; k++) bulbs.appendChild(el("i")); }
    [...bulbs.children].forEach((b, k) => b.classList.toggle("on", k < p.uploaded));
    li.classList.toggle("ready-on", p.uploaded >= s.cardsPerPlayer);
    li.classList.toggle("offline", !p.online);
    li.querySelector(".ready").textContent = p.online ? "Ready" : "Offline";
    li.setAttribute("aria-label", `${p.name}, ${p.uploaded} of ${s.cardsPerPlayer} cards ready`);
    if (ul.children[i] !== li) ul.insertBefore(li, ul.children[i] || null);
    seen.add(p.id);
  });
  for (const [id, li] of A.roster) if (!seen.has(id)) { li.remove(); A.roster.delete(id); }
  $("castCount").textContent = String(s.players.length);

  const g = $("ghosts");
  g.replaceChildren();
  for (let k = s.players.length; k < s.minPlayers; k++) {
    const gp = el("div", "ghost-pass"); gp.append(el("i"), el("span", "", "Waiting for a challenger…")); g.appendChild(gp);
  }

  buildSlots(s.cardsPerPlayer);
  updateSlots(s);
  $("cardCount").textContent = `${s.you.slots.filter((slot) => slot.saved).length}/${s.cardsPerPlayer} ready`;

  const isHost = s.hostId === A.myId, ready = isAllReady(s);
  const btn = $("startBtn");
  btn.classList.toggle("hidden", !isHost);
  btn.disabled = !ready;
  const hint = $("startHint");
  hint.classList.toggle("go", ready);
  if (s.players.length < s.minPlayers) hint.textContent = `Waiting for more players (need ${s.minPlayers}).`;
  else if (!ready) {
    const waiting = s.players.filter((p) => p.uploaded < s.cardsPerPlayer).map((p) => p.name);
    hint.textContent = `Waiting for ${waiting.slice(0, 3).join(", ")}${waiting.length > 3 ? " and others" : ""} to lock in all cards.`;
  } else hint.textContent = isHost ? "Everyone is ready. Raise the curtain!" : "Everyone is ready. Waiting for the host to start.";
}

// ---------- game table ----------
function buildTile() {
  const root = el("article", "polaroid");
  const peg = el("div", "peg");
  const av = el("div", "avatar sm"), who = el("div", "who"), nm = el("div", "pname"), sc = el("div", "pscore");
  who.append(nm, sc);
  const lives = el("div", "lives"); lives.setAttribute("role", "img");
  for (let i = 0; i < 3; i++) lives.appendChild(icon("i-eye", "life"));
  peg.append(av, who, lives);
  const photo = el("div", "photo");
  const img = document.createElement("img"); img.className = "hidden"; img.alt = "";
  const wait = el("div", "dealph hidden");
  const censor = el("div", "censor"); censor.append(icon("i-eye-closed"), el("span", "", "No peeking!"));
  const zoom = el("button", "zoombtn"); zoom.type = "button"; zoom.hidden = true; zoom.append(icon("i-zoom"));
  const stamp = el("div", "stamp");
  photo.append(img, wait, censor, zoom, stamp);
  const cap = el("div", "caption"), bubbles = el("div", "bubbles");
  root.append(peg, photo, cap, bubbles);
  return { root, av, nm, sc, lives, img, wait, zoom, stamp, cap, bubbles, c: {} };
}

function updateTile(t, p, s, idx) {
  const mine = p.id === A.myId;
  const cur = s.turn ? s.turn.currentId : null;
  const entry = s.table.find((x) => x.holderId === p.id);
  const src = entry ? A.imgCache.get(entry.key) : null;
  const r = t.root;
  r.dataset.player = p.id;
  r.style.setProperty("--player-accent", accent(s, p.id));
  r.style.setProperty("--i", idx);
  setAvatar(t.av, p);
  const displayName = mine ? `${p.name} (you)` : p.name;
  if (p.id === s.hostId) mark(t.nm, "i-crown", displayName);
  else t.nm.textContent = displayName;
  if (t.c.score !== p.score) {
    score(t.sc, p.score);
    t.c.score = p.score;
  }
  [...t.lives.querySelectorAll("use")].forEach((u, i) => {
    const closed = i < p.wrong;
    u.setAttribute("href", closed ? "#i-eye-closed" : "#i-eye");
    u.parentNode.classList.toggle("closed", closed);
  });
  t.lives.setAttribute("aria-label", `${3 - p.wrong} of 3 lives left`);

  r.classList.toggle("mine", mine);
  const asking = p.id === cur && !s.roundDone;
  r.classList.toggle("asking", asking);
  if (asking) r.setAttribute("aria-current", "true"); else r.removeAttribute("aria-current");
  r.classList.toggle("solved", p.status === "solved");
  r.classList.toggle("out", p.status === "out");
  r.classList.toggle("offline", !p.online);
  t.stamp.textContent = p.status === "solved" ? `Got it +${p.lastPoints}` : p.status === "out" ? "Out" : !p.online ? "Offline" : "";

  if (t.c.src !== src) { t.c.src = src; if (src) t.img.src = src; else t.img.removeAttribute("src"); }
  t.img.classList.toggle("hidden", !src);
  t.zoom.hidden = !src;
  t.wait.classList.toggle("hidden", !(!src && !mine));
  const censored = mine && !src;
  if (t.c.censored && !censored) { r.classList.add("revealed"); sfx.reveal(); announce("Your card is revealed"); }
  if (censored) r.classList.remove("revealed");
  t.c.censored = censored;
  t.cap.textContent = entry ? entry.name : mine ? "Hidden from you" : "Waiting for picture";
  if (entry && src) {
    t.img.alt = entry.name;
    t.zoom.setAttribute("aria-label", `Enlarge picture of ${entry.name}`);
    t.zoom.onclick = () => zoomIn(src, entry.name);
  } else {
    t.img.alt = "";
    t.zoom.onclick = null;
  }
}

function zoomIn(src, name) { $("zoomImg").src = src; $("zoomImg").alt = name; $("zoomCap").textContent = name; openDlg("dlgZoom"); }

function renderFile(prefix, player, label, s) {
  const file = $(prefix + "File");
  file.hidden = !player;
  if (!player) {
    clearFile(prefix);
    return;
  }
  const entry = s.table.find((item) => item.holderId === player.id);
  const src = entry && A.imgCache.get(entry.key);
  const mine = player.id === A.myId;
  const image = $(prefix + "Image");
  const zoom = $(prefix + "Zoom");
  const stamp = $(prefix + "Stamp");
  const key = JSON.stringify([s.epoch, s.round, player.id, entry?.key, Boolean(src)]);
  const verdict = player.status === "solved" ? `Solved +${player.lastPoints}` :
    player.status === "out" ? "Out of guesses" : !player.online ? "Offline" : "";

  file.dataset.player = player.id;
  file.toggleAttribute("data-personal", mine);
  file.toggleAttribute("data-active", Boolean(!s.roundDone && player.id === s.turn?.currentId));
  file.dataset.picture = src ? "visible" : mine ? "hidden" : "pending";
  file.dataset.status = player.status;
  $(prefix + "Label").textContent = label;
  $(prefix + "Player").textContent = mine ? `${player.name} (you)` : player.name;
  $(prefix + "Caption").textContent = src ? entry.name : mine ? "Hidden from you" : "Waiting for picture";
  const lives = $(prefix + "Lives");
  if (lives.dataset.wrong !== String(player.wrong)) {
    lives.dataset.wrong = String(player.wrong);
    lives.setAttribute("aria-label", `${3 - player.wrong} of 3 guesses left`);
    lives.replaceChildren(...Array.from({ length: 3 }, (_, i) =>
      i < player.wrong ? icon("i-eye-closed", "spent") : icon("i-eye")));
  }
  const points = $(prefix + "Score");
  if (points.dataset.points !== String(player.score)) {
    points.dataset.points = String(player.score);
    score(points, player.score);
  }
  if (stamp.textContent !== verdict) stamp.textContent = verdict;
  stamp.classList.toggle("hidden", !verdict);

  if (A.files.get(prefix) !== key) {
    if (src) image.src = src; else image.removeAttribute("src");
    image.alt = src ? entry.name : "";
    image.classList.toggle("hidden", !src);
    zoom.hidden = !src;
    zoom.onclick = src ? () => zoomIn(src, entry.name) : null;
    if (src) zoom.setAttribute("aria-label", `Enlarge picture of ${entry.name}`);
    $(prefix + "Reactions").replaceChildren();
    if (!reduceMotion) {
      file.classList.remove("file-in");
      void file.offsetWidth;
      file.classList.add("file-in");
    }
    A.files.set(prefix, key);
  }
}

function clearFile(prefix) {
  $(prefix + "Image").removeAttribute("src");
  $(prefix + "Image").alt = "";
  $(prefix + "Zoom").onclick = null;
  $(prefix + "Reactions").replaceChildren();
  A.files.delete(prefix);
}

function renderCaseDesk(s) {
  const activeId = s.guess?.guesserId || s.turn?.currentId;
  const me = s.players.find((p) => p.id === A.myId);
  const active = s.players.find((p) => p.id === activeId) || me;
  const companion = active === me
    ? s.players.find((p) => p !== active && s.table.some((item) => item.holderId === p.id))
    : me;
  const activeLabel = active === me ? (activeId ? "Your turn" : "Your file") : "Active file";
  renderFile("active", active, activeLabel, s);
  renderFile("companion", companion, companion === me ? "Your file" : "Open file", s);

  if (activeId === A.railFocusId) return;
  A.railFocusId = activeId;
  const activeTile = A.tiles.get(activeId)?.root;
  if (!activeTile) return;
  const rail = $("table");
  if ($("screen-game").querySelector(".table-wrap").contains(document.activeElement)) return;
  const { left, right } = activeTile.getBoundingClientRect();
  const railBox = rail.getBoundingClientRect();
  if (left < railBox.left || right > railBox.right) {
    rail.scrollBy({ left: left - railBox.left, behavior: "instant" });
  }
}

function updateRailNavigation() {
  const rail = $("table");
  if (!rail.clientWidth) return;
  const limit = rail.scrollWidth - rail.clientWidth;
  $("railNav").hidden = limit < 2;
  $("railPrev").setAttribute("aria-disabled", String(rail.scrollLeft < 2));
  $("railNext").setAttribute("aria-disabled", String(rail.scrollLeft >= limit - 2));
}

function renderGame(s) {
  $("screen-game").dataset.count = String(s.players.length);
  const table = $("table");
  $("railCount").textContent = `${s.players.length} ${s.players.length === 1 ? "player" : "players"}`;
  $("roundLabel").textContent = `Round ${s.round}/${s.totalRounds}`;
  const ordered = [...s.players].sort((a, b) => (a.id === A.myId ? -1 : b.id === A.myId ? 1 : 0));
  const seen = new Set();
  ordered.forEach((p, i) => {
    let t = A.tiles.get(p.id);
    if (!t) { t = buildTile(); A.tiles.set(p.id, t); }
    updateTile(t, p, s, i);
    if (table.children[i] !== t.root) table.insertBefore(t.root, table.children[i] || null);
    seen.add(p.id);
  });
  for (const [id, t] of A.tiles) if (!seen.has(id)) { t.root.remove(); A.tiles.delete(id); }

  const lights = $("roundLights");
  if (lights.children.length !== s.totalRounds) { lights.replaceChildren(); for (let i = 0; i < s.totalRounds; i++) lights.appendChild(el("i", "bulb")); }
  [...lights.children].forEach((b, i) => { b.classList.toggle("on", i < s.round); b.classList.toggle("now", i === s.round - 1); });
  lights.setAttribute("aria-label", `Round ${s.round} of ${s.totalRounds}`);
  updateRailNavigation();
  renderCaseDesk(s);
  renderDock(s);
}

function showBubble(playerId, kind) {
  const active = $("activeFile");
  const target = active.dataset.player === playerId ? $("activeReactions") : A.tiles.get(playerId)?.bubbles;
  if (!target) return;
  const label = kind === "yes" ? "Yes" : kind === "no" ? "No" : "Maybe";
  const bubble = el("div", "bubble " + kind, label);
  target.appendChild(bubble);
  while (target.children.length > 3) target.firstElementChild.remove();
  setTimeout(() => bubble.remove(), 1800);
}

function renderDock(s) {
  const me = s.players.find((p) => p.id === A.myId);
  const isHost = s.hostId === A.myId;
  const cur = s.turn ? s.turn.currentId : null;
  const recent = $("dockRecent");
  recent.textContent = (s.log || "").replace(/^[\u2705\u274c]\s*/u, "");
  recent.hidden = !recent.textContent;
  const sig = [s.round, s.roundDone, cur, me && me.status, isHost, !!s.guess, s.players.length, s.round >= s.totalRounds].join("|");
  $("dock").classList.toggle("mine", cur === A.myId && !s.roundDone && !s.guess);
  if (sig === A.dockSig) return;
  A.dockSig = sig;
  // The dock tells you what to do next. When that changes, show the change.
  const bar = $("dock").firstElementChild;
  if (bar && !reduceMotion) { bar.classList.remove("swap"); void bar.offsetWidth; bar.classList.add("swap"); }
  const acts = $("dockActions");
  const refocus = acts.contains(document.activeElement);
  acts.replaceChildren();
  const T = (t, sub) => { $("dockTitle").textContent = t; $("dockSub").textContent = sub || ""; };
  const btn = (label, cls, fn) => { const b = el("button", "btn " + cls, label); b.type = "button"; b.onclick = fn; acts.appendChild(b); return b; };

  if (s.guess) { T("Voting…", "Everyone is judging the guess."); }
  else if (s.roundDone) {
    T("Round complete!", isHost ? "Ready when you are." : "Waiting for the host to continue.");
    if (isHost) btn(s.round >= s.totalRounds ? "Final results" : "Next round", "primary", () => send({ type: "nextRound" }));
  } else if (cur === A.myId) {
    T("Your turn!", "Ask a yes/no question out loud, then guess or pass.");
    btn("I know it!", "primary", () => send({ type: "guessStart" }));
    mark(btn("Pass", "ghost", () => send({ type: "pass" })), "i-arrow", "Pass");
  } else if (cur) {
    T(`${nameOf(s, cur)}'s turn`, "Answer their questions out loud, or tap a quick answer:");
    ["yes", "no", "maybe"].forEach((v) => btn(v[0].toUpperCase() + v.slice(1), v === "yes" ? "good" : v === "no" ? "bad" : "", () => send({ type: "react", value: v })));
    if (isHost) btn("Skip turn", "ghost", () => send({ type: "pass" }));
  } else if (me && me.status === "solved") T("You got it!", `+${me.lastPoints} points. Watch the others.`);
  else if (me && me.status === "out") T("You are out", "Three wrong guesses. See you next round!");
  else T("Waiting…", "");
  if (isHost && !s.guess) {
    const b = btn("Back to lobby", "ghost small", () => {}); armConfirm(b, "Sure? Deletes pictures", () => send({ type: "reset" }));
  }
  if (refocus && !s.guess) acts.querySelector("button")?.focus({ preventScroll: true });
}

// ---------- guess stage ----------
function renderGuess(s) {
  const dlg = $("dlgGuess");
  if (!s.guess) {
    if (dlg.open) {
      dlg.close();
      if (document.activeElement === document.body) $("dockActions").querySelector("button")?.focus({ preventScroll: true });
    }
    if (A.guessKey) $("guessBody").replaceChildren();
    A.guessKey = ""; A.guessActSig = "";
    return;
  }
  const g = s.guess, gp = s.players.find((p) => p.id === g.guesserId), iAm = g.guesserId === A.myId;
  if (A.guessKey !== g.guesserId) {
    A.guessKey = g.guesserId; A.guessActSig = "";
    const body = $("guessBody"); body.replaceChildren();
    const stage = el("div", "gstage");
    const left = el("div", "gphoto");
    const pol = el("article", "polaroid" + (iAm ? " mine" : ""));
    pol.style.setProperty("--player-accent", accent(s, gp.id));
    const photo = el("div", "photo");
    const entry = s.table.find((x) => x.holderId === g.guesserId), src = entry ? A.imgCache.get(entry.key) : null;
    if (!iAm && src) { const img = document.createElement("img"); img.alt = entry.name; img.src = src; photo.appendChild(img); }
    else {
      const seal = el("div", "censor");
      seal.append(icon("i-eye-closed"), el("span", "ink-stamp", iAm ? "Classified" : "Waiting for picture"));
      photo.appendChild(seal);
      pol.classList.add("mine");
    }
    pol.append(photo);
    left.appendChild(pol);
    const info = el("div", "ginfo");
    info.style.setProperty("--player-accent", accent(s, gp.id));
    const h = el("h2", "gtitle", iAm ? "Your guess!" : `${gp.name} is guessing!`); h.id = "gTitle";
    info.append(h);
    if (iAm) {
      const eq = el("div", "eq"); eq.setAttribute("aria-hidden", "true"); eq.append(icon("i-mic"));
      info.append(eq, el("p", "gsub gprompt", "Say your guess out loud."));
    } else {
      info.append(el("p", "gsub", "Correct answer"), el("div", "gname", entry ? entry.name : "?"));
    }
    const dots = el("div", "dots"); dots.id = "gDots"; dots.setAttribute("role", "img");
    const vi = el("p", "gsub"); vi.id = "gVotes"; vi.setAttribute("role", "status"); vi.tabIndex = -1;
    const acts = el("div", "gactions"); acts.id = "gActs";
    info.append(dots, vi, acts);
    stage.append(left, info); body.appendChild(stage);
  }
  if (!dlg.open) dlg.showModal();
  const dots = $("gDots");
  const tallyLabel = `${g.yes} correct, ${g.no} wrong, ${g.needed} voters`;
  if (dots.getAttribute("aria-label") !== tallyLabel) {
    dots.replaceChildren();
    for (let i = 0; i < g.needed; i++) dots.appendChild(el("i", i < g.yes ? "y" : i < g.yes + g.no ? "n" : ""));
    dots.setAttribute("aria-label", tallyLabel);
  }
  const votes = $("gVotes");
  const tally = `${g.yes + g.no} of ${g.needed} votes in.`;
  const receipt = !iAm && g.myVote !== null ? `You voted ${g.myVote ? "Correct" : "Wrong"}. ` : "";
  if (votes.textContent !== receipt + tally) votes.textContent = receipt + tally;
  const sig = `${iAm}|${g.myVote}`;
  if (sig !== A.guessActSig) {
    A.guessActSig = sig;
    const acts = $("gActs"); acts.replaceChildren();
    const b = (label, cls, fn, dis) => { const x = el("button", "btn " + cls, label); x.type = "button"; x.onclick = fn; x.disabled = !!dis; acts.appendChild(x); return x; };
    if (iAm) b("Cancel guess", "ghost", () => send({ type: "guessCancel" }));
    else {
      mark(b("Correct", "good", () => send({ type: "vote", value: true }), g.myVote !== null), "i-check", "Correct");
      mark(b("Wrong", "bad", () => send({ type: "vote", value: false }), g.myVote !== null), "i-cross", "Wrong");
    }
    (acts.querySelector("button:not(:disabled)") || votes).focus({ preventScroll: true });
  }
}

// ---------- results: the winner ceremony ----------
function clearResTimers() {
  A.resTimers.forEach(clearTimeout); A.resTimers = [];
  A.resIntervals.forEach(clearInterval); A.resIntervals = [];
}
const later = (ms, fn) => { A.resTimers.push(setTimeout(fn, ms)); };

function countUp(node, to) {
  if (to <= 0 || reduceMotion) { score(node, to); return; }
  let n = 0;
  score(node, n);
  const step = Math.max(1, Math.ceil(to / 6));
  const iv = setInterval(() => {
    n = Math.min(to, n + step); score(node, n); sfx.tick();
    if (n >= to) clearInterval(iv);
  }, 65);
  A.resIntervals.push(iv);
}

function showResultsFinal() { // everything visible at once (used for "Skip", reconnects and reduced motion)
  clearResTimers();
  $("suspense").classList.add("hidden");
  const card = $("winnerCard");
  if (card.dataset.has === "1") { card.classList.remove("hidden"); card.classList.add("in"); $("winStage").classList.add("revealed"); }
  document.querySelectorAll("#podium .pod").forEach((p) => p.classList.remove("pre"));
  ["boardTitle", "standings", "resultActions"].forEach((id) => $(id).classList.remove("pre"));
  $("skipBtn").classList.add("hidden");
  if (card.dataset.has === "1") score($("winScore"), Number(card.dataset.top));
}

function renderResultActions(s) {
  const sig = s.hostId + "|" + (s.hostId === A.myId);
  if (A.resultsHost === sig) return;
  A.resultsHost = sig;
  const ra = $("resultActions"); ra.replaceChildren();
  if (s.hostId === A.myId) {
    const b = el("button", "btn primary huge", "Play again"); b.type = "button"; b.onclick = () => send({ type: "reset" }); ra.appendChild(b);
    ra.appendChild(el("p", "menu-note", "Back to the lobby. Everyone uploads 3 new cards."));
  } else ra.appendChild(el("p", "menu-note", "Waiting for the host to start another game…"));
}

function renderResults(s, fresh) {
  const sorted = [...s.players].sort((a, b) => b.score - a.score);
  const key = JSON.stringify(sorted.map((p) => [p.id, p.score, p.hist]));
  if (key === A.resultsKey) { renderResultActions(s); return; }
  A.resultsKey = key;
  clearResTimers();

  const n = s.players.length, top = sorted[0] ? sorted[0].score : 0;
  const winners = top > 0 ? sorted.filter((p) => p.score === top) : [];
  const rankOf = (p) => sorted.findIndex((q) => q.score === p.score) + 1; // ties share a rank
  const tags = (p) => {
    const t = [];
    if (p.hist.length && p.hist.every((h) => h > 0)) t.push("Perfect game");
    const first = p.hist.filter((h) => h === n && n > 1).length;
    if (first) t.push(`First to guess ×${first}`);
    return t;
  };
  const chips = (p, cls) => { const box = el("div", cls); p.hist.forEach((h, r) => box.appendChild(el("b", h ? "got" : "", `R${r + 1} ${h ? "+" + h : "–"}`))); return box; };

  // winner card
  const card = $("winnerCard");
  card.classList.remove("in");
  card.dataset.has = winners.length ? "1" : "0"; card.dataset.top = String(top);
  // The champion's portrait has to be their own colour. Without this it fell back to
  // the default accent, so the winner card showed a different colour from the podium
  // and the standings directly below it.
  $("winAvatars").replaceChildren(...winners.map((p) => {
    const a = avatarEl(p, "xl");
    a.style.setProperty("--player-accent", accent(s, p.id));
    return a;
  }));
  $("winAvatars").classList.toggle("many", winners.length > 1);
  $("winKicker").textContent = winners.length > 1 ? "Co-champions" : "Champion";
  $("winName").textContent = winners.map((p) => p.name).join(" & ");
  score($("winScore"), top);
  const wc = $("winChips"); wc.replaceChildren();
  if (winners.length === 1) { wc.appendChild(chips(winners[0], "chips")); tags(winners[0]).forEach((t) => wc.appendChild(el("span", "tag", t))); }

  // podium (top 3)
  const pod = $("podium"); pod.replaceChildren();
  [1, 0, 2].filter((i) => sorted[i]).forEach((i) => {
    const p = sorted[i];
    const d = el("div", `pod p${i + 1} m${Math.min(rankOf(p), 3)} pre`); d.dataset.rank = String(i + 1); d.style.setProperty("--player-accent", accent(s, p.id));
    if (winners.includes(p)) d.appendChild(icon("i-crown", "crown"));
    const step = el("div", "step"); step.append(el("div", "rank", String(rankOf(p))), scoreNode("div", "pts", p.score));
    d.append(avatarEl(p, "lg"), el("div", "pname", p.name), step);
    pod.appendChild(d);
  });

  // full standings
  const ol = $("standings"); ol.replaceChildren();
  sorted.forEach((p) => {
    const li = el("li"); li.style.setProperty("--player-accent", accent(s, p.id));
    if (p.id === A.myId) li.classList.add("me");
    const who = el("div", "nm"); who.append(el("span", "", p.id === A.myId ? `${p.name} (you)` : p.name));
    tags(p).forEach((t) => who.appendChild(el("span", "tag", t)));
    li.append(el("span", "pos", String(rankOf(p))), who, chips(p, "chips"), scoreNode("span", "tot", p.score));
    ol.appendChild(li);
  });

  A.resultsHost = ""; renderResultActions(s);

  // ---- the show ----
  const stage = $("winStage");
  stage.classList.remove("revealed");
  const pods = [...document.querySelectorAll("#podium .pod")];
  if (!winners.length) { // nobody scored
    $("suspense").textContent = "Nobody scored. Rematch?"; $("suspense").classList.remove("hidden"); card.classList.add("hidden");
    showResultsFinal(); $("suspense").classList.remove("hidden");
    if (fresh) { sfx.roundEnd(); announce("Game over. Nobody scored."); }
    return;
  }
  $("suspense").textContent = "And the winner is…";
  const winText = `${winners.map((p) => p.name).join(" and ")} ${winners.length > 1 ? "win" : "wins"} with ${top} ${top === 1 ? "point" : "points"}`;
  if (!fresh || reduceMotion) {
    showResultsFinal();
    if (fresh) { sfx.win(); announce(winText); }
    return;
  }
  card.classList.add("hidden"); $("suspense").classList.remove("hidden");
  pods.forEach((p) => p.classList.add("pre"));
  ["boardTitle", "standings", "resultActions"].forEach((id) => $(id).classList.add("pre"));
  $("skipBtn").classList.remove("hidden");
  sfx.drumroll();
  later(820, () => {
    $("suspense").classList.add("hidden");
    card.classList.remove("hidden"); card.classList.remove("in"); void card.offsetWidth; card.classList.add("in");
    stage.classList.add("revealed");
    sfx.win(); confetti(850, 64, "gold", true);
    countUp($("winScore"), top);
    announce(winText);
  });
  const order = [...pods].sort((a, b) => Number(b.dataset.rank) - Number(a.dataset.rank)); // 3rd, 2nd, 1st
  order.forEach((p, i) => later(1040 + i * 105, () => { p.classList.remove("pre"); sfx.thud(Number(p.dataset.rank)); }));
  later(1130 + order.length * 105, () => {
    ["boardTitle", "standings", "resultActions"].forEach((id) => $(id).classList.remove("pre"));
    $("skipBtn").classList.add("hidden");
  });
}

// ---------- sounds and animations from game events ----------
function playEvent(e, s) {
  const name = e.playerId ? nameOf(s, e.playerId) : "";
  const mine = e.playerId === A.myId;
  if (e.type === "roundStart") {
    intro(`Round ${s.round}`, mine ? "You ask first!" : `${name} asks first`);
    sfx.intro();
    announce(`Round ${s.round}. ${mine ? "You ask first" : name + " asks first"}.`);
    const n = s.players.length, table = $("table");
    table.classList.add("dealing");
    setTimeout(() => sfx.deal(n), 150);
    setTimeout(() => table.classList.remove("dealing"), 520);
    if (mine) setTimeout(() => sfx.yourTurn(), 520);
  } else if (e.type === "turn") {
    if (mine) { sfx.yourTurn(); announce("It is your turn"); } else { sfx.turn(); announce(`${name}'s turn`); }
  } else if (e.type === "react") {
    showBubble(e.to, e.value); sfx.react(e.value); announce(`${name} says ${e.value}`);
  } else if (e.type === "correct") {
    sfx.correct(); flash("good"); confetti(520, 22, "party", true); callout("Got it!", `${name}  +${e.points}`, "good"); announce(`${name} guessed right and scored ${e.points}`);
  } else if (e.type === "wrong") {
    sfx.wrong(); flash("bad"); callout("Nope!", `${name}  ${e.wrong}/3`, "bad"); announce(`${name} guessed wrong`);
    const t = A.tiles.get(e.playerId); if (t && !reduceMotion) { t.root.classList.remove("shake"); void t.root.offsetWidth; t.root.classList.add("shake"); setTimeout(() => t.root.classList.remove("shake"), 500); }
  } else if (e.type === "out") {
    setTimeout(() => sfx.out(), 500); announce(`${name} is out for this round`);
  }
}

function handleEffects(s) {
  const p = A.prev;
  if (p) {
    if (s.phase === "LOBBY" && p.phase === "LOBBY") {
      if (s.players.length > p.players.length) sfx.join(); else if (s.players.length < p.players.length) sfx.leave();
      if (isAllReady(s) && !isAllReady(p)) sfx.allReady();
    }
    if (s.guess && !p.guess) sfx.guess();
    if (s.guess && p.guess && s.guess.yes + s.guess.no > p.guess.yes + p.guess.no) { if (s.guess.yes > p.guess.yes) sfx.voteYes(); else sfx.voteNo(); }
    if (s.roundDone && !p.roundDone) { sfx.roundEnd(); announce("Round complete"); }
  }
  const maxId = s.events.reduce((m, e) => Math.max(m, e.id), 0);
  if (A.lastEv === null) { A.lastEv = maxId; return; } // never replay old events
  for (const e of s.events) if (e.id > A.lastEv) { A.lastEv = e.id; playEvent(e, s); }
}

// ---------- state from the server ----------
function onState(s) {
  if (!A.joined) {
    clearTimeout(toastTimer);
    $("toast").hidden = true;
  }
  A.joined = true; A.retry = 0; A.fatal = false;
  $("net").classList.add("hidden"); $("net").classList.remove("static");
  A.cur = s;
  if (A.epoch !== s.epoch) { A.epoch = s.epoch; A.lastEv = null; A.imgCache.clear(); } // a new room (or a restarted server)
  for (const t of s.table) if (t.image) A.imgCache.set(t.key, t.image);
  const keys = new Set(s.table.map((t) => t.key));
  for (const k of [...A.imgCache.keys()]) if (!keys.has(k)) A.imgCache.delete(k);

  const changedRound = A.prev && (A.prev.epoch !== s.epoch || A.prev.round !== s.round || A.prev.phase !== s.phase);
  if (changedRound) {
    const zoom = $("dlgZoom");
    if (zoom.open) zoom.close();
    $("zoomImg").removeAttribute("src");
    if (s.phase !== "ROUND") {
      $("table").replaceChildren();
      A.tiles.clear();
      A.railFocusId = null;
      clearFile("active");
      clearFile("companion");
    }
  }
  const screen = s.phase === "LOBBY" ? "lobby" : s.phase === "ROUND" ? "game" : "results";
  showScreen(screen);
  if (screen === "lobby") { if (A.prev && A.prev.phase !== "LOBBY") resetSlots(); renderLobby(s); }
  if (screen === "game") renderGame(s);
  if (screen === "results") renderResults(s, !!A.prev && A.prev.phase !== "GAME_END");
  if (screen !== "results") { A.resultsKey = ""; A.resultsHost = ""; clearResTimers(); }
  if (screen !== "game") A.dockSig = "";
  renderGuess(s);
  handleEffects(s);
  A.prev = s;
}

// ---------- connection (with automatic reconnect) ----------
function connect() {
  clearTimeout(A.retryTimer);
  const proto = location.protocol === "https:" ? "wss" : "ws";
  const room = encodeURIComponent(A.instanceId.slice(0, 100));
  let ws;
  try { ws = new WebSocket(`${proto}://${location.host}/.proxy/ws?room=${room}`); } catch { return scheduleRetry(); }
  const previous = A.ws;
  A.ws = ws;
  previous?.close();
  let heartbeat;
  ws.onopen = () => {
    ws.send(JSON.stringify({ type: "hello", instanceId: A.instanceId, accessToken: A.token }));
    // Keep an open Cloudflare room resident between moves, without extending its idle expiry.
    heartbeat = setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) ws.send('{"type":"heartbeat"}');
    }, 25_000);
  };
  ws.onmessage = (e) => {
    if (A.ws !== ws) return;
    let msg; try { msg = JSON.parse(e.data); } catch { return; }
    if (msg.type === "state") onState(msg);
    else if (msg.type === "uploaded") onUploaded(msg.slot);
    else if (msg.type === "error") onServerError(msg.message, msg.slot);
    else if (msg.type === "replaced") onReplaced();
  };
  ws.onclose = () => {
    clearInterval(heartbeat);
    if (A.ws === ws && !A.fatal) scheduleRetry();
  };
  ws.onerror = () => {};
}

function onReplaced() { // this account was opened in another window
  A.fatal = true; clearTimeout(A.retryTimer);
  const net = $("net"); net.classList.remove("hidden"); net.classList.add("static");
  $("netMsg").textContent = "This game is open in another window.";
  $("netBtn").textContent = "Use this window"; $("netBtn").classList.remove("hidden");
}

function onServerError(message, slot) {
  sfx.deny();
  if (!A.joined) { // could not get in (for example a game is already running)
    A.fatal = true;
    if (A.ws) A.ws.close();
    $("playBtn").disabled = false; $("playBtn").textContent = "Play";
    toast(message || "Could not join.", "bad");
    return;
  }
  // an upload problem is shown on the card it belongs to. The server tells us which one,
  // which matters when two uploads are in flight at the same time.
  const i = Number.isInteger(slot) && A.sending.has(slot) ? slot : [...A.sending][0];
  if (i !== undefined) { A.sending.delete(i); clearTimeout(A.slots[i].timer); A.slots[i].save.disabled = false; saveLabel(i); setMsg(i, message, "bad"); }
  else toast(message, "bad");
}

function scheduleRetry() {
  A.retry += 1;
  const net = $("net");
  net.classList.remove("hidden");
  if (A.joined) $("netMsg").textContent = `Connection lost. Reconnecting… (${A.retry})`;
  // The server goes to sleep when nobody is playing. Waking it up takes up to a minute,
  // so say that plainly instead of giving up after a few seconds.
  else if (A.retry >= 2) $("netMsg").textContent = "Waking the game server up… this can take up to a minute.";
  else $("netMsg").textContent = "Connecting…";
  $("netBtn").classList.toggle("hidden", A.retry < 4);
  if (!A.joined && A.retry >= MAX_JOIN_TRIES) {
    net.classList.add("hidden"); $("playBtn").disabled = false; $("playBtn").textContent = "Play";
    toast("Could not reach the game server. Try again in a moment.", "bad"); A.retry = 0; return;
  }
  A.retryTimer = setTimeout(connect, Math.min(6000, 700 * 2 ** Math.min(A.retry, 3)));
}

function joinLobby() {
  $("playBtn").disabled = true; $("playBtn").textContent = "Joining…";
  sfx.play(); A.fatal = false; A.retry = 0; connect();
}

// ---------- start-up ----------
function bindUI() {
  document.addEventListener("pointerdown", (e) => {
    audio.unlock();
    const b = e.target.closest("button");
    if (b && !b.disabled && b.dataset.sfx !== "none") sfx.click();
  });
  document.addEventListener("keydown", () => audio.unlock(), { once: true });
  let last = null;
  document.addEventListener("pointerover", (e) => {
    if (e.pointerType !== "mouse") return;
    const b = e.target.closest("button:not(:disabled), .drop");
    if (b && b !== last) { last = b; sfx.hover(); } else if (!b) last = null;
  });
  // Discord keeps the activity running when you look at another channel. Go quiet.
  document.addEventListener("visibilitychange", () => {
    music.set(document.hidden ? "off" : (MUSIC_BY_SCREEN[A.screen] || "off"));
  });
  document.querySelectorAll("[data-close]").forEach((b) => { b.onclick = () => closeDlg(b.closest("dialog")); });
  document.querySelectorAll("dialog").forEach((d) => d.addEventListener("click", (e) => { if (e.target === d && d.id !== "dlgGuess") closeDlg(d); }));
  $("dlgZoom").addEventListener("close", () => {
    if (!$("dlgZoom").open) $("zoomImg").removeAttribute("src");
  });
  $("dlgGuess").addEventListener("cancel", (e) => e.preventDefault()); // cannot be skipped with Esc
  $("howBtn").onclick = $("hudHow").onclick = () => openDlg("dlgHow");
  $("setBtn").onclick = $("hudSet").onclick = () => openDlg("dlgSettings");
  const rail = $("table");
  rail.addEventListener("scroll", updateRailNavigation, { passive: true });
  new ResizeObserver(updateRailNavigation).observe(rail);
  for (const [id, direction] of [["railPrev", -1], ["railNext", 1]]) {
    $(id).onclick = () => {
      if ($(id).getAttribute("aria-disabled") === "true") return;
      rail.scrollBy({ left: rail.clientWidth * .72 * direction, behavior: reduceMotion ? "instant" : "smooth" });
    };
  }
  $("playBtn").onclick = joinLobby;
  $("startBtn").onclick = () => send({ type: "start" });
  $("netBtn").onclick = () => { A.retry = 0; A.fatal = false; $("net").classList.remove("static"); $("netBtn").textContent = "Retry now"; connect(); };
  $("retryBtn").onclick = () => location.reload();
  $("skipBtn").onclick = () => {
    showResultsFinal();
    const target = $("winName");
    target.tabIndex = -1;
    target.focus({ preventScroll: true });
  };

  const st = audio.state;
  $("volRange").value = Math.round(st.vol * 100); $("musicChk").checked = st.music;
  $("volRange").oninput = (e) => audio.setVolume(e.target.value / 100);
  $("volRange").onchange = () => sfx.click();
  $("musicChk").onchange = (e) => audio.setMusic(e.target.checked);
  $("muteChk").onchange = (e) => { audio.setMuted(e.target.checked); setMuteIcon(); };
  $("muteBtn").onclick = () => { audio.setMuted(!audio.state.muted); setMuteIcon(); };
  setMuteIcon();
}

async function start() {
  bindUI();
  document.body.dataset.screen = "loading";
  try {
    // Running outside Discord - local development, or an automated browser test - needs a
    // way in that does not involve the Discord client at all. The server only accepts
    // these logins when it was started with DEV_AUTH=1, so in production they are refused.
    let info;
    const readInfo = async () => (await fetch("/.proxy/api/info")).json();
    const q = new URLSearchParams(location.search);
    const devName = q.get("np_dev");
    if (devName) {
      const id = q.get("np_id") || devName;
      A.token = `dev.${id}.${devName}`;
      A.user = { id, username: devName, global_name: devName, avatar: null };
      A.myId = id;
      A.instanceId = q.get("np_room") || "dev-room";
      // Lets the test suite measure how loud and how bright each effect is. Only ever
      // reachable on this branch, which the Discord activity never takes.
      window.__npAudio = { measureSfx, sfxNames };
    } else {
      if (!__CLIENT_ID__) info = await readInfo();
      const clientId = __CLIENT_ID__ || info?.clientId;
      if (!clientId) throw new Error("The game server is missing its Discord Application ID.");
      const sdk = new DiscordSDK(clientId);
      A.sdk = sdk;
      await sdk.ready();
      const { code } = await sdk.commands.authorize({ client_id: clientId, response_type: "code", state: "", prompt: "none", scope: ["identify"] });
      const res = await fetch("/.proxy/api/token", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }) });
      const { access_token } = await res.json();
      if (!access_token) throw new Error("The game server did not accept the login. Please try again.");
      A.token = access_token;
      const auth = await sdk.commands.authenticate({ access_token });
      A.user = auth.user; A.myId = auth.user.id; A.instanceId = sdk.instanceId;
    }

    try {
      info ??= await readInfo();
      if (info.publicUrl) {
        const base = info.publicUrl.replace(/\/$/, "");
        const link = (id, path) => { $(id).onclick = (e) => { e.preventDefault(); if (A.sdk) A.sdk.commands.openExternalLink({ url: base + path }); else window.open(base + path, "_blank", "noopener"); }; };
        link("termsLink", "/legal/terms.html"); link("privacyLink", "/legal/privacy.html");
        $("legal").classList.remove("hidden");
      }
    } catch {}

    const chip = $("whoChip");
    const label = A.user.global_name || A.user.username;
    chip.replaceChildren(avatarEl({ id: A.user.id, avatar: A.user.avatar, name: label }, "sm"),
      el("span", "", `Playing as ${label}`));
    chip.classList.remove("hidden");
    $("playBtn").disabled = false;
    showScreen("menu");
    $("playBtn").focus({ preventScroll: true });
  } catch (err) {
    $("loadMsg").textContent = "Could not start the game";
    $("loadErr").textContent = String(err && err.message ? err.message : JSON.stringify(err));
    $("retryBtn").classList.remove("hidden");
    document.querySelector(".blink").style.animation = "none";
  }
}

start();
