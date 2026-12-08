# No Peeking! design system

## Baseline audit

The menu spends most of the short Discord panel on the mascot and title, pushing Play below the fold. The mobile lobby puts its player list above the upload task, and the fixed credits can cover cards. The table dock overlays cards. The reveal stage uses large effects and moves the standings out of the first view. Rotated panels, saturated stripes, glow, shadows and handwritten captions compete for attention. Some buttons are under 44 CSS pixels. System fonts and emoji differ across devices.

The prompt contained example preferences and no accessible reference attachments. The running game is the baseline. The example games guided interaction hierarchy and tone.

## Directions considered

- **After Hours** uses ink and cream, punchy condensed type, a lime action color, and a two-eye card mark. It feels like a late-night party show and keeps the table legible during a voice call.
- **Print Club** uses off-white paper, vermilion stamps and editorial type. It makes the uploaded images feel collectible, but gives less separation from Discord's busy surroundings.
- **Signal Room** uses deep navy, blue circuitry and restrained technical type. It suits hidden information and feels calmer, but it makes a casual party lobby feel more like a tool.

**Selected** After Hours. Jackbox-style immediacy fits a voice call and Gartic Phone's plain language fits first-time players. The peeking eyes keep the joke specific to this game.

## Tokens

- Ink `#131522`, surface `#1b1e2d`, raised `#25293a`, line `#3a3f55`, text `#f5f2ff`, muted `#b6bbd1`, paper `#f7f2e5`. Lime `#ddf67a` marks the primary action, lilac `#c5b4ff` marks active turns, mint `#a8ebc8` success, and rose `#ffb4be` danger.
- Barlow Condensed 800 is for headings and the logo. DM Sans 400–800 is for instructions, controls, names and numbers. The type scale is 12, 14, 16, 20, 28, 40 and responsive hero display.
- Space follows 4, 8, 12, 16, 24, 32 and 48 px. Components use 8, 12 or 18 px radii, one border and shallow elevation. Buttons and other pointer targets are at least 44 px.
- Primary buttons use filled lime. Secondary buttons use the raised surface. Ghost buttons use an outline. Success and danger always pair color with a word or symbol. Keyboard focus uses a visible lilac or deep violet ring.
- Game cards share one structure. The portrait is the content, the header identifies its holder, and the bottom carries the character name or censor state. The dock sits in its own layout row. Dense tables scroll independently with actions available.
- Motion uses 160 ms feedback, 220 ms transition, and brief reveals. Reduced motion removes movement and particles while retaining every textual state.
- Sound uses recorded wood and card-like contact with D-major-pentatonic resonance. The recorded attacks give the cues texture, while short pitch contours distinguish success, mistakes and turn changes. Quiet music leaves room for speech.

## Screenshot passes

1. The first build moved uploads ahead of the roster on phones and put the dock in its own row. In the 960 × 540 results screenshot, the replay button still fell below the fold. A dismissed join error also lingered over the next lobby.
2. The second build split the winner and standings into columns at desktop sizes, put all three podium entries on one line on phones, and cleared stale join notices. The new screenshots showed clear replay controls. The six-player table still relied on dimming to signal an offline player, and the last guess result disappeared with the animation.
3. The final build labels offline cards and keeps the last guess result in the action dock. It also includes the final MP3 mixes, bundled fonts and numbered sound lab.

The screenshot driver feeds explicit edge states into the actual browser UI. The multiplayer tests use real server rooms and WebSockets to verify game rules and hidden-card privacy separately.
