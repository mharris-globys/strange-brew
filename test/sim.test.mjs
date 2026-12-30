import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { exportAll } from '../tools/export-esm.mjs';

// Loads the exported modules rather than the classic scripts, so the exporter is tested as well.
const dir = mkdtempSync(join(tmpdir(), 'strange-brew-'));
for (const [name, text] of Object.entries(exportAll())) writeFileSync(join(dir, name), text);
const load = (name) => import(pathToFileURL(join(dir, name)).href);
const { BREW_THEMES, BREW_MOVES } = await load('themes.mjs');
const { BrewSim } = await load('sim.mjs');
const { BREW_SHADERS } = await load('shaders.mjs');
const { BrewEngine } = await load('engine.mjs');
test.after(() => rmSync(dir, { recursive: true, force: true }));

const STEP = 1 / 60;
const scene = (theme, seed = 5) => {
  const sim = BrewSim.create(BREW_THEMES, { seed });
  sim.reset(theme, seed);
  return sim;
};
const finite = (sim) =>
  sim.S.bodies.every((b) =>
    b.L.every((l) => [l.x, l.y, l.r, l.ex, l.ey, l.vx, l.vy].every(Number.isFinite)),
  );

test('twelve themes, each with an id, a name, a note and behaviours that exist', () => {
  assert.equal(BREW_THEMES.length, 12);
  assert.equal(new Set(BREW_THEMES.map((t) => t.id)).size, 12);
  for (const t of BREW_THEMES) {
    assert.ok(t.name && t.note, t.id + ' has no label');
    for (const k of [...Object.keys(t.w), ...Object.keys(t.flow)])
      assert.ok(BREW_MOVES[k], t.id + ' favours unknown behaviour ' + k);
  }
});

test('a minute of every theme stays finite, populated and in motion', () => {
  for (const theme of BREW_THEMES) {
    const sim = scene(theme);
    let slowest = 9;
    for (let i = 0; i < 60 * 60; i++) {
      sim.step(STEP);
      slowest = Math.min(slowest, sim.S.tempo);
    }
    assert.ok(finite(sim), theme.id + ' has a number that is not finite');
    assert.ok(sim.S.bodies.length > 0, theme.id + ' ran empty');
    assert.ok(slowest > 0.02, theme.id + ' came to a stop: ' + slowest);
  }
});

test('changes of speed are rare and gentle', () => {
  for (const theme of BREW_THEMES) {
    const sim = scene(theme, 9);
    sim.S.speed = 'vary';
    let changes = 0;
    let quick = true;
    let steepest = 0;
    let before = sim.S.tempo;
    for (let i = 0; i < 75 * 60; i++) {
      sim.step(STEP);
      const { tempo } = sim.S;
      steepest = Math.max(steepest, Math.abs(tempo - before) / STEP);
      before = tempo;
      if (quick ? tempo < 0.4 : tempo > 0.7) {
        quick = !quick;
        changes++;
      }
    }
    assert.ok(
      changes / 1.25 <= 10,
      theme.id + ' changes speed ' + changes / 1.25 + ' times a minute',
    );
    assert.ok(steepest < 0.8, theme.id + ' changes speed too fast: ' + steepest);
  }
});

test('a constant speed is constant, and each theme has a speed of its own', () => {
  const modes = ['slow', 'normal', 'fast', 'vary'];
  const used = new Set(BREW_THEMES.map((t) => t.time));
  for (const m of used) assert.ok(modes.includes(m), 'unknown speed ' + m);
  assert.ok(used.has('vary') && used.size > 1, 'every theme keeps the same time');
  for (const theme of BREW_THEMES) {
    const sim = scene(theme, 4);
    assert.equal(sim.mode, theme.time);
    const rates = {};
    for (const speed of ['slow', 'normal', 'fast']) {
      sim.S.speed = speed;
      for (let i = 0; i < 15 * 60; i++) sim.step(STEP);
      rates[speed] = sim.S.tempo;
      for (let i = 0; i < 30 * 60; i++) {
        sim.step(STEP);
        assert.ok(Math.abs(sim.S.tempo - rates[speed]) < 1e-3, theme.id + ' drifts at ' + speed);
      }
      assert.ok(finite(sim), theme.id);
    }
    assert.ok(rates.slow < rates.normal && rates.normal < rates.fast);
    sim.S.speed = 'constructor';
    assert.equal(sim.mode, theme.time);
  }
});

