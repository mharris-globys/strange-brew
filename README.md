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

## Files

| File | Contents |
|---|---|
| `src/themes.js` | The themes: colours, sizes, speeds, which behaviours each favours |
| `src/sim.js` | Bodies, currents, behaviours and the clock. No GL, runs under Node |
| `src/shaders.js` | GLSL for the bodies, the materials, the backdrops and the colour flow |
| `src/engine.js` | Renderer, resolution control, flash guard |
| `src/page.js`, `page.css` | The page around it |

Rules to keep when changing it:

- No patch of screen may flash faster than 3 times a second. The engine watches its own picture and holds back when it gets near.
- Speed is constant or varying. Each theme has its own preference (`time` in `src/themes.js`), and the menu can set one for all.
- Motion slows down, it never stops, except on Freeze. Changes of speed are rare and take about three seconds.
- On Auto quality the resolution moves to hold 60 fps.
- With the system's reduced motion setting on, everything runs slowly.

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

## License

MIT, see `LICENSE`. The font has its own: `THIRD-PARTY-NOTICES.md`.
