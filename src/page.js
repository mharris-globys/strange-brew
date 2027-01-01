/* The page around the engine: controls, keys, pointer. */
(function () {
  const $ = (i) => document.getElementById(i),
    T = BREW_THEMES,
    M = BREW_MOVES,
    opt = (el, v, t) => {
      const o = document.createElement('option');
      o.value = v;
      o.textContent = t;
      el.append(o);
    };
  for (const t of T) opt($('theme'), t.id, t.name);
  for (const k in M) opt($('move'), k, M[k]);
  const sorry = (t) => {
    for (const i of ['dock', 'name']) $(i).hidden = true;
    const m = document.createElement('div');
    m.className = 'msg';
    m.textContent = t;
    document.body.append(m);
  };
  let heard = '',
    failed = false,
    at = 0;
  const E = BrewEngine.create($('c'), {
    onMove(k) {
      heard = M[k];
    },
    onFail() {
      failed = true;
    },
    onLost() {
      sorry('Graphics were reset. Reload the page to carry on.');
    },
    onTheme(t) {
      at = T.indexOf(t);
      say(t);
    },
  });
  if (!E) {
    sorry(
      failed
        ? 'This device could not build the scene shaders, so there is nothing to show.'
        : 'This page needs WebGL 2, which this browser or device does not offer.',
    );
    return;
  }
  window.brew = E;
  let hush;
  const S = E.sim.S;
  const say = (t) => {
    $('nt').textContent = t.name;
    $('nn').textContent = t.note;
    $('name').classList.add('on');
    clearTimeout(hush);
    hush = setTimeout(() => $('name').classList.remove('on'), 6000);
  };
  const press = (b, v) => $(b).setAttribute('aria-pressed', v),
    freeze = (v) => {
      S.freeze = v;
      press('fr', v);
      $('fr').textContent = v ? 'Let it flow' : 'Freeze';
    };
  const theme = () => {
    const v = $('theme').value;
    if (v !== 'wander') at = T.findIndex((t) => t.id === v);
    E.theme(T[at].id);
    E.tour(v === 'wander');
    say(T[at]);
  };
  const play = () => {
    freeze(false);
    const v = $('move').value,
      l = Object.keys({ ...T[at].flow, ...T[at].w });
    E.sim.play(v === 'mix' ? l[Math.floor(Math.random() * l.length)] : v);
  };
  /* Reduce flashing: the engine holds the scene back where it would flash too much. Reduced motion always has it, so the button is
     then pressed and locked, and afterwards it is as it was */
  let less = E.cfg.calm;
  const flashing = () => {
    E.cfg.calm = less;
    press('rf', E.calmed());
    $('rf').disabled = S.calm;
    if (E.calmed()) $('note').hidden = true;
  };
  const motion = (v) => {
    S.calm = v;
    press('tm', v);
    flashing();
  };
  /* the ground follows the viewer's own light or dark setting unless one is picked */
  const night = matchMedia('(prefers-color-scheme:dark)'),
    el = document.documentElement;
  const ground = (now) => {
    const v = $('gnd').value,
      set = el.dataset.theme,
      light = v === 'auto' ? (set ? set === 'light' : !night.matches) : v === 'light';
    el.dataset.ground = light ? 'light' : 'dark';
    E.light(light, now);
  };
  $('gnd').onchange = () => ground();
  night.addEventListener('change', () => ground());
  new MutationObserver(() => ground()).observe(el, {
    attributes: true,
    attributeFilter: ['data-theme'],
  });
  const hasFlow = E.look.flow > 0;
  $('fl').hidden = !hasFlow;
  $('fl').onclick = () => {
    const v = E.look.flow ? 0 : 1;
    E.look.flow = v;
    press('fl', !!v);
  };
  $('theme').onchange = theme;
  $('move').onchange = () => {
    const v = $('move').value;
    $('go').textContent = v === 'mix' ? 'Play a behaviour' : 'Play: ' + M[v].toLowerCase();
    if (v !== 'mix') play();
  };
  $('speed').onchange = () => {
    S.speed = $('speed').value;
  };
  $('qual').onchange = () => E.setQuality($('qual').value);
  $('dock').onsubmit = (e) => {
    e.preventDefault();
    play();
  };
  $('fr').onclick = () => freeze(!S.freeze);
  $('nw').onclick = () => {
    E.sim.reset(T[at]);
  };
  $('rf').onclick = () => {
    less = !less;
    flashing();
    keep();
  };
  $('tm').onclick = () => motion(!S.calm);
  const timings = () => {
    const h = !$('hud').hidden;
    $('hud').hidden = h;
    press('th', !h);
  };
  $('th').onclick = timings;
  /* the panel shows itself once, then stays out of the way until asked for */
  let auto;
  const panel = (v) => {
    clearTimeout(auto);
    $('dock').hidden = !v;
    $('gear').setAttribute('aria-expanded', v);
    wake();
  };
  $('gear').onclick = () => panel($('dock').hidden);
  for (const e of ['pointerdown', 'focusin', 'pointermove'])
    $('dock').addEventListener(e, () => clearTimeout(auto));
  const root = document.documentElement,
    ask =
      (document.fullscreenEnabled || document.webkitFullscreenEnabled) &&
      (root.requestFullscreen || root.webkitRequestFullscreen),
    isFull = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
  const full = () => {
    if (!ask) return;
    const r = isFull()
      ? (document.exitFullscreen || document.webkitExitFullscreen).call(document)
      : ask.call(root, { navigationUI: 'hide' });
    if (r && r.catch) r.catch(() => {});
  };
  $('fs').hidden = !ask;
  $('fs').onclick = full;
  for (const e of ['fullscreenchange', 'webkitfullscreenchange'])
    document.addEventListener(e, () => press('fs', isFull()));
  let idle;
  const wake = () => {
    document.body.classList.remove('quiet');
    clearTimeout(idle);
    idle = setTimeout(() => {
      if ($('dock').hidden) document.body.classList.add('quiet');
    }, 3500);
  };
  for (const e of ['pointermove', 'pointerdown', 'keydown']) addEventListener(e, wake);
  wake();
  /* a short press splits, injects or adds; a drag stirs */
  let P = null;
  const c = $('c');
  c.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    P = { x: e.clientX, y: e.clientY, t: e.timeStamp, px: e.clientX, py: e.clientY, moved: false };
    try {
      c.setPointerCapture(e.pointerId);
    } catch {}
  });
  c.addEventListener('pointermove', (e) => {
    if (!P) return;
    if (Math.hypot(e.clientX - P.x, e.clientY - P.y) > 8) P.moved = true;
    if (P.moved && !S.freeze) {
      const a = E.world(P.px, P.py),
        b = E.world(e.clientX, e.clientY),
        dt = Math.max(0.008, (e.timeStamp - P.t) / 1000);
      E.sim.stir(b[0], b[1], ((b[0] - a[0]) / dt) * 0.8, ((b[1] - a[1]) / dt) * 0.8);
    }
    P.px = e.clientX;
    P.py = e.clientY;
    P.t = e.timeStamp;
  });
  c.addEventListener('pointerup', (e) => {
    const p = P;
    P = null;
    if (p && !p.moved) {
      if (S.freeze) freeze(false);
      const w = E.world(e.clientX, e.clientY);
      E.sim.poke(w[0], w[1]);
    }
  });
  c.addEventListener('pointercancel', () => {
    P = null;
  });
  addEventListener('keydown', (e) => {
    if (
      e.ctrlKey ||
      e.metaKey ||
      e.altKey ||
      (e.target.closest && e.target.closest('select,button'))
    )
      return;
    const k = e.key.toLowerCase();
    if (e.code === 'Space') {
      e.preventDefault();
      freeze(!S.freeze);
    } else if (k === 'f') full();
    else if (k === 'c') panel($('dock').hidden);
    else if (k === 't') timings();
    else if (k === 'p') play();
  });
  setInterval(() => {
    if ($('hud').hidden) return;
    const p = E.perf,
      r = E.res(),
      b = document.createElement('b');
    b.textContent = (1000 / p.ms).toFixed(0) + ' fps';
    $('hud').replaceChildren(b);
    for (const t of [
      'frame ' + p.ms.toFixed(1) + ' ms, p95 ' + E.p95().toFixed(1),
      'GPU ' +
        (p.gpu == null ? 'timer not available' : p.gpu.toFixed(1) + ' ms') +
        ', CPU ' +
        p.cpu.toFixed(1) +
        ' ms',
      'rendering ' + r[0] + ' x ' + r[1],
      S.bodies.length +
        ' bodies, ' +
        S.dots.length +
        ' bubbles, ' +
        (S.freeze
          ? 'frozen'
          : E.sim.mode !== 'vary'
            ? E.sim.mode + ' speed'
            : S.phase === 'hold'
              ? 'slow motion'
              : 'full speed') +
        (heard ? ', last: ' + heard.toLowerCase() : ''),
      E.soft ? 'software renderer: timings are not representative' : E.gpu,
    ]) {
      const d = document.createElement('div');
      d.textContent = t;
      $('hud').append(d);
    }
  }, 300);
  /* choices are kept in this browser */
  const ids = ['theme', 'speed', 'qual', 'gnd'],
    KEY = 'strange-brew';
  let kept = {};
  try {
    kept = JSON.parse(localStorage.getItem(KEY)) || {};
  } catch {}
  const keep = () => {
    try {
      localStorage.setItem(
        KEY,
        JSON.stringify({ ...Object.fromEntries(ids.map((i) => [i, $(i).value])), rf: less }),
      );
    } catch {}
  };
  for (const k of ids) {
    if ([...$(k).options].some((o) => o.value === kept[k])) $(k).value = kept[k];
    $(k).addEventListener('change', keep);
  }
  if (typeof kept.rf === 'boolean') less = kept.rf;
  const first = $('theme').value;
  if (first !== 'wander') at = T.findIndex((t) => t.id === first);
  else at = Math.floor(Math.random() * T.length);
  S.speed = $('speed').value;
  ground(true);
  E.setQuality($('qual').value);
  motion(matchMedia('(prefers-reduced-motion:reduce)').matches);
  E.reset(T[at].id);
  E.tour(first === 'wander');
  say(T[at]);
  /* it says so for as long as the first name stands there */
  $('note').hidden = E.calmed();
  setTimeout(() => $('note').classList.add('off'), 6000);
  E.start();
  auto = setTimeout(() => panel(false), 9000);
})();
