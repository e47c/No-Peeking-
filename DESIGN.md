# No Peeking! design system

## The Case Desk

**Visual Thesis**. A late-night case desk with ivory dossiers, carbon-black ink, a cork pinboard over dark walnut and a vermilion security seal. The player's references supplied the paper, evidence portrait and stamp motifs.

**Content Plan**. The title and primary action lead the menu. The lobby is a three-slip upload jacket. Two large dossiers stay visible in play, with the active file and the viewer's own file always represented. The file index is available when there are more than two people. The action dock tells the player what to do now.

**Interaction Thesis**. A red tab follows the turn. Guess marks close as attempts are spent. The legitimate reveal places a solved ink stamp and the points directly on the evidence. Votes leave a text receipt. Reduced motion preserves the tab, stamp, and receipt with static changes.

## Design tokens

[styles/tokens.css](styles/tokens.css) is the source.

| Role | Use |
| --- | --- |
| Desk | Seamless walnut under a pool of amber light. Cork behind the evidence sheets. Deep green on the file index. |
| Files | Briefing ivory `#f4e8cd`, sealed manila `#e9ca8c`, carbon text `#182420` |
| Signals | Red `#a53025` for the current action. Ink red `#8b281f` for a seal. Dark green `#275633` for a solved state. |
| Type | Big Shoulders for wordmark, titles and stamp labels. Space Grotesk for body, numbers and controls. PT Serif Bold for the subject name above each photograph. |
| Spacing | 4 px base scale. Controls are at least 44 px. Use soft corners for controls and hard corners for physical paper. |
| Motion | Short file placement and ink strike. Reduced motion skips movement and particles. |

Color contrast is 13.16:1 for dossier text on ivory, 5.49:1 for the red seal on manila, and 6.05:1 for the primary button label.

On desktop, the personal dossier has a consistent position on the right. On phones, the active file goes first and the companion folds into a compact row. The server's recipient-specific table is the picture source for both folders. Closed dossiers have no image or zoom action. The round transition clears references to the outgoing images.

The screenshot fixture shows manual edge states and records layout checks. The multiplayer test plays two real games, checks picture bytes in WebSocket frames, and checks both the sealed and solved dossiers.
