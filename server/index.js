import express from "express";
import http from "http";
import path from "path";
import { fileURLToPath } from "url";
import { WebSocketServer } from "ws";
import { CLIENT_ID, CLIENT_SECRET } from "../config.js";
import { exchangeCode, verifyDiscordToken } from "./auth.js";
import { CARDS_PER_PLAYER, MIN_PLAYERS, MAX_PLAYERS, createGame } from "./game.js";

const PING_MS = 30_000;

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// One place for log lines, so they all look the same in the host's log viewer.
const log = (...a) => console.log(new Date().toISOString(), ...a);
if (!CLIENT_ID || !CLIENT_SECRET) console.warn("WARNING: CLIENT_ID or CLIENT_SECRET is missing!");

const app = express();

// Discord serves the Activity from discordsays.com and forwards every request whose path
// starts with /.proxy to this server with that prefix ALREADY REMOVED. Outside Discord
// (a plain browser, or an automated test) nothing removes it, so the client's /.proxy/...
// URLs would 404. Stripping it here lets the exact same build run in both places.
app.use((req, _res, next) => {
  if (req.url === "/.proxy" || req.url.startsWith("/.proxy/")) req.url = req.url.slice(7) || "/";
  next();
});

app.use(express.json());

// Small helper routes
app.get("/healthz", (req, res) => res.send("ok"));
app.get("/api/info", (req, res) => res.json({ publicUrl: process.env.PUBLIC_URL || "" }));
// Terms of Service and Privacy Policy pages (they live in the docs folder)
app.use("/legal", express.static(path.join(__dirname, "../docs")));

app.post("/api/token", async (req, res) => {
  const response = await exchangeCode(req.body?.code, CLIENT_ID, CLIENT_SECRET);
  res.set("Cache-Control", "no-store");
  res.status(response.status).json(await response.json());
});

// The game page (made by "npm run build") is served from the dist folder
app.use(express.static(path.join(__dirname, "../dist")));

const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true, maxPayload: 2 * 1024 * 1024 });

// Accept both /ws (inside Discord, where the proxy already stripped /.proxy) and
// /.proxy/ws (a plain browser or an automated test, where nothing stripped it).
server.on("upgrade", (req, socket, head) => {
  let p = (req.url || "").split("?")[0];
  while (p.length > 1 && p.endsWith("/")) p = p.slice(0, -1);
  if (p !== "/ws" && p !== "/.proxy/ws") return socket.destroy();
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
});

const DEV_AUTH = process.env.DEV_AUTH === "1";
if (DEV_AUTH) console.warn("WARNING: DEV_AUTH=1 - fake logins are accepted. Never use this in production.");

const game = createGame({ verifyToken: (token) => verifyDiscordToken(token, DEV_AUTH) });
wss.on("connection", (ws) => {
  const connection = game.connect(ws);
  ws.alive = true;
  ws.on("pong", () => { ws.alive = true; });
  ws.on("message", (raw) => {
    connection.message(raw.toString()).catch((err) => console.error("message error:", err));
  });
  ws.on("close", connection.close);
  ws.on("error", () => {});
});

// Drop connections that stopped answering, so a vanished player cannot hold up the turn.
const pinger = setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.alive === false) { console.log("Dropping a connection that stopped answering"); ws.terminate(); continue; }
    ws.alive = false;
    try { ws.ping(); } catch {}
  }
}, PING_MS);
pinger.unref?.();

process.on("unhandledRejection", (err) => console.error("unhandled:", err));
process.on("uncaughtException", (err) => console.error("uncaught:", err));

// Lets the test suite look at real server memory and prove that pictures are actually
// gone after each round. Only mounted when DEV_AUTH=1.
if (DEV_AUTH) {
  app.get("/__debug/rooms", (_req, res) => res.json(game.debugRooms()));
}

const PORT = process.env.PORT || 3001;
server.listen(PORT, () => log(`No peeking! server listening on port ${PORT} (players per room: ${MIN_PLAYERS}-${MAX_PLAYERS}, rounds: ${CARDS_PER_PLAYER})`));
