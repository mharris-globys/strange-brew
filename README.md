# Strange Brew

Generated liquids in motion: bodies that join, neck, snap, split and shatter while currents carry them, at a steady speed or with time that slows but never stops. Raw WebGL2, no libraries, no build step, no network requests.

**To run it, open `index.html` in a browser.** A static file server works too.

## Themes

| Theme | What it is |
|---|---|
| Neon Liquid Bubbles, Vibrant Lava Flow, Mesmerizing Liquid Colors, Abstract Neon Shapes, Flowing Neon Liquids, Endless Neon Motion | Oil and water in six moods |
| Lava Lamp | Wax that warms, rises, cools and sinks back into the pool |
| Petri | Cells that creep, divide and crowd together |
| Light Show | Backlit dye in a dish that rocks and is squeezed |
| Mercury | Chrome beads that dart, snap together and scatter |
| Ferrofluid | Black fluid that rises in spikes wherever a hidden magnet passes |
| Oil Slick | One thin film that stretches, tears into holes and heals |

Each works on a dark and a light ground. Everything is generated from a seed; nothing loops.

## Controls

| Input | Effect |
|---|---|
| Drag | Stir |
| Click or tap a body | Split it or inject colour |
| Click or tap empty space | Add a body |
| Space | Freeze, or let it flow |
| p | Play a behaviour |
| c, f, t | Controls, full screen, timings |

Choices are kept in this browser.

**Contains flashing light.** "Reduce flashing" in the controls keeps the picture to about 3 flashes a second: where a patch gets near that, the scene slows down for a moment. It is off to begin with. With reduced motion on it is always on. With it off, no theme went over 3 flashes a second at its own speed when measured, but some do at speeds picked by hand: Flowing Neon Liquids at Varying and Fast, Vibrant Lava Flow at Fast.

## Files

| File | Contents |
|---|---|
| `src/themes.js` | The themes: colours, sizes, speeds, which behaviours each favours |
| `src/sim.js` | Bodies, currents, behaviours and the clock. No GL, runs under Node |
| `src/shaders.js` | GLSL for the bodies, the materials, the backdrops and the colour flow |
| `src/engine.js` | Renderer, resolution control, flash guard |
| `src/page.js`, `page.css` | The page around it |

Rules to keep when changing it:

- With Reduce flashing on, no patch of screen should flash faster than 3 times a second. The engine watches its own picture and slows the clock when it gets near. Off, nothing is held back: make the full effect first, then see that it passes with the switch on.
- The guard brakes the livelier themes much of the time. So that they are no faster without it, they have a rate of their own for that, `free` in `src/themes.js`: the mean pace the guard leaves. It counts only at the theme's own speed. Slow, Normal, Fast and Varying are never adjusted.
- Speed is constant or varying. Each theme has its own preference (`time` in `src/themes.js`), and the menu can set one for all.
- Motion slows down, it never stops, except on Freeze. Changes of speed are rare and take about three seconds.
- On Auto quality the resolution moves to hold 60 fps.
- With the system's reduced motion setting on, everything runs slowly, and Reduce flashing is on and locked.

## Checks

```
npm test          # themes, simulation and exporter. Node 20 or newer, nothing to install
npm run format    # prettier
```

## Using the engine elsewhere

```
node tools/export-esm.mjs <directory>
```

This writes the four engine files as ES modules, formatted by the receiving project's prettier, and `source.json` with the commit they came from and a hash of each. Commit changes to `src/` first. Change the engine here and export again; do not edit the exported copies.

Reduce flashing is off unless the page asks for it, at the start or at any time later:

```js
const brew = BrewEngine.create(canvas, { calm: true });
brew.cfg.calm = false; // the full effect
brew.sim.S.calm = true; // reduced motion, which has Reduce flashing too
```

## License

MIT, see `LICENSE`. The font has its own: `THIRD-PARTY-NOTICES.md`.
