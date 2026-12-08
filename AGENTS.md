# No Peeking frontend and game UI

Apply these rules to UI changes in No Peeking.

## Brief before writing UI

- **Visual Thesis**. Name the scene's mood, material, energy, and visual focal point.
- **Content Plan**. In reading order, describe what players see, know, and do. Identify the primary action and essential status.
- **Interaction Thesis**. Explain what keyboard, pointer, and touch feel like and how the same changes read with reduced motion.

## Design and implementation

- Use the Screening Room palette, with black lacquer, warm projector light, and vermilion action cues. Use Dela Gothic One and Space Grotesk, bundled locally. Avoid Inter, Roboto, system UI defaults, purple gradients, and nested decorative cards.
- Build full-bleed scenes and reserve cards for real objects in the game. Keep the turn, available action, and latest outcome easy to find. Pair color with text or a recognizable symbol and support a 44 CSS px minimum interactive target.
- Resolve authored colors, spacing steps, radii, font sizes, surface treatments, and motion through `styles/tokens.css`. Extend named tokens when needed. Use visible keyboard focus and respect reduced motion.
- Serve all game assets from the same origin. Keep the Discord proxy routes, game protocol, and hidden-card privacy intact.

## Browser verification

Run the game using the Vite or Worker workflow in the README. Exercise the affected states in Playwright at 1440 x 900, 960 x 540, and 390 x 844 with mobile touch emulation. Open the screenshots and inspect hierarchy, contrast, overflow and tap targets. Iterate and recapture. Run the relevant game checks before publishing.