test('a new theme eases to its own rate', () => {
  const by = (id) => BREW_THEMES.find((t) => t.id === id);
  const sim = scene(by('endless'));
  sim.S.speed = 'normal';
  for (let i = 0; i < 10 * 60; i++) sim.step(STEP);
  const before = sim.S.rate * sim.S.tempo;
  sim.theme_(by('mercury'));
  sim.step(STEP);
  assert.ok(Math.abs(sim.S.rate * sim.S.tempo - before) < 0.03, 'the speed jumped');
  for (let i = 0; i < 8 * 60; i++) sim.step(STEP);
  assert.ok(Math.abs(sim.S.rate - by('mercury').speed) < 0.01);
});

test('ferrofluid runs together, without filling the picture', () => {
  const sim = scene(BREW_THEMES.find((t) => t.id === 'ferro'));
  const [hx, hy] = sim.half;
  const joined = new Set();
  let largest = 0;
  let cover = 0;
  let n = 0;
  for (let i = 0; i < 120 * 60; i++) {
    sim.step(STEP);
    if (i % 30) continue;
    const areas = [];
    for (const b of sim.S.bodies) {
      if (b.n0 > 0) joined.add(b);
      if (!b.thin && !b.dying) areas.push(b.L.reduce((a, l) => a + Math.PI * l.r * l.r, 0));
    }
    largest = Math.max(largest, ...areas);
    cover += areas.reduce((a, b) => a + b, 0) / (4 * hx * hy);
    n++;
  }
  assert.ok(joined.size >= 16, 'only ' + joined.size + ' joins in two minutes');
  assert.ok(largest < 0.7 * 4 * hx * hy, 'one blob took over: ' + largest);
  assert.ok(cover / n > 0.4 && cover / n < 0.9, 'cover ' + cover / n);
  assert.ok(finite(sim));
});

test('the magnets under the ferrofluid belong to the scene, not to a blob', () => {
  const sim = scene(BREW_THEMES.find((t) => t.id === 'ferro'));
  const [hx, hy] = sim.half;
  const at = () => sim.S.mg.map(([x, y]) => [x, y]);
  let before = at();
  let fastest = 0;
  for (let i = 0; i < 120 * 60; i++) {
    sim.step(STEP);
    const now = at();
    now.forEach(([x, y], k) => {
      assert.ok(Math.abs(x) < hx && Math.abs(y) < hy, 'a magnet left the picture');
      fastest = Math.max(fastest, Math.hypot(x - before[k][0], y - before[k][1]) / STEP);
    });
    before = now;
  }
  assert.ok(fastest > 0.01 && fastest < 0.3, 'magnet speed ' + fastest);
  sim.S.bodies.length = 0;
  assert.deepEqual(at(), before);
});

test('Freeze stops the clock, and reduced motion keeps it slow', () => {
  const sim = scene(BREW_THEMES[0]);
  sim.S.freeze = true;
  for (let i = 0; i < 60 * 12; i++) sim.step(STEP);
  assert.ok(sim.S.tempo < 0.005, 'still moving at ' + sim.S.tempo);
  sim.S.freeze = false;
  sim.S.calm = true;
  for (let i = 0; i < 60 * 5; i++) sim.step(STEP);
  for (let i = 0; i < 60 * 30; i++) {
    sim.step(STEP);
    assert.ok(sim.S.tempo < 0.4, 'reduced motion runs at ' + sim.S.tempo);
  }
});

test('every behaviour a theme favours can be asked for', () => {
  for (const theme of BREW_THEMES)
    for (const move of [...Object.keys(theme.w), ...Object.keys(theme.flow)]) {
      const sim = scene(theme, 11);
      sim.play(move);
      for (let i = 0; i < 60 * 4; i++) sim.step(STEP);
      assert.ok(finite(sim), theme.id + ': ' + move + ' broke the scene');
    }
});

test('a theme change in mid-scene survives, both ways', () => {
  const sim = scene(BREW_THEMES[0]);
  for (const theme of [...BREW_THEMES, ...BREW_THEMES.toReversed()]) {
    sim.theme_(theme);
    for (let i = 0; i < 60 * 8; i++) sim.step(STEP);
    assert.ok(finite(sim) && sim.S.bodies.length > 0, 'broke on the way to ' + theme.id);
  }
});

test('the exported engine has its entry points', () => {
  assert.equal(typeof BrewEngine.create, 'function');
  assert.ok(Object.values(BREW_SHADERS).every((s) => typeof s === 'string' && s.length > 0));
});
