import assert from "node:assert/strict";
import test from "node:test";
import { buildTheGame, Client, join, startCloudflareServer, startGame, uploadAll } from "./helpers.mjs";

test("the Worker serves assets and keeps two live rooms isolated", async (t) => {
  buildTheGame({ cloudflare: true });
  const server = await startCloudflareServer();
  t.after(() => server.stop());

  for (const path of ["/", "/legal/terms.html", "/.proxy/legal/privacy.html"]) {
    const response = await fetch(server.base + path);
    assert.equal(response.status, 200, path);
    assert.match(response.headers.get("Content-Type"), /text\/html/, path);
  }
  const info = await fetch(server.base + "/.proxy/api/info");
  assert.deepEqual(await info.json(), { clientId: "000000000000000000", publicUrl: server.base });
  assert.equal(await (await fetch(server.base + "/healthz")).text(), "ok");

  const players = await join(server, [["a1", "Ana"], ["b2", "Ben"]], "first-room");
  const [ana, ben] = players;
  const scout = new Client(server, "a1", "Ana");
  t.after(() => { players.forEach((player) => player.close()); scout.close(); });
  await scout.connect({ instanceId: "second-room", path: "/ws?room=second-room" });
  await scout.waitFor((state) => state.players.length === 1, "other room's lobby");
  assert.notEqual(scout.state.epoch, ana.state.epoch);

  await uploadAll(players);
  await startGame(players);
  assert.equal(scout.state.phase, "LOBBY");
  assert.equal(scout.state.players[0].uploaded, 0);
  await ana.waitFor((state) => state.table.length === 1, "only the other player's card");
  assert.equal(ana.state.table[0].holderId, "b2");

  ben.close();
  await ana.waitFor((state) => state.players.some((p) => p.id === "b2" && !p.online), "Ben to disconnect");
  const returningBen = new Client(server, "b2", "Ben");
  players.push(returningBen);
  await returningBen.connect({ instanceId: "first-room" });
  await returningBen.waitFor((state) => state.phase === "ROUND" && state.table.length === 1, "Ben's restored game");
  assert.equal(returningBen.state.epoch, ana.state.epoch);
  assert.equal(returningBen.state.table[0].holderId, "a1");
});

test("a production Worker rejects development logins and has no debug endpoint", async (t) => {
  const server = await startCloudflareServer({ devAuth: false });
  const client = new Client(server, "fake", "Fake");
  t.after(async () => { client.close(); await server.stop(); });
  const error = client.waitForMessage("error");
  await client.connect({ instanceId: "production" });
  assert.match((await error).message, /Login check failed/);
  assert.equal((await fetch(server.base + "/__debug/rooms")).status, 404);

  const tokenResponse = await fetch(server.base + "/.proxy/api/token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: "test-code" }),
  });
  assert.equal(tokenResponse.status, 503);
  assert.deepEqual(await tokenResponse.json(), { error: "server_not_configured" });
});

process.env.NP_TEST_CLOUDFLARE = "1";
await import("./browser.test.mjs");
