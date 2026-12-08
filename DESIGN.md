# No Peeking! design system

## The Screening Room

**Visual Thesis**. A full-bleed analog screening room with black lacquer, warm projector light and a red mechanical shutter at the center of play.

**Content Plan**. The menu leads with the name, core rule and Play. The lobby puts a three-frame upload strip before the roster on narrow screens. During play, the focal portrait shows the person taking a turn, with the film rail and action dock below. Results lead with the winner, then standings and replay.

**Interaction Thesis**. The shutter opens on a visible portrait. The contact sheet follows the turn and can be scrolled, swiped, or navigated with the keyboard. The voting slot fills as choices arrive and confirms each player's vote. Reduced motion keeps the same information and actions with static transitions.

## Design tokens

The source is [styles/tokens.css](styles/tokens.css).

| Role | Values and usage |
| --- | --- |
| Surfaces | Lacquer `#100d0c`, recess `#1d1613`, raised `#2b211c`, and film stock `#f0dfbc` |
| Text | Cream `#f7ebdd`, secondary `#c5b4a3`, muted `#a99787` |
| State | Vermilion `#a52b23` for primary actions, amber `#f3c880` for the active rail marker, green `#a8d3b0` for success, salmon `#ff9b91` for danger |
| Typography | Dela Gothic One for headings and Space Grotesk for controls, names and tabular scores. 12, 14, 16, 18, 24 and 32 CSS px steps plus responsive display sizes. |
| Geometry | 4 px spacing base, 2/4/8/12 px corners, 44 px minimum controls, safe-area insets |
| Depth | One projector field, shallow shadows, blacked-out modal backdrop |
| Motion | 90/160/240 ms feedback and transitions, 520 ms shutter reveal. System reduced motion suppresses movement and particles. |

Reference contrast ratios are 16.5:1 for cream on lacquer, 6.0:1 for cream on the primary button, and 5.6:1 for muted text on the raised surface.

## Components and behavior

- Use the vermilion button for the current primary action. Use outlined controls for supporting actions and named Correct/Wrong states for votes.
- Keep the projected subject and rail synchronized with the server. Use only the server's recipient-specific table as the source of pictures. The shutter has no image behind it on the holder's turn.
- Put the dock in its own layout row. Keep the film rail horizontal so a larger roster takes no extra vertical space.
- Show aggregate votes in the voting slot, with a text receipt on the voter's device. Keep voting and supporting dialogs keyboard reachable.
- Ambient audio and recorded cues use the existing wood-and-card mix. [Audio credits](public/audio/CREDITS.md)

## Browser review

The generated screenshot set lives in `screenshots/screening-room/`. It includes the standalone-sized desktop, small Discord panel, and mobile touch layouts. The state fixture covers empty, loading, error, offline, solved, ties and reconnects. The multiplayer suite drives the normal UI through the server and checks WebSocket frames for hidden-card privacy.
