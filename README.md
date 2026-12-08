# No peeking! (Discord Activity)

A party game for Discord voice calls. Everyone uploads 3 character images, then you guess your own hidden character.

## Hosting on Cloudflare Workers Free

No Peeking is hosted on Cloudflare Workers with one Durable Object per room. The Worker serves the web app and handles Discord OAuth. The Durable Object runs the game and keeps images and scores in memory.

### First deploy from PowerShell

Use Node.js 24 LTS. Copy the **Application ID** from your existing Discord app's General Information tab. Keep using that same Discord application.

```powershell
npm ci
npx wrangler login
npm run deploy:cloudflare -- --var "CLIENT_ID:YOUR_DISCORD_APPLICATION_ID"
npx wrangler secret put CLIENT_SECRET
```

Enter the Discord **Client Secret** at Wrangler's prompt, or add it as an encrypted secret in the Worker's **Settings → Variables and Secrets**. You can also set the public Application ID there as the `CLIENT_ID` text variable. Set `PUBLIC_URL` as a runtime variable if you want the legal links to use a specific public hostname. Keep `DEV_AUTH` unset on the deployed Worker.

1. Open `/healthz`, `/legal/terms.html`, and `/legal/privacy.html` on the Worker URL printed by Wrangler.
2. In a Discord test app, set **Activities → URL Mappings** to prefix `/` and target the Worker hostname without `https://`. A separate Discord test app needs its own Application ID and secret in a separate Worker deployment. Alternatively, test the existing app in a quiet window and keep its old target handy for rollback.
3. From a real Discord call, test sign-in, joining from two devices, uploading cards, voting, and reconnecting. Switch the existing app's URL mapping to the Worker hostname after that check. Update the Discord Portal's legal links if they use the retiring host's URL.
4. If the cutover fails while the old host is still available, restore the old URL mapping. Active games stay with the host where they began, so make the switch between games.

### Automatic deployments from GitHub

To enable automatic deployments, connect this repo and its `main` branch from the Worker's **Settings → Builds**. Set the build command to `npm run build:cloudflare` and the deploy command to `npx wrangler deploy`. Set `NODE_VERSION` to `24` in **Build variables and secrets**. Set `CLIENT_ID` and the encrypted `CLIENT_SECRET` in the separate Worker runtime settings. You can also deploy manually with `npm run deploy:cloudflare`.

### Free plan and local tests

Standard WebSockets keep active rooms in memory, so connected rooms use the [Durable Object duration allowance](https://developers.cloudflare.com/durable-objects/platform/pricing/). Its 13,000 GB-seconds per day is roughly **28 hours of connected-room time** before overhead. Two rooms open for an hour use about two room-hours. A reconnect can recover a round only while that room's process still has its state. A Worker restart or quota exhaustion can interrupt games.

Run `npx playwright install chromium` once, then `npm run test:cloudflare` to run the local Worker checks and two browser games. For local Discord testing, copy `.dev.vars.example` to `.dev.vars`, fill in the local bindings, and use `npm run dev:cloudflare`.

## Local development with Node and Vite
Copy `config.local.example.json` to `config.local.json`, fill it in, then `npm install` and `npm run dev` (and `npm run tunnel`). `config.local.json` is ignored by Git, so it is never uploaded.

---

## Running the game without Discord

Discord only lets the Activity run inside a voice call, which makes it awkward to check
your work. The game can also run in an ordinary browser tab.

```bash
npm install
npm run build
DEV_AUTH=1 VITE_CLIENT_ID=000000000000000000 CLIENT_SECRET=x npm start
```

Then open one tab per player:

- <http://localhost:3001/?np_dev=Ana&np_id=a1&np_room=test>
- <http://localhost:3001/?np_dev=Ben&np_id=b2&np_room=test>
- <http://localhost:3001/?np_dev=Cleo&np_id=c3&np_room=test>

`np_dev` is the player name, `np_id` their id, and `np_room` puts them in the same game.

**`DEV_AUTH=1` enables the development login.** Use it for local testing only. Without it the
server refuses these fake logins, so the `?np_dev=` links do nothing on the live site.

## Tests

```bash
npm test              # Node server, browser, and audio tests
npm run test:cloudflare # Worker routing, room isolation, reconnects, and browser games
npm run test:server   # game rules, over a real server and real WebSockets
npm run test:browser  # a full game in a real browser, three players
npm run test:audio    # every sound effect measured: level, balance, harshness
npm run test:presentation # decoded MP3 mix, asset budgets, and the local sound lab
```

The browser tests need Chromium once: `npx playwright install chromium`.

`test:browser` plays two complete games with three browser pages. It reads the pixels of
every card to prove each one shows the picture its owner uploaded, and it reads the
WebSocket traffic to prove the card you are holding is never sent to your browser at all.

`test:audio` renders each of the 27 effects through the real audio graph in an offline
audio context and measures it. Whether a sound is *pleasant* needs ears, and the checklist
in `TEST-REPORT.md` covers that, but three things it must be are numbers: nothing clips,
the set is balanced so no effect drowns its neighbours, and nothing is harsh. It prints a
table of every effect, so you can also just read it to see what changed.

## Design and sound tools

- [Design system and screenshot audit](DESIGN.md)
- [Font licenses](LICENSES.md), [sound credits](public/audio/CREDITS.md), and the [measured level table](AUDIO-LEVELS.md)
- Run `npm run sound-lab`, then open `http://127.0.0.1:5173/sound-lab.html`. Use the URL Vite prints if it chooses another port. Each cue has a number. The sound lab is served by Vite during local development.
- Run `npm run build:cloudflare` and then `npm run screenshots:design -- screening-room` to capture 33 UI states at 1440 x 900, 1280 x 720, 960 x 540, and 390 x 844 with mobile touch emulation. The driver saves PNGs and layout checks under `screenshots/screening-room/`.

## Looking at the design without Discord

```bash
npm run build
npm run screenshots
```

Plays a whole game and writes a screenshot of every screen — menu, how-to-play, settings,
lobby, dealing, your turn, someone else's turn, guessing, voting, round complete, and the
three stages of the winner ceremony — at a desktop size and a phone size, into
`screenshots/`. Useful for checking a design change before taking it into a voice call.
