import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { exportAll } from '../tools/export-esm.mjs';

const dir = mkdtempSync(join(tmpdir(), 'strange-brew-'));
for (const [name, text] of Object.entries(exportAll())) writeFileSync(join(dir, name), text);
const { BrewEngine } = await import(pathToFileURL(join(dir, 'engine.mjs')).href);
const { BREW_THEMES } = await import(pathToFileURL(join(dir, 'themes.mjs')).href);
test.after(() => rmSync(dir, { recursive: true, force: true }));

// A WebGL that draws nothing. What the engine reads back is one flat grey: shade
globalThis.window ??= globalThis;
globalThis.document ??= { addEventListener() {}, removeEventListener() {} };
globalThis.cancelAnimationFrame ??= () => {};
let shade = 0;
const calls = {
  getExtension: () => null,
  getParameter: () => 'none',
  getProgramParameter: (p, what) => (what === 'ACTIVE_UNIFORMS' ? 0 : true),
  getShaderParameter: () => true,
  readPixels: (...a) => a.at(-1).fill?.(shade),
};
const gl = new Proxy(calls, {
  get: (o, k) => o[k] ?? (/^[A-Z]/.test(k) ? k : () => ({})),
});
const canvas = () => ({
  width: 320,
  height: 180,
  getContext: () => gl,
  getBoundingClientRect: () => ({ left: 0, top: 0, width: 320, height: 180 }),
  addEventListener() {},
  removeEventListener() {},
});
const brew = (opts, theme = 'show') => {
  const E = BrewEngine.create(canvas(), { seed: 5, ...opts });
  E.reset(theme, 5);
  return E;
};
/* seconds of the scene with the picture turning from dark to bright, or back, so many times a second */
const flicker = (E, secs, turns) => {
  for (let i = 1; i <= secs * 60; i++) {
    E.sim.step(1 / 60);
    shade = Math.floor((i / 60) * turns) % 2 ? 230 : 20;
    E.guard(1 / 60, true);
  }
};

test('Reduce flashing is off unless asked for', () => {
  assert.equal(brew().cfg.calm, false);
  assert.equal(brew({ calm: false }).cfg.calm, false);
  assert.equal(brew({ calm: true }).cfg.calm, true);
});

test('off, a flashing picture slows nothing down', () => {
  const E = brew();
  flicker(E, 3, 10);
  assert.ok(E.gd.worst >= 9, 'the picture does flash: ' + E.gd.worst);
  assert.equal(E.sim.S.brake, 1);
  assert.equal(E.gd.trips, 0);
});

test('on, the clock gives way near the limit, and comes back afterwards', () => {
  const E = brew({ calm: true });
  flicker(E, 3, 10);
  assert.ok(E.sim.S.brake < 0.2, 'brake ' + E.sim.S.brake);
  flicker(E, 5, 2);
  assert.equal(E.sim.S.brakeTo, 1);
  assert.ok(E.sim.S.brake > 0.9, 'brake ' + E.sim.S.brake);
});

test('the switch works at once while it runs, in both directions', () => {
  const E = brew();
  flicker(E, 2, 10);
  E.cfg.calm = true;
  flicker(E, 0.05, 10);
  assert.equal(E.sim.S.brakeTo, 0.18);
  flicker(E, 1, 10);
  E.cfg.calm = false;
  flicker(E, 0.05, 10);
  assert.equal(E.sim.S.brakeTo, 1);
});

test('reduced motion always has the guard', () => {
  const E = brew();
  assert.equal(E.calmed(), false);
  E.sim.S.calm = true;
  assert.equal(E.calmed(), true);
  assert.equal(E.cfg.calm, false, 'the choice itself stays as it was');
  flicker(E, 2, 10);
  assert.ok(E.sim.S.brake < 0.2);
});

test('at its own speed a theme keeps its pace with the switch off, only steady', () => {
  const E = brew();
  for (const t of BREW_THEMES) {
    if (t.free) assert.ok(t.free < t.speed * 0.95, t.id);
    for (const [calm, still, speed, rate] of [
      [false, false, 'theme', t.free ?? t.speed],
      [true, false, 'theme', t.speed],
      [false, true, 'theme', t.speed],
      [false, false, 'slow', t.speed],
      [false, false, 'normal', t.speed],
      [false, false, 'fast', t.speed],
      [false, false, 'vary', t.speed],
    ]) {
      E.cfg.calm = calm;
      E.sim.S.calm = still;
      E.sim.S.speed = speed;
      E.sim.reset(t, 5);
      assert.equal(E.sim.S.rate, rate, [t.id, calm, still, speed].join(' '));
    }
  }
});

test('the switch eases the clock, without a jump', () => {
  const t = BREW_THEMES.find((x) => x.id === 'neon'),
    E = brew({}, t.id);
  for (const [calm, rate] of [
    [true, t.speed],
    [false, t.free],
  ]) {
    E.cfg.calm = calm;
    const was = E.sim.S.rate;
    E.sim.step(1 / 60);
    assert.ok(Math.abs(E.sim.S.rate - was) < 0.01);
    for (let i = 0; i < 600; i++) E.sim.step(1 / 60);
    assert.ok(Math.abs(E.sim.S.rate - rate) < 1e-3);
  }
});

test('the page has the switch and the line about it', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /<button type="button" id="rf" aria-pressed="false">Reduce flashing<\/button/);
  assert.match(
    html.replace(/<\/?span>/g, ''),
    /id="note" hidden>\s*Contains flashing light\. Reduce flashing is in the controls\./,
  );
});
