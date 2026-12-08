import { DurableObject } from "cloudflare:workers";
import { exchangeCode, verifyDiscordToken } from "./auth.js";
import { createGame, MAX_PLAYERS } from "./game.js";

const MAX_PAYLOAD = 2 * 1024 * 1024;
const MAX_OPEN_SOCKETS = MAX_PLAYERS * 2;
const AUTH_DEADLINE_MS = 12_000;

function wantsWebSocket(request) {
  return request.headers.get("Upgrade")?.toLowerCase() === "websocket";
}

function readRoom(url) {
  const room = url.searchParams.get("room");
  return room && room.length <= 100 && room.trim() ? room : null;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/.proxy" || url.pathname.startsWith("/.proxy/")) {
      url.pathname = url.pathname.slice(7) || "/";
    }
    const route = url.pathname.replace(/\/+$/, "") || "/";
    if (route === "/healthz") return new Response("ok");
    if (route === "/api/info") {
      return Response.json({ clientId: env.CLIENT_ID || "", publicUrl: env.PUBLIC_URL || url.origin }, {
        headers: { "Cache-Control": "no-store" },
      });
    }
    if (route === "/api/token" && request.method === "POST") {
      const body = await request.json().catch(() => null);
      return exchangeCode(body?.code, env.CLIENT_ID, env.CLIENT_SECRET);
    }
    if (route === "/ws") {
      if (!wantsWebSocket(request)) return new Response("WebSocket required", { status: 426 });
      const room = readRoom(url);
      if (!room) return new Response("Invalid game room", { status: 400 });
      return env.GAME_ROOMS.getByName(room).fetch(request);
    }
    return env.ASSETS.fetch(url.href === request.url ? request : new Request(url, request));
  },
};

export class GameRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sockets = new Set();
    this.game = createGame({
      maxRooms: 1,
      verifyToken: (token) => verifyDiscordToken(token, env.DEV_AUTH === "1"),
    });
  }

  fetch(request) {
    const room = readRoom(new URL(request.url));
    if (!room || !wantsWebSocket(request)) return new Response("Invalid upgrade", { status: 400 });
    if (this.sockets.size >= MAX_OPEN_SOCKETS) return new Response("Room busy", { status: 503 });

    const [client, socket] = Object.values(new WebSocketPair());
    // A standard WebSocket keeps this room in memory. No player data is written to SQLite.
    socket.accept();
    this.sockets.add(socket);
    const connection = this.game.connect(socket, room);
    const authDeadline = setTimeout(() => {
      if (!connection.authenticated) socket.close(1008, "Login required");
    }, AUTH_DEADLINE_MS);
    const disconnect = () => {
      clearTimeout(authDeadline);
      this.sockets.delete(socket);
      connection.close();
    };
    socket.addEventListener("close", disconnect);
    socket.addEventListener("error", disconnect);
    socket.addEventListener("message", async (event) => {
      if (typeof event.data !== "string" || event.data.length > MAX_PAYLOAD) {
        socket.close(1009, "Invalid message size or format");
        return;
      }
      try {
        await connection.message(event.data);
        if (connection.authenticated) clearTimeout(authDeadline);
      } catch (err) {
        console.error("Game message failed:", err);
        socket.close(1011, "Game message failed");
      }
    });
    return new Response(null, { status: 101, webSocket: client });
  }
}
