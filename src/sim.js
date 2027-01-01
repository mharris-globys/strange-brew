/* The oil itself. A body is a few round lobes joined by links that thin as they stretch. Behaviours are short tasks that
   move, add, cut and join lobes; everything rides on currents that never stop. Slow motion
   is the clock itself running slow, never the oil coming to rest. No drawing here. */
(function () {
  const TAU = Math.PI * 2,
    MAXL = 14,
    MAXD = 8;
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x)),
    mix = (a, b, t) => a + (b - a) * t;
  const sm = (a, b, x) => {
    const t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  function rng(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* constant speeds, as a share of the theme's full rate */
  const STEADY = { slow: 0.45, normal: 0.72, fast: 1.15 };
  const MAXJ = 12;
  function create(themes, opts) {
    let R = rng(opts.seed || 1),
      th = themes[0],
      hx = 1.33,
      hy = 0.75,
      nid = 1;
    const S = {
      t: 0,
      tempo: 0.06,
      phase: 'hold',
      left: 2,
      bodies: [],
      dots: [],
      tasks: [],
      plan: [],
      freeze: false,
      /* reduced motion */
      calm: false,
      /* nothing is held back for the sake of Reduce flashing. The engine sets it, see cfg in engine.js */
      full: false,
      /* 'theme': as the theme likes it. Or for all: 'slow', 'normal', 'fast', constant, and 'vary', fast and slow by turns */
      speed: 'theme',
      /* the theme's own rate, eased when the theme changes */
      rate: themes[0].speed,
      last: '',
      stir: null,
      jets: [],
      cur: [],
      slow: 0.12,
      len: 0,
      late: 0,
      fill: 1,
      focus: null,
      brake: 1,
      brakeTo: 1,
      aim: 0.06,
      kick: 0,
      wait: 0,
      wv: [],
      /* the magnets under the black fluid: x, y, reach, strength */
      mg: [
        [0, 0, 0.62, 0],
        [0, 0, 0.5, 0],
      ],
      pole: 0,
    };
    const U = (a, b) => a + (b - a) * R(),
      pick = (l) => l[Math.floor(R() * l.length)],
      sign = () => (R() < 0.5 ? -1 : 1);
    const weigh = (l) => {
      let s = 0;
      for (const x of l) s += x[1];
      s *= R();
      for (const x of l) if ((s -= x[1]) <= 0) return x[0];
      return l[0][0];
    };
    const hue = () => weigh(th.hues) + U(-0.03, 0.03);
    /* a hue well away from s, on the nearest turn of the ramp so blends pass through few colours */
    const other = (s) => {
      for (let i = 0; i < 12; i++) {
        const h = hue(),
          d = h - s - Math.round(h - s);
        if (Math.abs(d) > 0.13) return s + d;
      }
      return s + 0.3 * sign();
    };

    /* ---- parts ---- */
    const lobe = (x, y, r, s, op, bo) => {
      const a = U(0, TAU),
        e = U(0.02, 0.1);
      return {
        x,
        y,
        vx: 0,
        vy: 0,
        r,
        rt: r,
        s,
        st: s,
        op: op || 0,
        ot: null,
        mx: x + bo[0],
        my: y + bo[1],
        ex: 0,
        ey: 0,
        wx: 0,
        wy: 0,
        ax: 0,
        ay: 0,
        bx: 0,
        by: 0,
        va: 0,
        vb: 0,
        vc: 0,
        vd: 0,
        go: null,
        sx: Math.cos(a) * e,
        sy: Math.sin(a) * e,
        core: clamp(th.core + U(-0.35, 0.3), 0, 1),
        pin: null,
        to: null,
        h: U(0.15, 0.85),
        base: false,
        ph: U(0, TAU),
      };
    };
    const body = (L, K, x) => {
      const b = {
        id: nid++,
        L,
        K: K || [],
        T: [],
        cuts: [],
        inner: null,
        n0: 0,
        m: 1,
        k: 30,
        kt: 30,
        rough: 0,
        z: 1,
        off: null,
        home: null,
        busy: 0,
        mate: null,
        into: null,
        grp: 0,
        free: false,
        age: 0,
        dying: false,
        thin: false,
        clean: 0,
        spin: 0,
        dents: [],
        hard: R(),
        foam: th.petri ? 1 : 0,
        rest: th.rest * U(0, 2),
        ...x,
      };
      b.k = b.kt = tight(b);
      S.bodies.push(b);
      return b;
    };
    const link = (a, b, o) => ({ a, b, w: 1, rm: -1, rest: dist(a, b), gone: false, ...o });
    const tight = (b) => {
      let m = 0,
        w = 0;
      for (const l of b.L) {
        const r = Math.max(l.r, l.rt);
        m += r * r;
        w += r;
      }
      return clamp(8.5 / Math.max(m / Math.max(w, 1e-4), 0.01), 20, 220);
    };
    const area = (b) => {
      let a = 0;
      for (const l of b.L) a += l.rt * l.rt;
      return a * Math.PI;
    };
    const centre = (b) => {
      let x = 0,
        y = 0,
        w = 0;
      for (const l of b.L) {
        const m = l.r * l.r + 1e-6;
        x += l.x * m;
        y += l.y * m;
        w += m;
      }
      return { x: x / w, y: y / w };
    };
    const biggest = (b) => b.L.reduce((a, l) => (l.r > a.r ? l : a), b.L[0]);
    const alive = (b) => S.bodies.includes(b);
    const drop = (b) => {
      const i = S.bodies.indexOf(b);
      if (i >= 0) S.bodies.splice(i, 1);
    };
    const dot = (x, y, r, s, op, vx, vy) => {
      const d = {
        x,
        y,
        vx: vx || 0,
        vy: vy || 0,
        r: 0,
        rt: r,
        s,
        op: op || 0,
        sd: R() * 9,
        front: R() < 0.55,
        a: 1,
        host: null,
      };
      S.dots.push(d);
      return d;
    };
    const task = (f) => S.tasks.push({ t: 0, f });
    /* a push on the oil inside the bodies: it moves colour, never the outline. hue and op, when given, are mixed in as it goes */
    const jet = (x, y, r, fx, fy, spin, life, hue, op) => {
      if (S.jets.length >= MAXJ) S.jets.shift();
      S.jets.push({
        x,
        y,
        r,
        fx,
        fy,
        spin,
        life,
        left: life,
        hue: hue || 0,
        op: op || 0,
        dye: hue == null && op == null ? 0 : 3,
      });
    };
    const free = (f) =>
      S.bodies.filter((b) => !b.busy && !b.dying && !b.thin && b.age > 0.15 && (!f || f(b)));
    /* the more central of two, so most of the action is in view */
    const pickc = (l) => {
      const f = (b) => {
          const c = centre(b),
            o = S.focus;
          return (
            Math.hypot(c.x / hx, c.y / hy) -
            biggest(b).r * 0.8 +
            (o ? Math.min(1, Math.hypot(c.x - o.x, c.y - o.y)) * 0.8 : 0)
          );
        },
        a = pick(l),
        b = pick(l),
        c = pick(l),
        n = f(a) < f(b) ? a : b;
      return f(c) < f(n) ? c : n;
    };
    const onscreen = (b) => {
      const c = centre(b);
      return Math.abs(c.x) < hx * 0.93 && Math.abs(c.y) < hy * 0.93;
    };

    const comp = (b, from, skip) => {
      const seen = new Set([from]),
        q = [from];
      while (q.length) {
        const l = q.pop();
        for (const k of b.K)
          if (k !== skip) {
            const o = k.a === l ? k.b : k.b === l ? k.a : null;
            if (o && !seen.has(o)) {
              seen.add(o);
              q.push(o);
            }
          }
      }
      return seen;
    };
    /* let one lobe swallow another, keeping the amount of oil */
    const absorb = (b, l, into, secs) => {
      const r0 = l.r,
        a = into.rt;
      into.rt = Math.hypot(into.rt, l.rt);
      /* whatever hung on the one that goes hangs on the other from now on. Its own link shrinks with it, which is not a neck breaking */
      const moved = [];
      for (const k of b.K) {
        if (k.a !== l && k.b !== l) continue;
        const o = k.a === l ? k.b : k.a;
        if (o === into) k.keep = 1e9;
        else {
          if (k.a === l) k.a = into;
          else k.b = into;
          k.rest = dist(o, into);
          k.keep = S.t + secs + 0.5;
          moved.push([k, k.rest]);
        }
      }
      task((t) => {
        if (!alive(b) || !b.L.includes(l) || !b.L.includes(into)) return true;
        const u = clamp(t / secs, 0, 1);
        l.rt = l.r = r0 * (1 - sm(0.1, 1, u));
        for (const [k, d] of moved)
          if (b.K.includes(k)) k.rest = mix(d, Math.min(d, (k.a.r + k.b.r) * 0.9), sm(0, 1, u));
        l.x = mix(l.x, into.x, 0.03 + 0.12 * u);
        l.y = mix(l.y, into.y, 0.03 + 0.12 * u);
        if (u < 1) return false;
        for (const k of b.K) {
          if (k.a === l) k.a = into;
          if (k.b === l) k.b = into;
        }
        b.K = b.K.filter((k) => k.a !== k.b);
        b.L.splice(b.L.indexOf(l), 1);
        return true;
      });
    };
    const simple = (b, n) => {
      while (b.L.length > n) {
        let best = null;
        for (const k of b.K)
          if (!best || Math.min(k.a.r, k.b.r) < Math.min(best.a.r, best.b.r)) best = k;
        if (!best) break;
        const s = best.a.r < best.b.r ? best.a : best.b,
          g = s === best.a ? best.b : best.a;
        g.rt = Math.hypot(g.rt, s.rt);
        for (const k of b.K) {
          if (k.a === s) k.a = g;
          if (k.b === s) k.b = g;
        }
        b.K = b.K.filter((k) => k.a !== k.b);
        b.L.splice(b.L.indexOf(s), 1);
      }
    };

    /* cut the neck: two bodies, each with a pointed end that draws back in */
    const part = (b, k) => {
      const A = comp(b, k.a, k),
        mid = { x: (k.a.x + k.b.x) / 2, y: (k.a.y + k.b.y) / 2 };
      const La = b.L.filter((l) => A.has(l)),
        Lb = b.L.filter((l) => !A.has(l));
      const Ka = b.K.filter((x) => x !== k && A.has(x.a)),
        Kb = b.K.filter((x) => x !== k && !A.has(x.a));
      drop(b);
      const wasPool = b.pool;
      const o = {
        pool: false,
        off: b.off,
        z: b.z,
        age: 1,
        rest: b.rest,
        clean: b.clean,
        foam: b.foam,
        apart: th.sticky ? Math.max(b.apart || 0, S.t + 2.5) : b.apart,
      };
      const pa = body(La, Ka, o),
        pb = body(Lb, Kb, { ...o });
      if (wasPool) for (const p of [pa, pb]) p.pool = p.L.some((l) => l.base);
      for (const T of b.T) (A.has(T.l) ? pa : pb).T.push(T);
      for (const [p, l] of [
        [pa, k.a],
        [pb, k.b],
      ]) {
        const dx = mid.x - l.x,
          dy = mid.y - l.y;
        const o2 = l === k.a ? k.b : k.a;
        p.k = b.k;
        p.T.push({
          l,
          dx,
          dy,
          f: 1,
          neck: Math.min(l.r, o2.r * 1.5) * 0.82 * Math.min(1, k.w * 1.6),
          rm: k.rm,
        });
        jet(mid.x - dx * 0.3, mid.y - dy * 0.3, l.r * 0.5, -dx * 5, -dy * 5, 0, 0.35);
        const d = Math.hypot(dx, dy) || 1;
        p.home = centre(p);
        p.home.x -= (dx / d) * 0.1;
        p.home.y -= (dy / d) * 0.1;
      }
      return [pa, pb];
    };
    const beads = (k, n) => {
      if (th.petri) return;
      for (let i = 0; i < n; i++) {
        const t = n === 1 ? 0.5 : 0.36 + (0.28 * i) / (n - 1);
        dot(
          mix(k.a.x, k.b.x, t),
          mix(k.a.y, k.b.y, t),
          U(0.009, 0.022),
          mix(k.a.s, k.b.s, t),
          0.2,
          U(-0.03, 0.03),
          U(-0.03, 0.03),
        );
      }
    };

    /* ---- currents. Each is a velocity at every point of the scene, and each travels: a front reaches one place before another ---- */
    const F = [0, 0, 0],
      NR = 10,
      RC = Array.from({ length: NR }, (_, i) => Math.cos((i * TAU) / NR)),
      RS = Array.from({ length: NR }, (_, i) => Math.sin((i * TAU) / NR));
    /* eddies: small turning motions that ride on a current and outlast it a little. Each row: direction, how fine, drift, phase */
    const ED = [
      [0.94, 0.34, 5.2, 0.9, 0.3],
      [-0.42, 0.91, 6.9, -1.2, 2.1],
      [0.71, -0.7, 9.1, 1.6, 4.4],
      [0.17, 0.98, 11.8, -1.9, 1.2],
      [-0.99, 0.12, 8.0, 1.4, 5.3],
    ];
    const current = (x, y, self) => {
      /* the one that is always there: slow turning cells, the same everywhere in time, so nothing ever quite rests */
      const t = S.t,
        a1 = 1.55 * x + 0.13 * t,
        b1 = 1.9 * y - 0.09 * t + 1.3,
        a2 = 2.7 * x - 0.17 * t + 4,
        b2 = 1.35 * y + 0.12 * t;
      let vx =
          0.062 * 1.9 * Math.sin(a1) * Math.cos(b1) + 0.05 * 1.35 * Math.cos(a2) * Math.cos(b2),
        vy = -0.062 * 1.55 * Math.cos(a1) * Math.sin(b1) + 0.05 * 2.7 * Math.sin(a2) * Math.sin(b2);
      const g = (S.calm ? 0.45 : 1) * (self && self.foam ? 0.3 : 1);
      let rough = 0;
      /* a dish rocked by hand: it slops from side to side, one end before the other, and swirls one way, then back */
      if (th.rock) {
        const w = 0.2 * Math.sin(t * 0.85 - x * 0.9 + 0.6 * Math.sin(t * 0.13)) * g,
          o = 0.2 * Math.sin(t * 0.31 + 0.5 * Math.hypot(x, y)) * g,
          a = t * 0.07;
        vx += w * Math.cos(a) - y * o;
        vy += w * Math.sin(a) * 0.8 + x * o;
        rough += 0.06;
      } /* foam is not thrown about by its own burst */
      for (const c of S.cur) {
        F[0] = F[1] = F[2] = 0;
        c.at(x, y);
        vx += F[0] * g;
        vy += F[1] * g;
        rough += F[2] * g;
      }
      /* a driven body parts the oil ahead of it, sends it round both sides and draws the rest along behind */
      for (const b of S.bodies)
        if (b.push && b !== self && b.c) {
          const p = b.push,
            dx = x - b.c.x,
            dy = y - b.c.y,
            r = Math.hypot(dx, dy) || 1e-4,
            v = Math.hypot(p.x, p.y);
          if (v < 0.02 || r > 1.6) continue;
          const nx = p.x / v,
            ny = p.y / v,
            q = p.r,
            al = dx * nx + dy * ny,
            ac = dx * -ny + dy * nx;
          if (r < q) {
            vx += p.x * 0.8;
            vy += p.y * 0.8;
          } else {
            const k = (v * q * q) / (r * r),
              c = al / r;
            vx += k * ((2 * c * dx) / r - nx);
            vy += k * ((2 * c * dy) / r - ny);
          }
          if (al < 0) {
            const w =
              v * 0.55 * Math.exp(-((ac / q) ** 2) + al / (2.4 * q)) * sm(q * 0.6, q * 1.3, r);
            vx += nx * w;
            vy += ny * w;
            rough += w * 0.9;
          } else rough += v * 0.35 * Math.exp(-r / (q * 1.2));
        }
      if (rough > 0.015) {
        rough = Math.min(rough, 0.75);
        for (const e of ED) {
          const a = rough * 0.62 * Math.cos((e[0] * x + e[1] * y) * e[2] + e[3] * t * 1.6 + e[4]);
          vx -= e[1] * a;
          vy += e[0] * a;
        }
      }
      return [vx, vy];
    };
    const flowing = (life, at, extra) => {
      const c = { t: 0, life, at, ...extra };
      S.cur.push(c);
      if (S.cur.length > 4) S.cur.shift();
      return c;
    };
    const drive = (b, vx, vy, life, rise) => {
      b.push = {
        x: 0,
        y: 0,
        vx,
        vy,
        t: 0,
        life,
        rise: rise == null ? 0.25 : rise,
        r: Math.sqrt(area(b) / Math.PI) * 1.12,
      };
      b.home = null;
      b.busy = 1;
      b.hard = 2;
    };
    /* a ring of push, spreading out from where something burst */
    const ring = (x0, y0, r0, amp) => {
      const c = flowing(1.5, (x, y) => {
        const dx = x - x0,
          dy = y - y0,
          r = Math.hypot(dx, dy) || 1e-4,
          d = r0 + 0.95 * c.t - r;
        if (d < -0.1) return;
        const e =
          (amp * sm(-0.1, 0.06, d) * Math.exp(-Math.max(0, d) / 0.4) * (1 - sm(0.7, 1.5, c.t))) /
          (1 + r * 0.7);
        F[0] = (dx / r) * e;
        F[1] = (dy / r) * e;
        F[2] = e * 0.9;
      });
      return c;
    };
    /* oil fed in through an edge as one ragged stream: thick and thin, snaking, and torn into pieces by the turbulence it makes */
    const feed = (e, n, rmax, v, s) => {
      const bo = [0, 0],
        turn = U(0, TAU),
        bow = U(-0.3, 0.3),
        a0 = Math.atan2(e.ny, e.nx),
        mk = (i) => {
          const r = i ? rmax * (i % 2 ? U(0.34, 0.6) : U(0.5, 0.9)) : rmax,
            a = a0 + bow + 0.38 * Math.sin(i * 1.35 + turn),
            o = i ? U(-0.35, 0.35) * r : 0,
            q = lobe(
              e.x - e.nx * r * 1.2 - e.ny * o,
              e.y - e.ny * r * 1.2 + e.nx * o,
              r,
              s + i * 0.035 * (turn > 3 ? 1 : -1),
              0.35,
              bo,
            ),
            vv = v * U(0.85, 1.15);
          q.core = U(0.5, 1);
          q.go = {
            x: Math.cos(a) * vv,
            y: Math.sin(a) * vv,
            t: 0,
            tau: U(0.75, 1.15) * (i ? 1 : 1.2),
          };
          q.vx = q.go.x;
          q.vy = q.go.y;
          q.ex = U(-0.2, 0.2);
          q.ey = U(-0.2, 0.2);
          q.va = U(-2, 2);
          q.vb = U(-2, 2);
          q.vc = U(-2, 2);
          return q;
        };
      const b = body([mk(0)], [], { off: bo, busy: 1, age: 1, z: 1, clean: 0.6 });
      b.push = {
        x: 0,
        y: 0,
        vx: e.nx * v * 0.8,
        vy: e.ny * v * 0.8,
        t: 0,
        life: 0.9,
        rise: 0.05,
        r: rmax * 1.1,
        soft: true,
      };
      let last = b.L[0],
        i = 1,
        done = 0;
      task((t) => {
        if (!alive(b)) return true;
        const out = (last.x - e.x) * e.nx + (last.y - e.y) * e.ny;
        if (i < n && out > -last.r * 0.35) {
          const q = mk(i++),
            k = link(last, q, { rest: (last.rt + q.rt) * 0.8 });
          b.L.push(q);
          b.K.push(k);
          const at = t + U(0.5, 1.5);
          if (R() < 0.75)
            task((x) => {
              if (x < at - t) return false;
              if (!b.K.includes(k) && !S.bodies.some((o) => o.K.includes(k))) return true;
              k.rest = (k.a.rt + k.b.rt) * mix(0.8, 1.75, sm(at - t, at - t + 0.6, x));
              return x > at - t + 0.7;
            });
          last = q;
          for (let j = 0; j < 4; j++) {
            const a = a0 + U(-0.9, 0.9),
              w = v * U(0.5, 1.3);
            dot(
              q.x + U(-1, 1) * q.r,
              q.y + U(-1, 1) * q.r,
              U(0.007, 0.03),
              q.s + U(-0.05, 0.1),
              0.2,
              Math.cos(a) * w,
              Math.sin(a) * w,
            );
          }
        }
        if (i >= n && !done) done = t;
        if (t > 4 || (done && t > done + 0.35)) {
          b.busy = 0;
          return true;
        }
        return false;
      });
      return b;
    };
    /* two that may become one: not more than the picture or the shader can take */
    const fits = (a, b) => a.L.length + b.L.length <= 11 && area(a) + area(b) < th.sticky;
    const crowd = () =>
      S.bodies.filter((b) => !b.thin && !b.dying).length - (th.big[0] + th.big[1]) / 2;
    /* oil driven in from outside: starts beyond the edge and is carried in to a given depth */
    const pour = (x, y, nx, ny, r, v, depth, s, wait) =>
      task((t) => {
        if (t < wait) return false;
        const b = newBody(x - nx * r * 1.25, y - ny * r * 1.25, r * 0.88, R() < 0.65, 0.4);
        b.z = 1;
        for (const l of b.L) {
          l.va = U(-2, 2);
          l.vb = U(-2, 2);
          l.vc = U(-2, 2);
          l.ex = U(-0.2, 0.2);
        }
        if (s != null) {
          const d = s - b.L[0].s;
          for (const l of b.L) {
            l.s += d;
            l.st += d;
          }
        }
        b.age = 1;
        for (const l of b.L) {
          l.vx = nx * v;
          l.vy = ny * v;
        }
        drive(b, nx * v, ny * v, Math.max(0.5, (depth + r * 2) / v), 0.01);
        for (let i = 0; i < 5; i++)
          dot(
            x + U(-1, 1) * r * ny,
            y + U(-1, 1) * r * nx,
            U(0.01, 0.03),
            b.L[0].s,
            0.4,
            nx * v * U(0.8, 1.4),
            ny * v * U(0.8, 1.4),
          );
        return true;
      });
    const edge = (side) => {
      const s =
        side == null
          ? weigh([
              [0, 1.4],
              [1, 1.4],
              [2, 0.8],
              [3, 0.8],
            ])
          : side;
      let best = null,
        bs = -9;
      for (let i = 0; i < 6; i++) {
        const u = U(-0.72, 0.72),
          e =
            s < 2
              ? { x: s ? hx : -hx, y: u * hy, nx: s ? -1 : 1, ny: 0 }
              : { x: u * hx, y: s === 2 ? hy : -hy, nx: 0, ny: s === 2 ? -1 : 1 },
          g = room(e.x, e.y);
        if (g > bs) {
          bs = g;
          best = e;
        }
      }
      const a = Math.atan2(U(-0.35, 0.35) * hy - best.y, U(-0.35, 0.35) * hx - best.x);
      best.side = s;
      best.nx = Math.cos(a);
      best.ny = Math.sin(a);
      return best;
    };

    /* ---- behaviours. Each starts itself and returns true, or false if the scene has nothing for it to work on ---- */
    const near = (f) => {
      const l = free((b) => !(b.apart > S.t) && (!f || f(b)));
      let best = null,
        bd = 9;
      for (let i = 0; i < l.length; i++)
        for (let j = i + 1; j < l.length; j++) {
          if (l[i].L.length + l[j].L.length > 9) continue;
          for (const a of l[i].L)
            for (const b of l[j].L) {
              const d = dist(a, b) - a.r - b.r + R() * 0.12;
              if (d < bd && !a.pin && !b.pin) {
                bd = d;
                best = [l[i], l[j], a, b];
              }
            }
        }
      return best;
    };
    const fuse = (A, B, a, b, round, rate) => {
      drop(A);
      drop(B);
      const C = body([...A.L, ...B.L], [...A.K, ...B.K], {
        off: A.off,
        z: 1,
        age: 1,
        busy: 1,
        rest: (A.rest + B.rest) / 2,
        clean: Math.min(A.clean, B.clean),
        foam: A.foam && B.foam ? 1 : 0,
        apart: Math.max(A.apart || 0, B.apart || 0),
      });
      C.n0 = A.L.length;
      C.m = 0;
      C.k = C.kt = Math.min(A.k, B.k);
      C.T = [...A.T, ...B.T];
      C.hold = true;
      const k = link(a, b, { w: 0.05, rm: 0 });
      C.K.push(k);
      {
        const d = dist(a, b) || 1,
          ux = (b.x - a.x) / d,
          uy = (b.y - a.y) / d,
          r = Math.min(a.r, b.r),
          cx = a.x + ux * a.r,
          cy = a.y + uy * a.r,
          w = a.r > b.r ? 1 : -1;
        jet(cx, cy, r * 0.55, ux * w * 1.5, uy * w * 1.5, 0, 1.5);
        jet(cx - uy * r * 0.5, cy + ux * r * 0.5, r * 0.45, 0, 0, w * 1.3, 1.5);
        jet(cx + uy * r * 0.5, cy - ux * r * 0.5, r * 0.45, 0, 0, -w * 1.3, 1.5);
      }
      const turn = Math.round(a.s - b.s);
      if (turn)
        for (const l of B.L) {
          l.s += turn;
          l.st += turn;
        }
      const q0 = rate || 1,
        d0 = th.sticky ? dist(a, b) : a.r + b.r;
      if (rate)
        for (const l of [a, b]) {
          l.va += U(-1.4, 1.4);
          l.vb += U(-1.4, 1.4);
          l.vc += U(-1.6, 1.6);
        }
      task((t) => {
        if (!alive(C)) return true;
        t *= q0;
        if (th.sticky) {
          /* the neck grows from the moment they touch, and evenly: its width goes with one over the sharpness */
          const s = sm(0, 0.8, t);
          C.m = C.k < 250 ? (260 - 1 / (1 / 260 + (1 / C.k - 1 / 260) * s)) / (260 - C.k) : s;
        } else C.m = sm(0.35, 1.0, t);
        const t1 = th.sticky ? t + 0.3 : t;
        k.w = 0.05 + 0.95 * sm(0.3, 0.9, t1);
        k.rest = mix(d0, (a.r + b.r) * (round ? 0.45 : 0.86), sm(0.3, 1.3, t1));
        if (t < 1.3) return false;
        C.n0 = 0;
        C.m = 1;
        C.busy = 0;
        C.hold = false;
        if (round) {
          const s = a.base ? b : b.base ? a : a.r < b.r ? a : b;
          absorb(C, s, s === a ? b : a, 1.1 / q0);
        }
        return true;
      });
      return C;
    };
    const together = (A, B, a, b, done) => {
      A.busy = B.busy = 1;
      A.mate = B;
      B.mate = A;
      const k = Math.min(A.k, B.k);
      A.kt = B.kt = k;
      A.hold = B.hold = true;
      task((t, dt) => {
        if (!alive(A) || !alive(B)) {
          A.busy = B.busy = 0;
          A.mate = B.mate = null;
          return true;
        }
        const d = dist(a, b),
          gap = d - a.r - b.r,
          ux = (b.x - a.x) / d,
          uy = (b.y - a.y) / d,
          v = clamp(gap * 2.2 + 0.1, 0.07, 0.6),
          ma = area(A),
          mb = area(B),
          w = mb / (ma + mb);
        for (const l of A.L) {
          l.vx += (ux * v * w * 1.4 - l.vx) * Math.min(1, dt * 7);
          l.vy += (uy * v * w * 1.4 - l.vy) * Math.min(1, dt * 7);
        }
        for (const l of B.L) {
          l.vx += (-ux * v * (1 - w) * 1.4 - l.vx) * Math.min(1, dt * 7);
          l.vy += (-uy * v * (1 - w) * 1.4 - l.vy) * Math.min(1, dt * 7);
        }
        A.home = B.home = null;
        if (gap < 0.004) {
          A.mate = B.mate = null;
          A.hold = B.hold = false;
          done();
          return true;
        }
        if (t > 3.5) {
          A.busy = B.busy = 0;
          A.mate = B.mate = null;
          A.hold = B.hold = false;
          return true;
        }
        return false;
      });
    };
    /* pull a round body out into two lobes, so there is a neck to work with */
    const lengthen = (b, ang) => {
      const l = biggest(b),
        a = ang == null ? U(0, TAU) : ang,
        r = l.r,
        f = U(0.42, 0.58);
      const n = lobe(
        l.x + Math.cos(a) * r * 0.1,
        l.y + Math.sin(a) * r * 0.1,
        r * 0.3,
        l.s + U(0.06, th.spread) * sign(),
        l.op,
        b.off,
      );
      n.mx = l.mx + n.x - l.x;
      n.my = l.my + n.y - l.y;
      n.rt = r * Math.sqrt(f) * 1.02;
      l.rt = r * Math.sqrt(1 - f) * 1.02;
      b.L.push(n);
      const k = link(l, n, { rest: r * 0.4 });
      b.K.push(k);
      return k;
    };
    /* two magnets wander under the scene, slowly and each on its own path. Fluid that drifts over one rises there and sinks behind it */
    const magnets = () => {
      const t = S.t * 0.1,
        a = S.pole;
      for (let i = 0; i < 2; i++) {
        const m = S.mg[i],
          s = i ? -1 : 1;
        m[0] =
          hx * s * (0.42 + 0.34 * Math.sin(t * 0.83 + a + i * 2.1)) * Math.cos(t * 0.31 + a * 1.7);
        m[1] = hy * 0.62 * Math.sin(t * (0.57 + 0.16 * i) + a * 2.3 + i * 2.6);
        m[3] = 0.86 + 0.14 * Math.sin(t * (1.9 + 0.7 * i) + a);
      }
    };
    const wave = (o) => {
      if (S.wv.length >= 3) return false;
      o.t = 0;
      S.wv.push(o);
      task((t, dt) => {
        o.t = t;
        o.r += o.v * dt;
        if (t < o.T) return false;
        const i = S.wv.indexOf(o);
        if (i >= 0) S.wv.splice(i, 1);
        return true;
      });
      return true;
    };
    const E = {
      /* a front crosses the whole scene and carries what it meets; ahead of it nothing has changed yet */
      tide(o) {
        const a =
            o && o.ang != null
              ? o.ang
              : (R() < 0.5 ? 0 : Math.PI) + (R() < 0.75 ? U(-0.45, 0.45) : U(0.9, 1.5) * sign()),
          nx = Math.cos(a),
          ny = Math.sin(a),
          L = hx * Math.abs(nx) + hy * Math.abs(ny),
          T = U(1.9, 2.7) * (0.45 + (0.55 * L) / hx),
          V = (2 * L + 0.5) / T,
          A = (V * U(0.45, 0.56)) / Math.max(1, th.speed) ** 0.6,
          p1 = U(0, TAU),
          p2 = U(0, TAU),
          w = U(0.4, 0.62),
          bow = U(-0.22, 0.22);
        const c = flowing(
          T + 1.6,
          (x, y) => {
            const s = x * nx + y * ny,
              q = -x * ny + y * nx,
              d =
                -L -
                0.3 +
                V * c.t +
                0.13 * Math.sin(q * 2.7 + p1) +
                0.05 * Math.sin(q * 6.1 + p2) +
                bow * q * q -
                s;
            if (d < -0.12) return;
            const e = A * sm(-0.12, 0.1, d) * Math.exp(-Math.max(0, d) / w),
              l = 0.45 * e * Math.sin(s * 3.1 + q * 2 + p2);
            F[0] = nx * e - ny * l;
            F[1] = ny * e + nx * l;
            F[2] =
              A *
              0.62 *
              sm(-0.12, 0.15, d) *
              Math.exp(-Math.max(0, d) / 1.1) *
              (1 - sm(T, T + 1.6, c.t));
          },
          {
            focus: () => {
              const s = -L + V * c.t;
              return s < L ? { x: nx * s, y: ny * s } : null;
            },
          },
        );
        /* it brings oil in behind it, since it takes some away */
        const n = clamp(Math.round(2.4 - crowd() * 0.5), 1, 4);
        for (let i = 0; i < n; i++) {
          const q = U(-0.8, 0.8) * (hy * Math.abs(nx) + hx * Math.abs(ny)),
            side = Math.abs(nx) * hy > Math.abs(ny) * hx,
            x = side ? -Math.sign(nx) * hx : clamp(-ny * q, -hx, hx),
            y = side ? clamp(nx * q, -hy, hy) : -Math.sign(ny) * hy;
          pour(
            x,
            y,
            nx,
            ny,
            mix(th.size[0], th.size[1], R()) * 0.95,
            A * U(0.8, 1.05),
            U(0.1, 0.8),
            null,
            0.15 + U(0.1, 0.35) * i,
          );
        }
        return true;
      },
      /* oil forced in from an edge: one stream, several edges at once, or a cloud of ink. What was there makes way */
      flood(kind) {
        const over = crowd();
        if (over > 5) return false;
        const k =
          typeof kind === 'string'
            ? kind
            : weigh([
                ['stream', 1.5],
                ['many', over < 2 ? 1.2 : 0.2],
                ['ink', S.calm || !th.w.bloom ? 0 : 0.5 + th.w.bloom * 0.5],
              ]);
        if (k === 'many') {
          const s0 = Math.floor(R() * 4),
            n = 3 + (R() < 0.5 ? 1 : 0);
          for (let i = 0; i < n; i++) {
            const e = edge([0, 2, 1, 3][(s0 + i) % 4]),
              r = mix(th.size[0], th.size[1], U(0.3, 0.75)),
              w = i * U(0.08, 0.3);
            flowing(1.8, (x, y) => {
              const d = Math.hypot(x - e.x, y - e.y);
              F[2] = 0.6 * Math.exp(-d / 0.45);
            });
            task((t) => {
              if (t < w) return false;
              feed(e, 2 + Math.floor(R() * 3), r, U(0.85, 1.2), hue());
              return true;
            });
          }
          return true;
        }
        const e = edge(),
          sp = U(0.17, 0.24),
          A = U(0.95, 1.2),
          dep = U(1.1, 1.7);
        const c = flowing(
          3,
          (x, y) => {
            const dx = x - e.x,
              dy = y - e.y,
              al = dx * e.nx + dy * e.ny,
              ac = -dx * e.ny + dy * e.nx;
            if (al < -0.3) return;
            const w = sp + 0.42 * Math.max(0, al),
              f =
                (sm(-0.15, 0.1, 0.1 + dep * (1 - Math.exp(-c.t * 1.25)) - al) *
                  Math.exp(-((ac / w) ** 2)) *
                  (1 - sm(1.2, 3, c.t)) *
                  A) /
                (1 + 0.8 * Math.max(0, al)),
              l = f * 0.75 * (ac / w);
            F[0] = e.nx * f - e.ny * l;
            F[1] = e.ny * f + e.nx * l;
            F[2] = f * 0.95;
          },
          {
            focus: () => {
              const d = 0.1 + dep * (1 - Math.exp(-c.t * 1.25));
              return { x: e.x + e.nx * d, y: e.y + e.ny * d };
            },
          },
        );
        if (k === 'ink') {
          const r = clamp(th.size[1] * U(0.75, 0.95), 0.2, 0.3),
            b = newBody(e.x - e.nx * r * 1.2, e.y - e.ny * r * 1.2, r, false, 0.8),
            d = U(0.32, 0.6);
          b.z = 1;
          b.age = 1;
          E.bloom(b, {
            x: e.x + e.nx * d,
            y: e.y + e.ny * d,
            vx: e.nx * U(0.2, 0.34),
            vy: e.ny * U(0.2, 0.34),
          });
          b.push = {
            x: 0,
            y: 0,
            vx: e.nx * 0.7,
            vy: e.ny * 0.7,
            t: 0,
            life: 1.9,
            rise: 0.1,
            r: r * 1.3,
            soft: true,
          };
          return true;
        }
        const n = clamp(Math.round(U(5, 9) - over * 0.5), 4, 9),
          s = hue();
        feed(e, n, mix(th.size[0], th.size[1], U(0.45, 0.8)), A * 1.25, s);
        if (R() < 0.6) {
          const o = {
            ...e,
            x: e.x + e.ny * U(0.12, 0.25) * sign(),
            y: e.y + e.nx * U(0.12, 0.25) * sign(),
          };
          task((t) => {
            if (t < 0.35) return false;
            feed(
              o,
              3 + Math.floor(R() * 2),
              mix(th.size[0], th.size[1], U(0, 0.35)),
              A * 1.1,
              s + U(0.08, 0.2) * sign(),
            );
            return true;
          });
        }
        for (let i = 0; i < 16; i++) {
          const a = U(-0.5, 0.5),
            v = A * U(0.6, 1.5),
            ca = Math.cos(a),
            sa = Math.sin(a);
          dot(
            e.x,
            e.y,
            U(0.008, 0.034),
            s + U(-0.08, 0.12),
            0.4,
            (e.nx * ca - e.ny * sa) * v,
            (e.nx * sa + e.ny * ca) * v,
          );
        }
        return true;
      },
      /* one large body is forced across; everything else moves because of it */
      plow(b0) {
        const l = b0
          ? [b0]
          : free(
              (b) =>
                !b.L.some((q) => q.pin) &&
                b.L.length < 5 &&
                Math.sqrt(area(b) / Math.PI) > mix(th.size[0], th.size[1], 0.45),
            );
        let b = l.length ? l.reduce((a, x) => (area(x) > area(a) ? x : a)) : null;
        if (!b) {
          if (crowd() > 4) return false;
          const e = edge(),
            r = th.size[1] * U(0.85, 1.05);
          pour(e.x, e.y, e.nx, e.ny, r, U(0.8, 1), U(1, 1.6), null, 0);
          return true;
        }
        const c = centre(b),
          tx = -Math.sign(c.x || sign()) * U(0.35, 0.8) * hx,
          ty = (Math.abs(c.y) > 0.25 * hy ? -Math.sign(c.y) * U(0, 0.6) : U(-0.6, 0.6)) * hy,
          d = Math.hypot(tx - c.x, ty - c.y) || 1,
          v = U(0.72, 0.98);
        b.z = 1;
        drive(b, ((tx - c.x) / d) * v, ((ty - c.y) / d) * v, d / v + 0.35, 0.35);
        const g = biggest(b);
        jet(g.x, g.y, g.r * 0.6, ((tx - c.x) / d) * 1.3, ((ty - c.y) / d) * 1.3, sign() * 0.5, 1.4);
        return true;
      },
      /* the film is drawn thin at one spot, its colours run down to grey, and it splits along a line that opens into a hole */
      tear() {
        let x = 0,
          y = 0,
          bs = -9;
        for (let i = 0; i < 14; i++) {
          const px = U(-0.85, 0.85) * hx,
            py = U(-0.8, 0.8) * hy;
          let g = 1;
          for (const b of S.bodies)
            for (const l of b.L) g = Math.min(g, Math.hypot(l.x - px, l.y - py) - l.r);
          for (const o of S.wv) g = Math.min(g, Math.hypot(o.x - px, o.y - py) - 0.2);
          g += R() * 0.25;
          if (g > bs) {
            bs = g;
            x = px;
            y = py;
          }
        }
        if (bs < 0.16 || !wave({ x, y, r: 0, v: 0, w: U(0.2, 0.34), k: 0, T: 5.5, a: 0.92 }))
          return false;
        const a = U(0, TAU),
          size = mix(th.size[0], th.size[1], R()),
          o = S.wv[S.wv.length - 1];
        let done = false;
        task((t, dt) => {
          const v = current(o.x, o.y, null);
          o.x += v[0] * dt;
          o.y += v[1] * dt;
          if (t > 5.4) return true;
          if (done || t < 1.7) return false;
          done = true;
          const bo = [0, 0],
            q = lobe(o.x, o.y, 0.014, R(), 0.6, bo),
            e = U(0.55, 0.66);
          q.rt = size;
          q.ex = e * Math.cos(2 * a);
          q.ey = e * Math.sin(2 * a);
          body([q], [], { off: bo, age: 1, apart: th.sticky ? 0 : S.t + 2 });
          return false;
        });
        return true;
      },
      heal() {
        const l = free((b) => b.age > 5).filter(onscreen);
        if (!l.length) return false;
        const b = pick(l);
        b.dying = true;
        for (const q of b.L) q.shrink = 1.1;
        return true;
      },
      /* the magnet passes under the dish: rows of spikes rise ahead of it, travel and sink into a smooth pool */
      march() {
        const a = U(0, TAU),
          D = 9,
          L = Math.abs(Math.cos(a)) * hx + Math.abs(Math.sin(a)) * hy,
          v = U(0.3, 0.42);
        return wave({
          x: -Math.cos(a) * D,
          y: -Math.sin(a) * D,
          r: D - L - 0.7,
          v,
          w: U(0.4, 0.62),
          k: TAU / U(0.3, 0.42),
          T: (2 * L + 1.4) / v,
          a: 1,
        });
      },
      crown() {
        const b = pick(free(() => true).filter(onscreen));
        if (!b) return false;
        const c = centre(b);
        return wave({
          x: c.x,
          y: c.y,
          r: -0.3,
          v: U(0.24, 0.32),
          w: U(0.3, 0.42),
          k: TAU / U(0.26, 0.36),
          T: 6.5,
          a: 1,
        });
      },
      stand() {
        const b = pick(free(() => true).filter(onscreen));
        if (!b) return false;
        const c = centre(b);
        return wave({ x: c.x, y: c.y, r: 0, v: 0, w: U(0.5, 0.9), k: 0, T: U(6, 8), a: 1 });
      },
      /* the two glasses are pressed together and let go, two or three times: everything flattens and spreads from one point, then draws back */
      press() {
        const x0 = U(-0.5, 0.5) * hx,
          y0 = U(-0.5, 0.5) * hy,
          n = 2 + Math.floor(R() * 2),
          P = U(1.5, 2),
          A = U(0.26, 0.4);
        flowing(n * P + 1, (x, y) => {
          const dx = x - x0,
            dy = y - y0,
            r = Math.hypot(dx, dy) || 1e-4,
            q = c.t - r * 0.35;
          if (q < 0 || q > n * P) return;
          const u = (q / P) % 1,
            e =
              A *
              (u < 0.32
                ? Math.sin((u / 0.32) * Math.PI)
                : -0.45 * Math.sin(((u - 0.32) / 0.68) * Math.PI)) *
              (1 - (0.22 * q) / P) *
              Math.min(1, r / 0.3);
          F[0] = (dx / r) * e;
          F[1] = (dy / r) * e;
          F[2] = Math.abs(e) * 0.35;
        });
        const c = S.cur[S.cur.length - 1];
        c.press = (x, y) => {
          const q = c.t - Math.hypot(x - x0, y - y0) * 0.35;
          if (q < 0 || q > n * P) return 0;
          const u = (q / P) % 1;
          return u < 0.32 ? 1.1 * Math.sin((u / 0.32) * Math.PI) : 0;
        };
        return true;
      },
      /* several pairs of neighbours snap together, one after another */
      clump() {
        let any = false;
        const m = 2 + Math.floor(R() * 3),
          go = () => {
            const p = near((b) => b.L.length < 3);
            if (!p) return false;
            const [A, B, a, b] = p;
            if (dist(a, b) - a.r - b.r > 0.3) return false;
            together(A, B, a, b, () => fuse(A, B, a, b, true, 2));
            return true;
          };
        any = go();
        if (any) {
          let k = 1,
            nx = U(0.15, 0.4);
          task((t) => {
            if (t < nx) return false;
            go();
            nx = t + U(0.15, 0.4);
            return ++k >= m;
          });
        }
        return any;
      },
      /* one drop hits hard and goes to beads: no strands, no foam, only round beads running off in all directions */
      burst(b0) {
        const l = b0 ? [b0] : free((b) => biggest(b).r > 0.12).filter(onscreen);
        if (!l.length || crowd() > 9) return false;
        const b = b0 || l.reduce((a, x) => (area(x) > area(a) ? x : a)),
          c = centre(b),
          A = area(b),
          n = 7 + Math.floor(R() * 5),
          w = [];
        let tot = 0;
        for (let i = 0; i < n; i++) {
          const x = 0.15 + R() ** 2;
          w.push(x);
          tot += x;
        }
        const a0 = U(0, TAU),
          s = biggest(b).s,
          Rb = Math.sqrt(A / Math.PI);
        drop(b);
        w.forEach((x, i) => {
          const r = clamp(Math.sqrt((A * x) / tot / Math.PI), 0.03, 0.2),
            h = a0 + i * 2.39996,
            f = Rb * 0.85 * Math.sqrt((i + 0.4) / n),
            bo = [0, 0],
            v = U(0.55, 1.15),
            q = lobe(
              c.x + Math.cos(h) * f,
              c.y + Math.sin(h) * f,
              r * 0.85,
              s + U(-0.1, 0.1),
              0.5,
              bo,
            );
          q.rt = r;
          q.go = { x: Math.cos(h) * v, y: Math.sin(h) * v, t: 0, tau: U(0.35, 0.6) };
          q.vx = q.go.x;
          q.vy = q.go.y;
          body([q], [], { off: bo, age: 1, apart: S.t + 1.6 });
        });
        for (let i = 0; i < 16; i++) {
          const h = U(0, TAU),
            v = U(0.4, 1.3);
          dot(
            c.x + Math.cos(h) * Rb * 0.7,
            c.y + Math.sin(h) * Rb * 0.7,
            U(0.008, 0.03),
            s,
            0,
            Math.cos(h) * v,
            Math.sin(h) * v,
          );
        }
        ring(c.x, c.y, Rb, 0.4);
        return true;
      },
      /* beads in one region skitter off together, each on its own line */
      dart() {
        const l = free((b) => !b.push).filter(onscreen);
        if (!l.length) return false;
        const o = centre(pick(l)),
          a = Math.atan2(-o.y, -o.x) + U(-1.2, 1.2);
        let n = 0;
        for (const b of l) {
          const c = centre(b),
            d = Math.hypot(c.x - o.x, c.y - o.y);
          if (d > 0.6) continue;
          n++;
          const w = d * 0.5,
            h = a + U(-0.45, 0.45),
            v = U(0.5, 1) * (1 - 0.5 * clamp(biggest(b).r / 0.25, 0, 1));
          task((t) => {
            if (t < w) return false;
            if (alive(b))
              for (const q of b.L)
                q.go = { x: Math.cos(h) * v, y: Math.sin(h) * v, t: 0, tau: 0.5 };
            return true;
          });
        }
        return n > 0;
      },
      /* a broad column of warm liquid climbs, spreads under the top and comes down either side */
      heat() {
        const x0 = U(-0.7, 0.7) * hx,
          w = U(0.28, 0.42),
          A = U(0.16, 0.26),
          c = flowing(8, (x, y) => {
            const e =
                A * sm(0, 1.2, c.t) * (1 - sm(5.5, 8, c.t)) * sm(-0.2, 0.25, -hy + 0.42 * c.t - y),
              u = (x - x0) / w,
              g = Math.exp(-u * u),
              v = y / hy;
            F[1] = e * (g - 0.42 * Math.exp(-((Math.abs(u) - 2.1) ** 2)));
            F[0] = e * 0.7 * Math.sign(u) * (1 - g) * Math.exp(-Math.abs(u) * 0.5) * v;
          });
        return true;
      },
      /* a slow drift of the whole dish, reaching one side before the other */
      drift() {
        const a = U(0, TAU),
          nx = Math.cos(a),
          ny = Math.sin(a),
          L = Math.abs(nx) * hx + Math.abs(ny) * hy,
          A = U(0.3, 0.5),
          c = flowing(8, (x, y) => {
            const e =
                A *
                sm(0, 0.8, L + (c.t * 0.45 - L * 0.4) - (x * nx + y * ny) * 0.6 - L * 0.6) *
                (1 - sm(4.5, 8, c.t)) *
                sm(0, 1, c.t),
              b = 0.35 * Math.sin((x * -ny + y * nx) * 2.4 + c.t * 0.3);
            F[0] = (nx - ny * b) * e;
            F[1] = (ny + nx * b) * e;
          });
        return true;
      },
      rise() {
        const b = S.bodies.find((q) => q.pool && !q.hold);
        if (!b || b.L.length > MAXL - 2 || crowd() > (th.big[1] - th.big[0]) / 2 + 2) return false;
        let best = null,
          bs = -9;
        for (const l of b.L)
          if (l.base && Math.abs(l.x) < hx * 0.9) {
            let g = 0.7;
            for (const o of S.bodies)
              if (o !== b)
                for (const q of o.L)
                  if (q.y < 0.2) g = Math.min(g, Math.hypot(q.x - l.x, (q.y - l.y - 0.3) * 0.6));
            for (const q of b.L)
              if (!q.base) g = Math.min(g, Math.hypot(q.x - l.x, q.y - l.y) * 0.7);
            g += R() * 0.15;
            if (g > bs) {
              bs = g;
              best = l;
            }
          }
        if (!best || bs < 0.15) return false;
        const r = mix(th.size[0], th.size[1], R()),
          x = best.x + U(-0.08, 0.08),
          q = lobe(x, best.y + best.r * 0.45, r * 0.5, best.s + U(-0.05, th.spread), 0.6, b.off);
        q.rt = r;
        q.h = 1;
        const k = link(best, q, { rest: 0, give: 0.62 });
        b.L.push(q);
        b.K.push(k);
        task((t) => {
          if (!S.bodies.some((o) => o.K.includes(k))) return true;
          q.h = Math.max(q.h, 0.9);
          k.cut = sm(4.2, 5, t);
          return t > 6;
        });
        return true;
      },
      /* one cell becomes two: it stretches, its nucleus parts, and the waist closes */
      divide(b0) {
        if (!b0 && crowd() > (th.big[1] - th.big[0]) / 2 + 3) return E.lyse();
        const l = b0 ? [b0] : free((b) => b.L.length === 1 && b.L[0].r > 0.085).filter(onscreen);
        if (!l.length) return false;
        const b = pickc(l),
          c = b.L[0],
          r = c.r,
          a = U(0, TAU),
          n = lobe(
            c.x + Math.cos(a) * r * 0.12,
            c.y + Math.sin(a) * r * 0.12,
            r * 0.45,
            c.s,
            c.op,
            b.off,
          );
        n.mx = c.mx + n.x - c.x;
        n.my = c.my + n.y - c.y;
        n.st = c.s + U(-0.05, 0.05);
        n.rt = r * U(0.74, 0.82);
        c.rt = r * U(0.74, 0.82);
        b.busy = 1;
        b.L.push(n);
        const k = link(c, n, { rest: r * 0.12 });
        b.K.push(k);
        task((t) => {
          if (!b.K.includes(k) || !alive(b)) return true;
          const sum = c.rt + n.rt;
          k.rest = mix(r * 0.12, sum * 1.3, sm(0, 2.6, t));
          k.w = 1 - 0.55 * sm(1.4, 2.8, t);
          k.cut = sm(2.5, 3.1, t);
          if (t < 3.1) return false;
          for (const p of part(b, k)) p.apart = S.t + 5;
          return true;
        });
        return true;
      },
      lyse() {
        const l = free((b) => b.L.length === 1 && b.L[0].r < 0.16).filter(onscreen);
        if (!l.length) return false;
        const b = pick(l),
          q = b.L[0],
          n = 9 + Math.floor(R() * 6);
        for (let i = 0; i < n; i++) {
          const h = U(0, TAU),
            f = Math.sqrt(R()) * q.r,
            v = U(0.05, 0.4);
          dot(
            q.x + Math.cos(h) * f,
            q.y + Math.sin(h) * f,
            U(0.005, 0.016),
            q.s + U(-0.05, 0.05),
            0.3,
            Math.cos(h) * v,
            Math.sin(h) * v,
          );
        }
        b.dying = true;
        q.shrink = 7;
        return true;
      },
      join() {
        const p = near();
        if (!p) return false;
        const [A, B, a, b] = p;
        together(A, B, a, b, () =>
          fuse(A, B, a, b, R() > th.chain && A.L.length + B.L.length <= 3),
        );
        return true;
      },
      snap(b0) {
        const l = b0 ? [b0] : free((b) => b.L.length > 1 || b.L[0].r > 0.13).filter(onscreen);
        if (!l.length) return false;
        const seen = (k) =>
            Math.abs(k.a.x + k.b.x) < hx * 1.7 && Math.abs(k.a.y + k.b.y) < hy * 1.7,
          multi = l.filter((b) => b.K.some(seen)),
          b = multi.length && R() < 0.75 ? pickc(multi) : pickc(l);
        b.busy = 1;
        const kk = b.K.filter(seen),
          k = kk.length
            ? kk.reduce((a, x) =>
                dist(x.a, x.b) / (x.a.r + x.b.r) > dist(a.a, a.b) / (a.a.r + a.b.r) ? x : a,
              )
            : lengthen(b),
          r0 = k.rest;
        let g = 0;
        task((t) => {
          if (!alive(b) || !b.K.includes(k)) return true;
          const sum = k.a.rt + k.b.rt;
          k.rest = mix(r0, sum * 1.62, sm(0, 1.7, t));
          k.w = 1 - 0.62 * sm(0.5, 1.8, t);
          if (t > 1.8) g += 0.02;
          k.cut = sm(1.75, 2.35, t) * 1.0;
          if (t < 2.35) return false;
          beads(k, 1 + Math.floor(R() * 3));
          part(b, k);
          return true;
        });
        return true;
      },
      beads() {
        const l = free((b) => b.L.length < 9 && (b.K.length || b.L[0].r > 0.17)).filter(onscreen);
        if (!l.length) return false;
        const b = pickc(l);
        b.busy = 1;
        const k = b.K.length ? pick(b.K) : lengthen(b),
          n = 2 + Math.floor(R() * 2),
          r0 = k.rest;
        let chain = null;
        task((t) => {
          if (!alive(b)) return true;
          if (!chain) {
            if (!b.K.includes(k)) return true;
            const sum = k.a.rt + k.b.rt;
            k.rest = mix(r0, sum * 1.45, sm(0, 1.3, t));
            k.w = 1 - 0.4 * sm(0.3, 1.3, t);
            if (t > 1.2) {
              b.K.splice(b.K.indexOf(k), 1);
              chain = [];
              let p = k.a;
              for (let i = 1; i <= n; i++) {
                const u = i / (n + 1),
                  q = lobe(
                    mix(k.a.x, k.b.x, u),
                    mix(k.a.y, k.b.y, u),
                    0.012,
                    mix(k.a.s, k.b.s, u) + U(-0.05, 0.05),
                    0.5,
                    b.off,
                  );
                q.rt = U(0.032, 0.062);
                q.mx = mix(k.a.mx, k.b.mx, u);
                q.my = mix(k.a.my, k.b.my, u);
                b.L.push(q);
                const x = link(p, q, { rm: k.rm, thread: 0.007, keep: S.t + U(0.12, 0.5) });
                chain.push(x);
                b.K.push(x);
                p = q;
              }
              const x = link(p, k.b, { rm: k.rm, thread: 0.007, keep: S.t + U(0.12, 0.5) });
              chain.push(x);
              b.K.push(x);
              b.kt = 60;
            }
            return false;
          }
          for (const c of chain) c.rest = (c.a.rt + c.b.rt) * mix(1.1, 1.75, sm(1.2, 3.2, t));
          if (t < 3.4) return false;
          let c = b;
          for (const x of chain)
            if (R() < 0.7) {
              const o = S.bodies.find((q) => q.K.includes(x));
              if (o) part(o, x);
            }
          if (alive(c)) c.busy = 0;
          for (const q of S.bodies) if (q.L.length === 1 && q.L[0].rt < 0.07) q.busy = 0;
          return true;
        });
        return true;
      },
      drip() {
        if (S.bodies.length > th.big[1] + 3) return false;
        let x = 0,
          gap = -9;
        for (let i = 0; i < 9; i++) {
          const c = U(-0.75, 0.75) * hx;
          let g = 9;
          for (const b of S.bodies)
            for (const l of b.L) g = Math.min(g, Math.hypot(l.x - c, l.y - hy + 0.15) - l.r);
          if (g > gap) {
            gap = g;
            x = c;
          }
        }
        const s = hue(),
          bo = [0, 0],
          r = U(0.75, 1.05) * mix(th.size[0], th.size[1], 0.75),
          a = lobe(x, hy + r * 1.1, r, s, 0.4, bo),
          d = lobe(
            x + U(-0.03, 0.03),
            hy + r * 0.95,
            r * 0.6,
            s + U(0.08, th.spread + 0.06) * sign(),
            0.9,
            bo,
          );
        a.pin = { x, y: hy + r * 0.25 };
        const k = link(a, d),
          b = body([a, d], [k], { off: bo, busy: 1 }),
          len = U(0.62, 0.95) * hy,
          off = U(-0.12, 0.12),
          back = R() < 0.3;
        d.rt = r * U(0.72, 0.95);
        d.ot = 0.6;
        task((t) => {
          if (!alive(b) || !b.K.includes(k)) return true;
          k.rest = mix(0.1, len, sm(0.1, 2.4, t));
          d.to = { x: x + off, y: a.y - k.rest };
          k.w = 1 - 0.5 * sm(1.4, 2.6, t);
          if (t < 2.7) return false;
          d.ot = null;
          if (back) {
            k.rest = mix(len, len * 0.62, sm(2.7, 4, t));
            k.w = mix(0.5, 1, sm(2.7, 4, t));
            if (t < 4) return false;
            b.busy = 0;
            d.to = null;
            return true;
          }
          k.cut = sm(2.7, 3.3, t);
          if (t < 3.3) return false;
          d.to = null;
          beads(k, 2);
          part(b, k);
          return true;
        });
        return true;
      },
      slice(b0, ang) {
        const l = b0 ? [b0] : free((b) => b.L.length < 7 && biggest(b).r > 0.12).filter(onscreen);
        if (!l.length) return false;
        const b = pickc(l),
          c = biggest(b),
          k0 = b.K.find((k) => k.a === c || k.b === c);
        let a = ang == null ? U(0, TAU) : ang;
        if (k0 && ang == null) {
          const o = k0.a === c ? k0.b : k0.a;
          a = Math.atan2(o.y - c.y, o.x - c.x) + U(-0.35, 0.35);
        }
        const nx = Math.cos(a),
          ny = Math.sin(a),
          sides = [[], []],
          links = [[], []];
        const mk = (g) => {
            const q = { ...c };
            q.rt = c.r * 0.74;
            sides[g].push(q);
            return q;
          },
          two = [mk(0), mk(1)];
        for (const k of b.K)
          if (k.a === c || k.b === c) {
            const o = k.a === c ? k.b : k.a,
              g = (o.x - c.x) * nx + (o.y - c.y) * ny > 0 ? 1 : 0,
              set = comp(b, o, k);
            for (const q of set) if (q !== c && !sides[g].includes(q)) sides[g].push(q);
            links[g].push({
              ...k,
              a: two[g],
              b: o,
              rest: Math.max(o.r * 0.5, k.rest - c.r * 0.35),
            });
            for (const x of b.K)
              if (
                x !== k &&
                set.has(x.a) &&
                set.has(x.b) &&
                x.a !== c &&
                x.b !== c &&
                !links[g].includes(x)
              )
                links[g].push(x);
          }
        drop(b);
        for (const g of [0, 1]) {
          const q = two[g],
            s = g ? 1 : -1,
            p = body(sides[g], links[g], {
              off: b.off,
              z: b.z,
              age: 1,
              busy: 1,
              rest: b.rest,
              grp: b.id,
            });
          p.k = b.k;
          p.hold = true;
          const cut = {
            nx: -s * nx,
            ny: -s * ny,
            l: q,
            d: 0,
            k: 0.01,
            c: 0,
            far: sides[g].length > 1 ? c.r * 2.5 : 0,
          };
          p.cuts.push(cut);
          let u0 = 0;
          const r = c.r;
          task((t, dt) => {
            if (!alive(p)) return true;
            const v = s * r * 1.35 * (1 - sm(0.7, 1.5, t));
            for (const x of p.L) {
              x.vx += (nx * v - x.vx) * Math.min(1, dt * 6);
              x.vy += (ny * v - x.vy) * Math.min(1, dt * 6);
            }
            /* surface tension starts at once: the corners round off, the flat face bows out, and the half becomes a drop */
            const h = clamp((t - 0.06) / 1.25, 0, 1),
              u = 1 - (1 - h) ** 2.1,
              du = u - u0;
            u0 = u;
            p.home = null;
            q.rt = q.r = r * mix(1, 0.74, u);
            q.x += nx * s * r * 0.42 * du;
            q.y += ny * s * r * 0.42 * du;
            cut.d = -0.004 + r * (0.8 * u + 0.25 * u * u);
            cut.c = u / (r * 0.88);
            cut.k = 0.01 + r * 0.85 * Math.min(1, u * 2.5) * (1 - sm(0.86, 1, u));
            if (t < 1.36) return false;
            q.wx -= Math.cos(2 * a) * 0.9;
            q.wy -= Math.sin(2 * a) * 0.9;
            p.cuts.length = 0;
            p.busy = 0;
            p.hold = false;
            p.grp = 0;
            return true;
          });
        }
        return true;
      },
      inject(b0) {
        const l = b0 ? [b0] : free((b) => !b.inner && biggest(b).r > 0.12).filter(onscreen);
        if (!l.length) return false;
        const b = pickc(l),
          c = biggest(b),
          a = U(0, TAU),
          s = other(c.s),
          r = c.rt,
          ox = Math.cos(a) * r * 0.35,
          oy = Math.sin(a) * r * 0.35;
        b.busy = 1;
        const I = (b.inner = { l: c, ox, oy, r: 0.001, s, op: 0.72, soft: 0.004, wob: 0.09 }),
          tw = sign();
        jet(c.x + ox, c.y + oy, r * 0.42, -Math.cos(a) * 1.5, -Math.sin(a) * 1.5, tw * 0.8, 1.5);
        task((t) => {
          if (!alive(b) || !b.L.includes(c)) {
            b.inner = null;
            b.busy = 0;
            return true;
          }
          const u = sm(0, 2.2, t);
          I.r = c.r * (0.62 * sm(0, 1.1, t) + 0.95 * sm(0.9, 2.4, t));
          I.ox = ox * (1 - u);
          I.oy = oy * (1 - u);
          c.rt = r * (1 + 0.13 * u);
          if (t < 2.4) return false;
          const reach = Math.max(...b.L.map((q) => dist(q, c) + q.r));
          if (t < 2.45) {
            c.s = c.st = s;
            c.op = 0.72;
            for (const k of b.K) {
              const o = k.a === c ? k.b : k.b === c ? k.a : null;
              if (o && R() < 0.6) o.st = o.s + (s - o.s) * 0.45;
            }
          }
          I.r += reach * 0.02;
          I.fade = 1;
          if (t < 2.7) return false;
          b.inner = null;
          b.busy = 0;
          return true;
        });
        return true;
      },
      sweep(b0) {
        const l = b0 ? [b0] : free((b) => !b.inner && biggest(b).r > 0.1).filter(onscreen);
        if (!l.length) return false;
        const b = pickc(l),
          turn = other(biggest(b).s) - biggest(b).s;
        b.busy = 1;
        if (b.L.length === 1) {
          const c = b.L[0],
            a = U(0, TAU),
            ox = Math.cos(a) * c.r * 1.05,
            oy = Math.sin(a) * c.r * 1.05,
            I = (b.inner = {
              l: c,
              ox,
              oy,
              r: 0.001,
              s: c.s + turn,
              op: -1,
              soft: c.r * 0.22,
              wob: 0.16,
            });
          jet(
            c.x + ox * 0.4,
            c.y + oy * 0.4,
            c.r * 0.5,
            -Math.cos(a) * 0.9,
            -Math.sin(a) * 0.9,
            sign() * 0.9,
            1.2,
          );
          task((t) => {
            if (!alive(b) || !b.L.includes(c)) {
              b.inner = null;
              b.busy = 0;
              return true;
            }
            I.r = c.r * 2.6 * sm(0, 1.6, t);
            if (t < 1.6) return false;
            c.s = c.st = I.s;
            b.inner = null;
            b.busy = 0;
            return true;
          });
        } else {
          const from = pick(b.L);
          let ring = new Set([from]),
            seen = new Set([from]),
            n = 0;
          while (ring.size) {
            const nx = new Set();
            for (const q of ring) {
              const d = n * 0.42,
                to = q.s + turn + U(-0.04, 0.04);
              task((t) => {
                if (t < d) return false;
                q.st = to;
                q.op = Math.max(q.op, 0.55);
                return true;
              });
              for (const k of b.K) {
                const o = k.a === q ? k.b : k.b === q ? k.a : null;
                if (o && !seen.has(o)) {
                  seen.add(o);
                  nx.add(o);
                }
              }
            }
            ring = nx;
            n++;
          }
          task((t) => {
            if (t < n * 0.42 + 0.8) return false;
            b.busy = 0;
            return true;
          });
        }
        return true;
      },
      swing(b0) {
        const l = b0
          ? [b0]
          : free((b) => b.L.length > 1 && !b.L.some((q) => q.pin)).filter(onscreen);
        if (!l.length) {
          const o = free((b) => b.L[0].r > 0.15 && b.L.length === 1).filter(onscreen);
          if (!o.length) return false;
          lengthen(pick(o));
          return E.swing(o.find((b) => b.L.length > 1));
        }
        const b = pickc(l),
          w = sign() * U(0.8, 1.25);
        b.busy = 1;
        const r0 = b.K.map((k) => k.rest);
        task((t) => {
          if (!alive(b)) return true;
          const u = sm(0, 0.6, t) * (1 - sm(1.3, 2.1, t));
          b.spin = w * u;
          b.K.forEach((k, i) => {
            if (r0[i]) k.rest = r0[i] * (1 + 0.28 * sm(0, 1.1, t) * (1 - sm(1.3, 2.4, t)));
          });
          if (t < 2.4) return false;
          b.spin = 0;
          b.busy = 0;
          return true;
        });
        return true;
      },
      wrap() {
        const l = free((b) => !b.L.some((q) => q.pin)).filter(onscreen);
        let best = null,
          bd = 9;
        for (const A of l)
          if (A.L.length === 1)
            for (const B of l)
              if (A !== B)
                for (const q of B.L) {
                  const f = A.L[0].r / q.r;
                  if (f < 0.42 || f > 0.9) continue;
                  const d = dist(A.L[0], q) - q.r;
                  if (d < bd) {
                    bd = d;
                    best = [A, B, q];
                  }
                }
        if (!best) return false;
        const [A, B, q] = best,
          a = A.L[0];
        A.busy = B.busy = 1;
        A.into = B;
        a.ot = 0.9;
        const side = Math.atan2(a.y - q.y, a.x - q.x),
          w = U(-0.5, 0.5);
        task((t, dt) => {
          if (!alive(A) || !alive(B) || !B.L.includes(q)) {
            A.into = null;
            A.busy = B.busy = 0;
            a.to = null;
            return true;
          }
          const in_ = sm(0, 1.4, t) * (1 - sm(3, 4.2, t)),
            h = side + w * t * 0.5,
            R0 = mix(q.r + a.r * 1.15, q.r * 0.72, in_);
          A.home = null;
          a.to = { x: q.x + Math.cos(h) * R0, y: q.y + Math.sin(h) * R0 };
          if (t < 4.2) return false;
          A.into = null;
          A.busy = B.busy = 0;
          a.to = null;
          a.ot = null;
          return true;
        });
        return true;
      },
      /* fingers of its own oil shoot out of a body. They start thick and joined to it, draw out thinner as the tips run ahead,
         gather into beads along the way, and break: first into short strands, then into separate bubbles */
      squirt(b0) {
        const l = b0
          ? [b0]
          : free((b) => biggest(b).r > 0.12 && b.L.length < 6 && !b.L.some((q) => q.pin)).filter(
              onscreen,
            );
        if (!l.length) return false;
        const b = pickc(l),
          c = biggest(b),
          left = MAXL - b.L.length;
        if (left < 4) return false;
        const n = clamp(Math.floor(left / 3), 2, 4),
          m = Math.min(3, Math.floor(left / n)),
          mid = Math.atan2(-c.y, -c.x) + U(-0.5, 0.5),
          cx = Math.cos(mid),
          cy = Math.sin(mid);
        b.busy = 1;
        b.home = null;
        c.ot = Math.max(c.op, 0.45);
        c.rt = c.r * 0.88;
        c.go = { x: -cx * 0.25, y: -cy * 0.25, t: 0, tau: 0.3 };
        jet(c.x, c.y, c.r * 0.5, cx * 2, cy * 2, 0, 0.5);
        c.wx += 1.4 * Math.cos(2 * mid);
        c.wy += 1.4 * Math.sin(2 * mid);
        const ks = [];
        for (let i = 0; i < n; i++) {
          const a = mid + (i / (n - 1) - 0.5) * 1.7 + U(-0.14, 0.14),
            v = U(1.15, 1.9),
            curl = U(-0.45, 0.45);
          let last = c;
          for (let j = 0; j < m; j++) {
            const u = (j + 1) / m,
              r = c.r * (j === m - 1 ? U(0.24, 0.36) : U(0.2, 0.27)),
              h = a + curl * u,
              f = v * (0.2 + 0.8 * u),
              at = (c.r * 0.9 - r) * (0.6 + 0.4 * u),
              q = lobe(c.x + Math.cos(a) * at, c.y + Math.sin(a) * at, r * 0.45, c.s, c.op, b.off);
            q.mx = q.x + c.mx - c.x;
            q.my = q.y + c.my - c.y;
            q.core = 0;
            q.st = c.s + U(-0.02, 0.06) * u;
            q.rt = r * U(1, 1.2);
            q.go = { x: Math.cos(h) * f, y: Math.sin(h) * f, t: 0, tau: U(0.3, 0.4) };
            const k = link(last, q, { rest: 0, give: 0.3 });
            k.until = U(0.55, 0.95) - (j ? 0 : 0.12);
            b.L.push(q);
            b.K.push(k);
            ks.push(k);
            last = q;
          }
        }
        task((t) => {
          let on = 0;
          for (const k of ks)
            if (S.bodies.some((o) => o.K.includes(k))) {
              on++;
              k.cut = sm(k.until, k.until + 0.35, t);
            }
          if (on && t < 2.5) return false;
          if (alive(b)) b.busy = 0;
          c.ot = null;
          return true;
        });
        return true;
      },
      bloom(b0, at) {
        const l = b0
          ? [b0]
          : free((b) => b.L.length < 5 && biggest(b).r > 0.12 && !b.L.some((q) => q.pin)).filter(
              onscreen,
            );
        if (!l.length) return false;
        const b =
            b0 ||
            l.reduce((a, x) =>
              Math.hypot(centre(x).x, centre(x).y) < Math.hypot(centre(a).x, centre(a).y) ? x : a,
            ),
          c = biggest(b),
          all = Math.sqrt(area(b) / Math.PI),
          rr = clamp(all * 1.12, 0.2, 0.4),
          cx = at ? at.x : c.x,
          cy = at ? at.y : c.y;
        b.busy = 1;
        b.free = true;
        b.hold = true;
        b.inner = null;
        const s0 = c.s,
          was = b.L.slice();
        for (const d of S.dots)
          if (Math.hypot(d.x - cx, d.y - cy) < rr * 3) {
            d.rt = 0;
          }
        for (const q of was) {
          const f = at ? 0.1 : 0.8;
          q.ot = 0.7;
          q.to = { x: cx + (q.x - cx) * f + U(-0.1, 0.1) * rr, y: cy + (q.y - cy) * f };
          q.rt = Math.min(q.rt, rr * 0.75);
        }
        const n = Math.min(MAXL - was.length, 11),
          petals = [];
        let a = U(0, TAU);
        for (let i = 0; i < n; i++) {
          a += TAU * 0.382 + U(-0.2, 0.2);
          const q = lobe(c.x, c.y, c.r * 0.3, s0 + U(-0.05, 0.05), 0.75, b.off),
            f = U(0.7, 1.7) * rr;
          q.core = c.core;
          q.mx = c.mx;
          q.my = c.my;
          q.ot = 0.7;
          q.rt = rr * U(0.26, 0.6);
          q.to = { x: cx + Math.cos(a) * f, y: cy + Math.sin(a) * f * 0.92 };
          petals.push(q);
        }
        let out = false,
          set = 0,
          keep = null;
        const k1 = b.k;
        task((t, dt) => {
          if (!alive(b)) return true;
          if (at && at.vx != null) {
            const f = dt * (1 - sm(1.4, 3.4, t));
            for (const q of b.L)
              if (q.to) {
                q.to.x += at.vx * f;
                q.to.y += at.vy * f;
              }
          }
          b.rough = sm(0.05, 0.6, t) * (1 - sm(1.9, 4.3, t));
          if (t > 0.8 && b.L.includes(c)) {
            const f = 1 - Math.exp(-dt * 3.2 * sm(0.8, 1.5, t)),
              ox = c.mx - c.x,
              oy = c.my - c.y;
            for (const q of b.L)
              if (q !== c) {
                q.mx += (q.x + ox - q.mx) * f;
                q.my += (q.y + oy - q.my) * f;
                q.s += (c.s - q.s) * f;
                q.st = q.s;
                q.core += (c.core - q.core) * f;
              }
          }
          b.kt = mix(k1, 62, sm(0, 0.6, t)) * (1 - 0.5 * sm(2.4, 3.8, t));
          if (!out && t > 0.12) {
            out = true;
            b.L.push(...petals);
            b.K = [];
            for (let i = 0; i < 7; i++) {
              const h = s0 * 9 + i * 0.9 + U(-0.2, 0.2),
                f = rr * U(0.25, 0.8),
                v = U(1.6, 2.8);
              jet(
                cx + Math.cos(h) * f,
                cy + Math.sin(h) * f,
                rr * U(0.28, 0.5),
                Math.cos(h) * v,
                Math.sin(h) * v,
                sign() * U(1, 2.4),
                U(0.9, 1.6),
                (i % 2 ? 1 : -1) * U(0.1, 0.24),
                U(-0.3, 0.05),
              );
            }
            for (let i = 0; i < 12; i++) {
              const h = U(0, TAU),
                v = U(0.5, 1.3);
              dot(
                cx + Math.cos(h) * rr,
                cy + Math.sin(h) * rr,
                U(0.012, 0.04),
                s0 + U(-0.06, 0.06),
                1,
                Math.cos(h) * v,
                Math.sin(h) * v,
              );
            }
          }
          if (t < 2.1) return false;
          if (!set) {
            set = 1;
            const byr = b.L.slice().sort((x, y) => y.rt - x.rt);
            keep = [byr[0]];
            for (const q of byr)
              if (keep.length < 4 && keep.every((o) => dist(o, q) > rr * 0.95)) keep.push(q);
            for (const q of b.L) {
              if (q.to)
                q.to = keep.includes(q)
                  ? { x: q.x + (q.x - cx) * 0.12, y: q.y + (q.y - cy) * 0.12 }
                  : q.to;
            }
            for (let i = 1; i < keep.length; i++) {
              let m = null;
              for (let j = 0; j < i; j++)
                if (!m || dist(keep[i], keep[j]) < dist(keep[i], m)) m = keep[j];
              b.K.push(link(m, keep[i], { w: 0.05 }));
            }
            for (const q of b.L.slice())
              if (!keep.includes(q)) {
                let m = keep[0];
                for (const o of keep) if (dist(o, q) < dist(m, q)) m = o;
                q.to = null;
                absorb(b, q, m, U(1.2, 2.1));
              }
          }
          for (const k of b.K) {
            k.w = Math.max(k.w, sm(2.1, 3.2, t));
            k.rest = (k.a.rt + k.b.rt) * 0.98;
          }
          if (t > 3.1) for (const q of b.L) q.ot = null;
          if (t < 4.4) return false;
          for (const q of b.L) q.to = q.ot = null;
          b.rough = 0;
          b.busy = 0;
          b.free = false;
          b.hold = false;
          b.home = centre(b);
          return true;
        });
        return true;
      },
      shatter(b0) {
        const l = b0
          ? [b0]
          : free((b) => biggest(b).r > 0.12 && !b.L.some((q) => q.pin)).filter(onscreen);
        if (!l.length) return false;
        const b = b0 || l.reduce((a, x) => (area(x) > area(a) ? x : a)),
          c = centre(b),
          A = clamp(area(b), 0.2, 0.42),
          Rb = Math.sqrt(A / Math.PI),
          s0 = biggest(b).s,
          a0 = U(0, TAU);
        b.busy = 1;
        b.dying = true;
        b.hold = true;
        /* it bursts into a raft of bubbles, a few large, many small, pressed against each other. Together they hold far more oil than it did */
        const rs = [];
        for (let i = 0; i < 6; i++) rs.push(U(0.105, 0.165));
        for (let i = 0; i < 13; i++) rs.push(U(0.066, 0.1));
        for (let i = 0; i < 16; i++) rs.push(U(0.03, 0.052));
        const f0 = Math.sqrt((A * U(2.2, 2.7)) / (Math.PI * rs.reduce((q, r) => q + r * r, 0))),
          raft = [],
          own = { x: c.x * 0.75, y: c.y * 0.55 };
        rs.forEach((r0, i) => {
          const r = r0 * clamp(f0, 0.8, 1.15),
            h = a0 + i * 2.39996,
            f = Rb * 0.95 * Math.sqrt((i + 0.5) / rs.length),
            bo = [0, 0],
            v = (0.12 + (0.85 * f) / Rb) * U(0.75, 1.25);
          const q = lobe(
            c.x + Math.cos(h) * f,
            c.y + Math.sin(h) * f,
            r * 0.42,
            s0 + 0.32 * Math.sin(h + a0) + U(-0.12, 0.12),
            0.25,
            bo,
          );
          q.rt = r;
          q.ot = U(0, 0.16);
          q.core = U(0.75, 1);
          q.go = { x: Math.cos(h) * v, y: Math.sin(h) * v, t: 0, tau: 0.42 };
          q.vx = q.go.x;
          q.vy = q.go.y;
          q.va = U(-3, 3);
          q.vb = U(-3, 3);
          q.vc = U(-3, 3);
          q.ex = U(-0.2, 0.2);
          q.ey = U(-0.2, 0.2);
          raft.push(
            body([q], [], {
              off: bo,
              busy: 0,
              age: 1,
              foam: 1,
              clean: 1,
              z: 1,
              rest: 0.05,
              apart: S.t + U(6, 9),
            }),
          );
        });
        for (let i = 0; i < 74; i++) {
          const h = U(0, TAU),
            f = U(0.15, 1) * Rb,
            v = U(0.2, 1.7);
          dot(
            c.x + Math.cos(h) * f,
            c.y + Math.sin(h) * f,
            U(0.007, 0.03) * U(0.6, 1),
            s0 + 0.32 * Math.sin(h + a0) + U(-0.15, 0.15),
            0,
            Math.cos(h) * v,
            Math.sin(h) * v,
          );
        }
        ring(c.x, c.y, Rb, 0.7);
        for (const q of b.L) q.shrink = 16;
        b.K.length = 0;
        b.T.length = 0; /* no necks left behind: only bubbles leave this spot */
        /* then it works like foam does: walls give way and neighbours run together, small ones burst */
        let next = 1.1;
        task((t, dt) => {
          const mine = S.bodies.filter((o) => o.foam && !o.dying && !o.thin);
          if (t > 8 || mine.length < 5) {
            for (const o of mine) o.foam = 0;
            return true;
          }
          /* it holds together while it spreads */
          const g = 0.55 * sm(0.35, 0.9, t) * (1 - sm(3.5, 7, t));
          if (g > 0)
            for (const d of S.dots)
              if (!d.host) {
                const q = Math.hypot(d.x - own.x, d.y - own.y);
                if (q < 0.75) {
                  d.x += (own.x - d.x) * g * 0.6 * dt;
                  d.y += (own.y - d.y) * g * 0.6 * dt;
                }
              }
          if (g > 0)
            for (const o of mine)
              for (const l of o.L) {
                l.x += clamp(own.x - l.x, -0.6, 0.6) * g * dt;
                l.y += clamp(own.y - l.y, -0.6, 0.6) * g * dt;
              }
          if (t < next) return false;
          next = t + U(0.18, 0.42) * (1 + 0.12 * t);
          const ok = mine.filter((o) => !o.busy);
          let best = null,
            bd = 0.045;
          if (R() < 0.76) {
            for (let i = 0; i < ok.length; i++)
              for (let j = i + 1; j < ok.length; j++) {
                if (ok[i].L.length + ok[j].L.length > 4) continue;
                for (const p of ok[i].L)
                  for (const q of ok[j].L) {
                    const d = dist(p, q) - p.r - q.r + R() * 0.05 + 0.15 * Math.min(p.r, q.r);
                    if (d < bd) {
                      bd = d;
                      best = [ok[i], ok[j], p, q];
                    }
                  }
              }
            if (best) {
              const [m, o, p, q] = best;
              fuse(m, o, p, q, R() < 0.8 || m.L.length + o.L.length > 2, U(1.5, 2.2));
            }
          } else {
            const s = ok.filter((o) => o.L.length === 1 && o.L[0].r < 0.06);
            if (s.length) {
              const o = pick(s),
                q = o.L[0],
                n = 5 + Math.floor(R() * 4);
              for (let i = 0; i < n; i++) {
                const h = (i / n) * TAU + U(-0.3, 0.3);
                dot(
                  q.x + Math.cos(h) * q.r,
                  q.y + Math.sin(h) * q.r,
                  U(0.005, 0.011),
                  q.s + U(-0.05, 0.05),
                  0,
                  Math.cos(h) * 0.5,
                  Math.sin(h) * 0.5,
                );
              }
              drop(o);
            }
          }
          return false;
        });
        return true;
      },
      /* one body forced apart into several at once: they leave together, each still drawn to a point at the middle, and
         let go in the same moment */
      scatter(b0) {
        const l = b0
          ? [b0]
          : free((b) => b.L.length === 1 && !b.inner && !b.L[0].pin && b.L[0].r > 0.15).filter(
              onscreen,
            );
        if (!l.length) return false;
        const b =
            b0 ||
            l.reduce((a, x) =>
              x.L[0].r - Math.hypot(centre(x).x, centre(x).y) * 0.15 >
              a.L[0].r - Math.hypot(centre(a).x, centre(a).y) * 0.15
                ? x
                : a,
            ),
          c = b.L[0],
          r0 = c.r,
          n = (r0 > 0.24 ? 4 : 3) + Math.floor(R() * 2),
          a0 = U(0, TAU),
          cx = c.x,
          cy = c.y;
        const w = [];
        let tot = 0;
        for (let i = 0; i < n; i++) {
          const x = U(0.65, 1.35);
          w.push(x);
          tot += x;
        }
        b.busy = 1;
        b.free = true;
        b.hold = true;
        const k1 = b.k;
        let ang = a0;
        c.to = { x: cx, y: cy };
        ring(cx, cy, r0, 0.6);
        const P = w.map((x) => {
          ang += Math.PI * (x / tot) * 1;
          const h = ang;
          ang += Math.PI * (x / tot);
          const q = lobe(
            cx + Math.cos(h) * r0 * 0.05,
            cy + Math.sin(h) * r0 * 0.05,
            r0 * 0.22,
            c.s + U(-0.12, 0.12),
            c.op,
            b.off,
          );
          q.mx = c.mx + q.x - cx;
          q.my = c.my + q.y - cy;
          q.sx = q.sy = 0;
          q.core = c.core;
          q.rt = r0 * Math.sqrt(x / tot) * 1.06;
          q.ot = clamp(c.op, 0.2, 0.6);
          return { q, h, k: link(q, c, { rest: 0, drop: 0.44 }) };
        });
        for (const p of P) {
          b.L.push(p.q);
          b.K.push(p.k);
          jet(
            cx + Math.cos(p.h) * r0 * 0.4,
            cy + Math.sin(p.h) * r0 * 0.4,
            r0 * 0.35,
            Math.cos(p.h) * 1.8,
            Math.sin(p.h) * 1.8,
            sign() * U(0.3, 1),
            0.8,
            U(0.05, 0.13) * sign(),
          );
        }
        task((t) => {
          if (!alive(b)) return true;
          t *= 1.4;
          const u = clamp(t / 1.15, 0, 1),
            out = 1 - (1 - u) ** 1.7;
          b.kt = mix(k1, 30 / r0, sm(0, 0.7, t)) * (1 + 1.6 * sm(0.75, 1.1, t));
          for (const p of P) {
            const d = (p.q.rt * 0.7 + r0 * 0.6) * 1.3 * out;
            p.q.to = { x: cx + Math.cos(p.h) * d, y: cy + Math.sin(p.h) * d };
          }
          for (const p of P) p.q.r = p.q.rt * mix(0.4, 1, sm(0, 0.6, t));
          c.rt = c.r = r0 * mix(1, 0.02, sm(0.3, 1.1, t));
          if (t < 1.15) return false;
          drop(b);
          for (const p of P) {
            const q = p.q,
              dx = c.x - q.x,
              dy = c.y - q.y;
            q.to = null;
            q.ot = null;
            const o = body([q], [], { off: b.off, z: b.z, age: 1, rest: b.rest });
            o.k = b.k;
            o.home = { x: q.x - dx * 0.55, y: q.y - dy * 0.55 };
            o.T.push({
              l: q,
              dx,
              dy,
              f: 1,
              neck: Math.min(q.r, c.r * 1.5) * 0.82,
              tip: Math.min(c.r, q.r * 1.5) * 0.82,
              rm: p.k.rm,
              whole: true,
            });
          }
          for (let i = 0; i < 5; i++) {
            const h = U(0, TAU);
            dot(
              cx + Math.cos(h) * 0.03,
              cy + Math.sin(h) * 0.03,
              U(0.007, 0.018),
              c.s + U(-0.1, 0.1),
              0.3,
              Math.cos(h) * 0.12,
              Math.sin(h) * 0.12,
            );
          }
          return true;
        });
        return true;
      },
    };
    const HEAVY = { bloom: 1, shatter: 1, scatter: 1 };

    /* ---- keeping the scene stocked ---- */
    const newBody = (x, y, r, chain, op) => {
      const s = hue(),
        bo = [0, 0],
        L = [lobe(x, y, r, s, op, bo)],
        K = [];
      if (chain) {
        const n = 1 + (R() < 0.45 ? 1 : 0);
        let a = U(0, TAU),
          p = L[0];
        const dir = U(0.06, th.spread + 0.05) * sign();
        for (let i = 0; i < n; i++) {
          const rr = r * U(0.55, 0.95),
            d = (p.r + rr) * U(0.82, 1.18),
            q = lobe(p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, rr, p.s + dir, op, bo);
          L.push(q);
          K.push(link(p, q));
          p = q;
          a += U(-0.9, 0.9);
        }
      }
      return body(L, K, { off: bo, z: R() < 0.12 && !th.petri && !th.lamp && !th.sticky ? 0 : 1 });
    };
    const room = (x, y) => {
      let g = 9;
      for (const b of S.bodies)
        for (const l of b.L) g = Math.min(g, Math.hypot(l.x - x, l.y - y) - l.r);
      return g;
    };
    const place = (r, edge) => {
      let best = null,
        bs = -9;
      for (let i = 0; i < 26; i++) {
        const x = U(-1, 1) * (hx + (edge ? 0 : 0.02)),
          y = U(-1, 1) * (hy + 0.02),
          g = Math.min(room(x, y), 0.5) + R() * 0.06;
        if (g > bs) {
          bs = g;
          best = [x, y];
        }
      }
      return [...best, bs];
    };
    /* new oil comes in by the nearest edge and heads for the emptiest place in view */
    const gap = () => {
      let best = null,
        bs = -9;
      for (let i = 0; i < 36; i++) {
        const x = U(-0.9, 0.9) * hx,
          y = U(-0.86, 0.86) * hy,
          g = room(x, y);
        if (g > bs) {
          bs = g;
          best = { x, y, g };
        }
      }
      return best;
    };
    const enter = (to) => {
      const g = to || gap(),
        r = clamp(mix(th.size[0], th.size[1], R()), th.size[0], Math.max(th.size[0], g.g * 0.95)),
        dx = hx - Math.abs(g.x),
        dy = hy - Math.abs(g.y),
        side = dx < dy,
        sx = Math.sign(g.x) || 1,
        sy = Math.sign(g.y) || 1;
      const x = side ? sx * (hx + r * 1.3) : clamp(g.x + U(-0.2, 0.2), -hx, hx),
        y = side ? clamp(g.y + U(-0.2, 0.2), -hy, hy) : sy * (hy + r * 1.3),
        b = newBody(x, y, r, R() < th.chain, 0.7);
      b.home = { x: g.x, y: g.y };
      return b;
    };
    /* no part of the scene stays bare for long */
    const fill = () => {
      if (th.lamp || th.slick) return;
      const g = gap();
      if (g.g < Math.max(0.3, th.size[1] * 1.15)) return;
      const full = th.sticky && S.bodies.reduce((a, b) => a + area(b), 0) > th.cover * 1.3;
      if (!full && crowd() < th.big[1] - th.big[0] + 1) {
        enter(g);
        return;
      }
      let best = null,
        bd = 9;
      for (const b of free((q) => !q.L.some((l) => l.pin))) {
        const c = centre(b),
          d = Math.hypot(c.x - g.x, c.y - g.y);
        if (d < bd) {
          bd = d;
          best = b;
        }
      }
      if (best) best.home = { x: g.x, y: g.y };
    };
    const sprinkle = (n, now) => {
      for (let i = 0; i < n; i++) {
        const r = mix(th.dot[0], th.dot[1] * 1.15, R() ** 1.7),
          d = dot(
            U(-1.03, 1.03) * hx,
            U(-1.03, 1.03) * hy,
            r,
            hue() + U(-0.06, 0.06),
            R() < 0.12 ? 0.8 : 0,
          );
        if (R() < 0.3) {
          const b = pick(S.bodies);
          if (b && !b.thin) {
            const l = biggest(b);
            if (l.r > 0.12) {
              const a = U(0, TAU),
                f = U(0, 0.6) * l.r;
              d.host = l;
              d.hb = b;
              d.ox = Math.cos(a) * f;
              d.oy = Math.sin(a) * f;
              d.front = true;
              d.a = 0.75;
              d.rt = Math.min(d.rt, 0.024);
              d.s = l.s + 0.1;
              d.op = 0;
            }
          }
        }
        if (now) d.r = d.rt;
      }
    };
    /* the wax at the foot of the lamp: a row of anchored lobes. What rises is drawn out of it, what sinks goes back in */
    const pool = (now) => {
      const n = clamp(Math.round((2.1 * hx) / 0.4) + 1, 4, 8),
        bo = [0, 0],
        s = hue(),
        L = [],
        K = [];
      for (let i = 0; i < n; i++) {
        const r = U(0.2, 0.28),
          x = mix(-1.05, 1.05, i / (n - 1)) * hx,
          y = -hy - r * 0.3,
          q = lobe(x, now ? y : y - 0.6, r, s + U(-0.05, 0.05), 0.6, bo);
        q.pin = { x, y };
        q.base = true;
        q.r0 = r;
        q.y0 = y;
        L.push(q);
        if (i) K.push(link(L[i - 1], q, { keep: 1e9 }));
      }
      return body(L, K, { off: bo, busy: 1, age: 1, pool: true, hard: 0 });
    };
    const unpool = () => {
      for (const b of S.bodies)
        if (b.pool) {
          b.pool = false;
          b.busy = 0;
          for (const k of b.K) k.keep = 0;
          for (const l of b.L)
            if (l.base) {
              l.base = false;
              l.pin = { x: l.x, y: -hy - 1.3 };
            }
        }
    };
    const stock = () => {
      let a = 0;
      for (const b of S.bodies) if (!b.thin) a += area(b);
      const n = S.bodies.filter((b) => !b.thin && !b.dying).length,
        want = (th.big[0] + th.big[1]) / 2;
      if (th.lamp) {
        if (!S.bodies.some((b) => b.pool)) pool();
        if (n < th.big[1]) E.rise();
        if (S.dots.length < th.dots) sprinkle(4);
        return;
      }
      if (th.slick) {
        if (n < th.big[0]) E.tear();
        else if (n > th.big[1]) E.heal();
        /* holes that run together must not open the whole film */
        const f = Math.sqrt((th.cover * 1.25) / Math.max(a, 0.05));
        if (f < 1) for (const b of S.bodies) for (const l of b.L) l.rt *= Math.max(0.9, f);
        if (S.dots.length < th.dots) sprinkle(3);
        return;
      }
      if (
        th.sticky
          ? n < th.big[0] && a < th.cover * 1.3
          : n < th.big[0] || (n < want && a < th.cover * Math.PI * 0.4)
      )
        for (let i = clamp(th.big[0] - n, 1, 3); i > 0; i--) enter();
      const f = clamp(Math.sqrt((th.cover * 1.15) / Math.max(a, 0.05)), 0.88, 1.1);
      for (const b of S.bodies)
        if (!b.thin && (!b.busy || th.sticky))
          for (const l of b.L) l.rt = clamp(l.rt * f, 0.03, th.size[1] * 1.25);
      if (n > th.big[1] + 2) {
        const l = free((b) => b.L.length === 1).sort((x, y) => area(x) - area(y));
        for (const b of l.slice(0, 2)) b.L[0].rt = 0.03;
      }
      const live = S.dots.filter((d) => d.rt > 0).length,
        far = S.dots.length - th.dots;
      if (live < th.dots) sprinkle(Math.min(14, th.dots - live));
      else if (far > 0)
        for (const d of S.dots
          .slice()
          .sort(() => R() - 0.5)
          .slice(0, Math.min(18, far)))
          d.rt = 0;
    };
    /* homes for the next arrangement: a nudge into open space, so the picture changes without shuffling */
    const arrange = () => {
      if (th.lamp || th.slick) return;
      for (const b of S.bodies) {
        if (b.busy || b.thin || b.dying) continue;
        const c = centre(b),
          roam = R() < (th.sticky ? 0.12 : 0.45),
          r = Math.sqrt(area(b) / Math.PI);
        let best = c,
          bs = -9;
        for (let i = 0; i < 9; i++) {
          const a = U(0, TAU),
            d = U(0.05, 0.42),
            x = clamp(c.x + Math.cos(a) * d, -hx * 0.97, hx * 0.97),
            y = clamp(c.y + Math.sin(a) * d, -hy * 0.94, hy * 0.94);
          let g = 0.35;
          for (const o of S.bodies)
            if (o !== b)
              for (const l of o.L) g = Math.min(g, Math.hypot(l.x - x, l.y - y) - l.r - r);
          if (g > bs) {
            bs = g;
            best = { x, y };
          }
        }
        if (roam) b.home = best;
        if (R() < 0.4) {
          const l = pick(b.L);
          jet(
            l.x + U(-0.4, 0.4) * l.r,
            l.y + U(-0.4, 0.4) * l.r,
            l.r * U(0.3, 0.55),
            U(-0.9, 0.9),
            U(-0.9, 0.9),
            U(-0.7, 0.7),
            U(1, 2.4),
            U(0.08, 0.18) * sign(),
          );
        }
        for (const l of b.L)
          if (l.pin && R() < 0.35) {
            l.pin = { x: l.pin.x, y: hy + l.r * 2.4 };
          }
        for (const k of b.K) if (!k.thread) k.rest = (k.a.rt + k.b.rt) * U(0.7, 1.12);
        for (const l of b.L) {
          const a = U(0, TAU),
            e = U(0.02, 0.13);
          l.sx = Math.cos(a) * e;
          l.sy = Math.sin(a) * e;
        }
      }
    };
    const plan = () => {
      const T = U(th.burst[0], th.burst[1]) * clamp(th.speed * 1.05, 0.5, 0.95),
        n = 2 + Math.floor(R() * 2.4),
        l = [];
      let heavy = false;
      const over = S.bodies.filter((b) => !b.thin).length - (th.big[0] + th.big[1]) / 2;
      const w = Object.entries(th.w).map(([k, v]) => [
        k,
        k === S.last
          ? v * 0.3
          : k === 'join'
            ? v * clamp(1 + over * 0.3, 0.3, 3)
            : k === 'snap' || k === 'shatter' || k === 'slice'
              ? v * clamp(1 - over * 0.2, 0.1, 1.8)
              : v,
      ]);
      if (R() < th.heavy) {
        const h = w.filter((x) => HEAVY[x[0]]);
        if (h.length) {
          l.push([U(0.3, 1.1), weigh(h)]);
          heavy = true;
        }
      }
      const light = w.filter((x) => !HEAVY[x[0]]);
      for (let i = heavy ? 1 : 0; i < n; i++) l.push([U(0.3, T * 0.92), weigh(light)]);
      /* every stretch has at least one current crossing it, and what else happens is spread along the whole of it */
      const fl = Object.entries(th.flow).map(([k, v]) => [
          k,
          k === S.lastFlow ? v * 0.35 : k === 'flood' ? v * clamp(1 - over * 0.25, 0.1, 1.8) : v,
        ]),
        f1 = weigh(fl);
      S.lastFlow = f1;
      l.push([U(0.05, 0.5), f1]);
      if (R() < 0.4) l.push([T * U(0.5, 0.75), weigh(fl)]);
      l.sort((a, b) => a[0] - b[0]);
      S.plan = l;
      S.len = T;
      S.age = 0;
    };

    /* how the oil around it, and whatever presses on it, bends an outline. The push is read at points round the rim and split into
       twice, three and four times round; each springs back like a drop does, finer ones faster */
    function bend(b, l, w, dt) {
      let c2 = 0,
        s2 = 0,
        c3 = 0,
        s3 = 0,
        c4 = 0,
        s4 = 0;
      const P = b.dents,
        r = l.r;
      for (let i = 0; i < NR; i++) {
        const c = RC[i],
          s = RS[i],
          v = current(l.x + c * r, l.y + s * r, b);
        let u = ((v[0] - l.vx) * c + (v[1] - l.vy) * s) / r;
        for (const d of P) {
          const dx = d.x - l.x,
            dy = d.y - l.y,
            q = Math.hypot(dx, dy) || 1e-4,
            p = (d.r + r - q) / r;
          if (p <= 0) continue;
          const h = (dx * c + dy * s) / q;
          if (h > 0.1) u -= Math.min(p, 0.7) * 5.5 * h * h * h;
        }
        const a = c * c - s * s,
          e = 2 * c * s,
          a3 = a * c - e * s,
          e3 = a * s + e * c;
        c2 += u * a;
        s2 += u * e;
        c3 += u * a3;
        s3 += u * e3;
        c4 += u * (a * a - e * e);
        s4 += u * 2 * a * e;
      }
      if (th.petri) {
        c3 += 2.6 * Math.sin(S.t * 0.8 + l.ph);
        s3 += 2.6 * Math.cos(S.t * 0.63 + l.ph * 2);
        c4 += 2.6 * Math.sin(S.t * 0.7 + l.ph * 5);
        s4 += 2.6 * Math.cos(S.t * 0.9 + l.ph * 4);
        c2 += 3.6 * Math.sin(S.t * 0.5 + l.ph * 3);
        s2 += 3.6 * Math.cos(S.t * 0.41 + l.ph * 6);
      }
      const g = (th.firm ? 0.9 : 2) / NR,
        w3 = Math.min(30, w * 1.75),
        w4 = Math.min(40, w * 2.5),
        lim = (v, m) => clamp(v * g, -m, m);
      l.ex += lim(c2, 6) * 1.15 * dt;
      l.ey += lim(s2, 6) * 1.15 * dt;
      l.va += (-l.ax * w3 * w3 - l.va * w3 * 0.8) * dt;
      l.vb += (-l.ay * w3 * w3 - l.vb * w3 * 0.8) * dt;
      l.vc += (-l.bx * w4 * w4 - l.vc * w4 * 0.8) * dt;
      l.vd += (-l.by * w4 * w4 - l.vd * w4 * 0.8) * dt;
      l.ax += (l.va + lim(c3, 6) * 1.6) * dt;
      l.ay += (l.vb + lim(s3, 6) * 1.6) * dt;
      l.bx += (l.vc + lim(c4, 6) * 1.7) * dt;
      l.by += (l.vd + lim(s4, 6) * 1.7) * dt;
      const e3 = Math.hypot(l.ax, l.ay),
        e4 = Math.hypot(l.bx, l.by);
      /* surface tension: the more it is drawn out, the less room for corners */ const o =
          1 - 1.35 * Math.min(0.4, Math.hypot(l.ex, l.ey)),
        m3 = (th.lamp ? 0.08 : th.firm ? 0.05 : 0.17) * o,
        m4 = (th.lamp ? 0.025 : th.firm ? 0.02 : 0.07) * o;
      if (e3 > m3) {
        l.ax *= m3 / e3;
        l.ay *= m3 / e3;
      }
      if (e4 > m4) {
        l.bx *= m4 / e4;
        l.by *= m4 / e4;
      }
    }

    /* ---- one step of oil time ---- */
    function physics(dt) {
      S.t += dt;
      magnets();
      const B = S.bodies,
        t = S.t;
      if (th.lamp && (S.mt = (S.mt || 0) - dt) < 0) {
        S.mt = 0.2;
        const P = B.find((b) => b.pool && !b.hold);
        if (P && P.L.length < MAXL - 1)
          sink: for (const b of B)
            if (b !== P && !b.busy && !b.dying && !b.thin && b.L.length + P.L.length <= MAXL)
              for (const p of b.L)
                if (p.h < 0.72 && p.y < -hy * 0.35)
                  for (const q of P.L)
                    if (q.base && dist(p, q) < p.r + q.r + 0.016) {
                      fuse(b, P, p, q, true, 1.5).pool = true;
                      break sink;
                    }
      }
      /* magnetic fluid runs together: whatever touches becomes one, small ones swallowed, large ones joined side by side */
      if (th.sticky && (S.mt = (S.mt || 0) - dt) < 0) {
        S.mt = 0.08;
        const l = S.bodies.filter(
          (b) =>
            (!b.busy || b.push) && !b.dying && !b.thin && b.age > 0.15 && !(b.apart > S.t - 0.6),
        );
        meet: for (let i = 0; i < l.length; i++)
          for (let j = i + 1; j < l.length; j++) {
            if (!fits(l[i], l[j])) continue;
            /* the softer outline of the two is taken on first, so that joining does not move it */
            const kt = Math.min(tight(l[i]), tight(l[j])) * 1.08;
            if ((l[i].K.length && l[i].k > kt) || (l[j].K.length && l[j].k > kt)) continue;
            for (const p of l[i].L)
              for (const q of l[j].L)
                if (!p.pin && !q.pin && dist(p, q) < p.r + q.r + (th.slick ? 0.058 : 0.012)) {
                  const lobes = l[i].L.length + l[j].L.length;
                  fuse(
                    l[i],
                    l[j],
                    p,
                    q,
                    Math.min(p.r, q.r) < Math.max(p.r, q.r) * 0.7 || lobes > 3,
                    1.3,
                  ).hard = Math.max(l[i].hard, l[j].hard);
                  break meet;
                }
          }
      }
      for (const b of B) {
        if (b.pool) {
          b.busy = 1;
          b.held = 0;
          b.home = null;
        }
        b.dents.length = 0;
        b.soft = 0;
        if (b.clean) b.clean *= Math.exp(-dt / 9);
        b.c = centre(b);
        b.age += dt;
        /* its partner is gone, or it has waited too long: let it go */
        b.held = b.busy ? (b.held || 0) + dt : 0;
        const lost = (b.mate && !alive(b.mate)) || (b.into && !alive(b.into));
        if (lost || b.held > 15) {
          b.mate = b.into = null;
          if (!b.dying) {
            b.busy = 0;
            b.hold = false;
            for (const l of b.L) {
              l.to = null;
              l.ot = null;
            }
          }
          b.held = 0;
        }
      }
      for (const x of S.tasks.slice()) {
        x.t += dt;
        if (x.f(x.t, dt)) S.tasks.splice(S.tasks.indexOf(x), 1);
      }
      const ease = 1 - Math.exp(-dt * 6);
      S.focus = null;
      for (let i = S.cur.length - 1; i >= 0; i--) {
        const c = S.cur[i];
        c.t += dt;
        if (c.t > c.life) S.cur.splice(i, 1);
        else if (c.focus) S.focus = c.focus() || S.focus;
      }
      for (const b of B)
        if (b.push) {
          const p = b.push;
          p.t += dt;
          const e = sm(0, p.rise, p.t) * (1 - sm(p.life, p.life + 0.9, p.t));
          p.x = p.vx * e;
          p.y = p.vy * e;
          if (p.t > p.life + 0.9) {
            b.push = null;
            b.hard = R();
            if (!p.soft) b.busy = 0;
          } else if (!p.soft) S.focus = S.focus || b.c;
        }
      for (const b of B) {
        const c = b.c || centre(b);
        let hv = [0, 0];
        if (b.home && !b.free && !b.push) {
          const dx = b.home.x - c.x,
            dy = b.home.y - c.y,
            d = Math.hypot(dx, dy) || 1,
            v = Math.min(d * 1.1, 0.42);
          hv = [(dx / d) * v, (dy / d) * v];
          const w = current(c.x, c.y, b);
          b.home.x += w[0] * dt;
          b.home.y += w[1] * dt;
          if (d < 0.03) b.home = null;
        }
        for (const l of b.L) {
          const cw = current(l.x, l.y, b),
            big = mix(1.12, 0.82, clamp(l.r / 0.35, 0, 1));
          let vx = hv[0] + cw[0] * big,
            vy = hv[1] + cw[1] * big;
          if (b.push && !b.push.soft) {
            const p = b.push,
              al = clamp(
                ((l.x - c.x) * p.vx + (l.y - c.y) * p.vy) / (Math.hypot(p.vx, p.vy) * (p.r + 0.05)),
                -1,
                1,
              );
            vx = vx * 0.25 + p.x * (1 + 0.14 * al);
            vy = vy * 0.25 + p.y * (1 + 0.14 * al);
          } else if (!b.busy && !l.pin && b.age > 3) {
            const ox = Math.abs(l.x) - hx * 0.94,
              oy = Math.abs(l.y) - hy * 0.94;
            if (ox > 0) vx -= Math.sign(l.x) * Math.min(0.16, ox * 0.9);
            if (oy > 0) vy -= Math.sign(l.y) * Math.min(0.16, oy * 0.9);
          }
          if (b.spin) {
            vx += -(l.y - c.y) * b.spin;
            vy += (l.x - c.x) * b.spin;
          }
          if (th.lamp && !l.base) {
            const v = (l.y + hy) / (2 * hy);
            l.h = clamp(
              l.h + dt * (v < 0.24 ? 0.4 : v > 0.7 ? -0.3 * (1 + v) : l.h > 0.5 ? -0.035 : -0.02),
              0,
              1,
            );
            vy += (l.h - 0.5) * (0.5 + l.r * 1.1) * (S.calm ? 0.6 : 1);
          } else if (th.petri && !l.pin && !b.push) {
            const a = l.ph + 1.9 * Math.sin(t * 0.21 + l.ph * 3) + t * 0.11 * Math.sin(l.ph),
              v = 0.075;
            vx += Math.cos(a) * v;
            vy += Math.sin(a) * v;
            /* cells keep to a few colonies, which wander */ let w = 0,
              gx = 0,
              gy = 0;
            for (let i = 0; i < 3; i++) {
              const cx = hx * 0.62 * Math.sin(t * 0.043 + i * 2.1 + 1),
                cy = hy * 0.55 * Math.sin(t * 0.057 + i * 2.7),
                dx = cx - l.x,
                dy = cy - l.y,
                q = dx * dx + dy * dy,
                e = Math.exp(-q * 1.6);
              gx += dx * e;
              gy += dy * e;
              w += e;
            }
            vx += (gx / (w + 0.05)) * 0.2;
            vy += (gy / (w + 0.05)) * 0.2;
          }
          if (l.base) {
            l.pin.y = l.y0 + 0.022 * Math.sin(t * 0.45 + l.x * 2.6);
            l.rt += (l.r0 - l.rt) * dt * 0.3;
          }
          if (l.pin) {
            vx = (l.pin.x - l.x) * 1.4 + cw[0] * 0.3;
            vy = (l.pin.y - l.y) * 1.4 + cw[1] * 0.1;
          }
          if (l.to) {
            vx = (l.to.x - l.x) * 3.6;
            vy = (l.to.y - l.y) * 3.6;
            const v = Math.hypot(vx, vy);
            if (v > 1.5) {
              vx *= 1.5 / v;
              vy *= 1.5 / v;
            }
            vx += cw[0] * 0.35;
            vy += cw[1] * 0.35;
          }
          if (l.go) {
            const g = l.go,
              f = Math.exp(-(g.t += dt) / g.tau);
            vx += g.x * f;
            vy += g.y * f;
            if (f < 0.03) l.go = null;
          }
          l.fx = vx;
          l.fy = vy;
        }
        for (const k of b.K)
          if (k.rest) {
            const d = dist(k.a, k.b) || 1e-4,
              c0 = clamp((k.rest - d) * 3.2, -0.9, 0.9),
              ux = (k.b.x - k.a.x) / d,
              uy = (k.b.y - k.a.y) / d,
              ma = k.a.r * k.a.r,
              mb = k.b.r * k.b.r,
              w = mb / (ma + mb + 1e-9);
            if (!k.a.to) {
              k.a.fx -= ux * c0 * w * 2;
              k.a.fy -= uy * c0 * w * 2;
            }
            if (!k.b.to) {
              k.b.fx += ux * c0 * (1 - w) * 2;
              k.b.fy += uy * c0 * (1 - w) * 2;
            }
          }
      }
      for (let i = 0; i < B.length; i++)
        for (let j = i + 1; j < B.length; j++) {
          const a = B[i],
            b = B[j];
          if (a.mate === b || a.thin || b.thin || a.dying || b.dying) continue;
          const drawn = th.sticky && !(a.apart > t) && !(b.apart > t) && fits(a, b),
            /* what is about to join is not dented first: the dent would vanish in one frame */
            bite = drawn ? 1 - sm(0, 0.6, t - Math.max(a.apart || -9, b.apart || -9)) : 1;
          if (drawn) {
            const k = Math.min(tight(a), tight(b));
            for (const p of a.L)
              for (const q of b.L) {
                const dx = q.x - p.x,
                  dy = q.y - p.y,
                  d = Math.hypot(dx, dy) || 1e-4,
                  gap = d - p.r - q.r;
                if (gap > 0.34 || p.pin || q.pin) continue;
                const v = 0.13 * (1 - Math.max(gap, 0) / 0.34),
                  w = (q.r * q.r) / (p.r * p.r + q.r * q.r);
                p.fx += (dx / d) * v * w;
                p.fy += (dy / d) * v * w;
                q.fx -= (dx / d) * v * (1 - w);
                q.fy -= (dy / d) * v * (1 - w);
                if (gap < 0.2) {
                  a.soft = Math.min(a.soft || k, k);
                  b.soft = Math.min(b.soft || k, k);
                }
              }
          }
          const held = a.into === b || b.into === a,
            sib = a.grp && a.grp === b.grp;
          if (sib || (a.z !== b.z && !held)) continue;
          const soft = held
            ? a.into === b
              ? b
              : a
            : a.foam !== b.foam
              ? a.foam
                ? b
                : a
              : a.hard < b.hard
                ? a
                : b;
          for (const p of a.L)
            for (const q of b.L) {
              const m = p.r + q.r + 0.014,
                dx = q.x - p.x,
                dy = q.y - p.y;
              if (Math.abs(dx) > m + 0.04 || Math.abs(dy) > m + 0.04) continue;
              const d = Math.hypot(dx, dy) || 1e-4;
              if (d > m + 0.04) continue;
              const h = soft === a ? q : p,
                f = soft === a ? p : q;
              if (soft.dents.length < MAXD || d < m) {
                /* one that has landed well inside another lies over it instead of biting a hole */ const lie =
                  (held ? 1 : sm(f.r * 0.8, f.r + h.r * 0.65, d)) * bite;
                if (lie > 0.02)
                  soft.dents.push({ x: h.x, y: h.y, r: (h.r + 0.009) * lie, o: m - d });
              }
              if (d < m && !held) {
                const v = Math.min(
                    (m - d) * (drawn && !a.busy && !b.busy ? 0.4 : a.foam || b.foam ? 7 : 4.5),
                    1.1,
                  ),
                  w = (q.r * q.r) / (p.r * p.r + q.r * q.r);
                if (!p.to && !p.pin) {
                  p.fx -= (dx / d) * v * w * 1.6;
                  p.fy -= (dy / d) * v * w * 1.6;
                }
                if (!q.to && !q.pin) {
                  q.fx += (dx / d) * v * (1 - w) * 1.6;
                  q.fy += (dy / d) * v * (1 - w) * 1.6;
                }
              }
              void f;
            }
        }
      const st = S.stir;
      let snapped = null;
      for (let i = S.jets.length - 1; i >= 0; i--)
        if ((S.jets[i].left -= dt) <= 0) S.jets.splice(i, 1);
      for (const b of B) {
        if (b.dents.length > MAXD) {
          b.dents.sort((x, y) => y.o - x.o);
          b.dents.length = MAXD;
        }
        const drag = b.thin ? 1 - Math.exp(-dt * 1.5) : ease;
        for (const l of b.L) {
          if (st && !l.pin) {
            const d2 = (l.x - st.x) ** 2 + (l.y - st.y) ** 2,
              f = Math.exp(-d2 / 0.06);
            l.fx += st.vx * f;
            l.fy += st.vy * f;
          }
          l.vx += (l.fx - l.vx) * drag;
          l.vy += (l.fy - l.vy) * drag;
          l.x += l.vx * dt;
          l.y += l.vy * dt;
          const sp = Math.hypot(l.vx, l.vy),
            an = Math.atan2(l.vy, l.vx),
            s = b.foam ? Math.min(0.08, sp * 0.1) : Math.min(0.26, sp * 0.3),
            tx = l.sx + s * Math.cos(2 * an),
            ty = l.sy + s * Math.sin(2 * an),
            w = clamp(2.6 / Math.sqrt(l.r + 0.02), 4, 16);
          l.wx += ((tx - l.ex) * w * w - l.wx * w * 0.75) * dt;
          l.wy += ((ty - l.ey) * w * w - l.wy * w * 0.75) * dt;
          if (l.r > 0.03) bend(b, l, w, dt);
          l.ex += l.wx * dt;
          l.ey += l.wy * dt;
          {
            const e = Math.hypot(l.ex, l.ey);
            if (e > 0.4) {
              l.ex *= 0.4 / e;
              l.ey *= 0.4 / e;
            }
          }
          if (th.rock) for (const c of S.cur) if (c.press) l.r *= 1 + c.press(l.x, l.y) * dt;
          l.r += (l.rt - l.r) * (1 - Math.exp(-dt * (th.rock ? 1.6 : 3.4)));
          if (l.shrink) {
            l.rt = 0;
            l.r *= Math.exp(-dt * l.shrink);
          }
          l.s += (l.st - l.s) * (1 - Math.exp(-dt * 2.6));
          if (th.drift) {
            l.s += th.drift * dt;
            l.st += th.drift * dt;
          }
          const o = l.ot == null ? b.rest : l.ot;
          l.op += (o - l.op) * (1 - Math.exp(-dt * (l.ot == null ? 0.62 : 3)));
          if (b.off) {
            const f = 1 - Math.exp(-dt * 0.1);
            l.mx += (l.x + b.off[0] - l.mx) * f;
            l.my += (l.y + b.off[1] - l.my) * f;
          }
        }
        for (const k of b.K) {
          const mn = Math.min(k.a.r, k.b.r),
            q = dist(k.a, k.b) / Math.max(k.a.r + k.b.r, 1e-4),
            x = Math.max(0, q - 0.42);
          let m = mn * 0.96 * Math.exp(-x * x * (k.give || 1.55)) * k.w;
          if (k.thread) m = Math.max(k.thread, m * 0.4);
          if (k.drop) m = Math.max(m, k.a.r * k.drop);
          const ct = Math.max(k.cut || 0, k.snap || 0);
          if (ct) m = m * (1 - ct) - mn * 0.03 * ct;
          k.rm = k.rm === -1 ? m : k.rm + (m - k.rm) * (1 - Math.exp(-dt * (k.snap ? 60 : 9)));
          /* a neck this thin cannot hold: it goes at once, slow motion or not */
          if (!b.hold && !b.thin && !k.drop && !(k.keep > t)) {
            const wall = dt / Math.max(S.tempo * S.rate, 0.03);
            k.thin = k.rm < Math.max(0.011, mn * 0.42) ? (k.thin || 0) + wall : 0;
            if (k.snap || k.thin > 0.9 || k.rm < Math.max(0.0095, mn * 0.27)) {
              k.snap = Math.min(
                1,
                (k.snap || 0) + dt * Math.max(9, 4 / Math.max(S.tempo * S.rate, 0.05)),
              );
              if (k.snap >= 1) (snapped || (snapped = [])).push([b, k]);
            }
          }
        }
        for (const x of b.T)
          if (!x.held) {
            x.f -= dt * (1.15 + 1.4 * (1 - x.f));
          }
        b.T = b.T.filter((x) => x.f > 0 && b.L.includes(x.l));
        b.k +=
          ((b.hold ? b.kt : b.soft || tight(b)) - b.k) * (1 - Math.exp(-dt * (b.soft ? 8 : 3.5)));
      }
      if (snapped)
        for (const [b, k] of snapped)
          if (alive(b) && b.K.includes(k)) {
            beads(k, 1 + Math.floor(R() * 3));
            for (const p of part(b, k)) {
              p.busy = 0;
              for (const l of p.L) {
                l.to = null;
                l.ot = null;
              }
            }
          }
      for (let i = B.length - 1; i >= 0; i--) {
        const b = B[i],
          c = centre(b),
          l = b.L[0];
        if (b.dying && b.L.every((q) => q.r < 0.012)) {
          B.splice(i, 1);
          continue;
        }
        if (!b.busy && b.L.length === 1 && l.r < 0.05 && l.rt < 0.06) {
          const d = dot(l.x, l.y, Math.max(l.r, 0.012), l.s, l.op, l.vx, l.vy);
          d.r = l.r;
          d.front = true;
          B.splice(i, 1);
          continue;
        }
        if (
          !b.busy &&
          !b.thin &&
          (Math.abs(c.x) > hx + 0.55 || Math.abs(c.y) > hy + 0.55) &&
          b.L.every((q) => Math.abs(q.x) > hx + q.r + 0.1 || Math.abs(q.y) > hy + q.r + 0.1)
        )
          B.splice(i, 1);
      }
      const D = S.dots;
      for (let i = D.length - 1; i >= 0; i--) {
        const d = D[i];
        d.r += (d.rt - d.r) * (1 - Math.exp(-dt * 4));
        if (d.rt === 0 && d.r < 0.002) {
          D.splice(i, 1);
          continue;
        }
        if (d.host) {
          if (!B.includes(d.hb) || !d.hb.L.includes(d.host)) {
            const nb = B.find((b) => b.L.includes(d.host));
            if (nb) d.hb = nb;
            else {
              d.host = null;
              d.rt = 0;
              continue;
            }
          }
          const w = Math.sin(t * 0.4 + d.sd) * 0.012;
          d.x = d.host.x + d.ox + w;
          d.y = d.host.y + d.oy - w;
          continue;
        }
        const cw = current(d.x, d.y, null);
        let fx = cw[0] * 1.02 + 0.03 * Math.sin(d.y * 3.1 + t * 0.3 + d.sd),
          fy = cw[1] * 1.02 + 0.03 * Math.sin(d.x * 2.7 - t * 0.26 + d.sd * 2) + 0.012;
        if (d.front || true)
          for (const b of B)
            if (!b.thin)
              for (const l of b.L) {
                const m = l.r + d.r + 0.008,
                  dx = d.x - l.x,
                  dy = d.y - l.y;
                if (Math.abs(dx) < m && Math.abs(dy) < m) {
                  const q = Math.hypot(dx, dy) || 1e-4;
                  if (q < m) {
                    const v = Math.min((m - q) * 6, 0.9);
                    fx += (dx / q) * v + l.vx * 0.5;
                    fy += (dy / q) * v + l.vy * 0.5;
                  }
                }
              }
        for (let j = 0; j < i; j++) {
          const e = D[j],
            m = d.r + e.r + 0.004,
            dx = d.x - e.x,
            dy = d.y - e.y;
          if (dx < m && dx > -m && dy < m && dy > -m && !e.host) {
            const q = Math.hypot(dx, dy) || 1e-4;
            if (q < m) {
              const v = (m - q) * 4;
              fx += (dx / q) * v;
              fy += (dy / q) * v;
            }
          }
        }
        if (st) {
          const f = Math.exp(-((d.x - st.x) ** 2 + (d.y - st.y) ** 2) / 0.04);
          fx += st.vx * f;
          fy += st.vy * f;
        }
        const e = 1 - Math.exp(-dt * 3.2);
        d.vx += (fx - d.vx) * e;
        d.vy += (fy - d.vy) * e;
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        if (Math.abs(d.x) > hx + 0.1 || Math.abs(d.y) > hy + 0.1) d.rt = 0;
      }
      if (st) {
        const f = Math.exp(-dt * 5);
        st.vx *= f;
        st.vy *= f;
      }
    }

    const fire = (k, arg) => {
      const ok = E[k](arg);
      if (ok) {
        S.last = k;
        if (opts.onMove) opts.onMove(k);
      }
      return ok;
    };
    /* one clock for everything. Fast and slow stretches alternate in real time and take no notice of what the oil is doing, so
       slow motion falls in the middle of things: a neck half drawn, a front half way across */
    const quick = (secs) => {
      S.kick = 1.2;
      S.phase = 'burst';
      S.left = Math.max(S.left, secs);
    };
    /* the theme's rate. Nothing brakes it with Reduce flashing off, so at its own speed a theme may have another one: free in themes.js */
    const pace = () => (S.full && !S.calm && S.speed === 'theme' && th.free) || th.speed;
    const mode = () => (S.speed === 'vary' || Object.hasOwn(STEADY, S.speed) ? S.speed : th.time);
    /* the spikes stand on a lattice, and every lobe carries its own piece of it along. Lobes that are joined have to agree: when two
       meet, one shifts by whole rows, which nobody can see, and what is left of the difference is eased away. So blobs join and part
       without a spike coming or going */
    const PITCH = 0.088,
      ROW = PITCH * 0.8660254;
    const rows = (x, y) => {
      let best = [0, 0],
        m = 9;
      const j0 = Math.round(y / ROW);
      for (let j = j0 - 1; j <= j0 + 1; j++) {
        const i = Math.round((x - (j * PITCH) / 2) / PITCH),
          vx = (i + j / 2) * PITCH,
          vy = j * ROW,
          d = Math.hypot(x - vx, y - vy);
        if (d < m) {
          m = d;
          best = [vx, vy];
        }
      }
      return best;
    };
    const knit = (dt) => {
      const e = 1 - Math.exp(-dt * 6);
      for (const b of S.bodies) {
        const fresh = new Set();
        for (const l of b.L) {
          if (l.gx == null) fresh.add(l);
          else {
            l.gx += l.x - l.ux;
            l.gy += l.y - l.uy;
          }
          l.ux = l.x;
          l.uy = l.y;
        }
        while (fresh.size) {
          let any = false;
          for (const k of b.K)
            if (fresh.has(k.a) !== fresh.has(k.b)) {
              const [to, from] = fresh.has(k.a) ? [k.a, k.b] : [k.b, k.a];
              to.gx = from.gx;
              to.gy = from.gy;
              fresh.delete(to);
              any = true;
            }
          if (any) continue;
          const [l] = fresh;
          l.gx = l.x;
          l.gy = l.y;
          fresh.delete(l);
        }
        for (const k of b.K) {
          if (!k.knit) {
            k.knit = true;
            const far = comp(b, k.b, k);
            if (!far.has(k.a)) {
              const [vx, vy] = rows(k.b.gx - k.a.gx, k.b.gy - k.a.gy);
              for (const l of far) {
                l.gx -= vx;
                l.gy -= vy;
              }
            }
          }
          const w = k.b.r ** 2 / (k.a.r ** 2 + k.b.r ** 2 + 1e-9),
            /* no faster than the fluid itself moves */
            f = Math.min(
              e,
              (dt * 0.9) / Math.max(Math.hypot(k.b.gx - k.a.gx, k.b.gy - k.a.gy), 1e-6),
            ),
            x = (k.b.gx - k.a.gx) * f,
            y = (k.b.gy - k.a.gy) * f;
          k.a.gx += x * w;
          k.a.gy += y * w;
          k.b.gx -= x * (1 - w);
          k.b.gy -= y * (1 - w);
        }
      }
    };
    function step(dt) {
      const own = mode(),
        top = own === 'vary' ? (S.phase === 'hold' ? S.slow : 1) : STEADY[own],
        goal = S.freeze ? 0 : Math.min(top, S.calm ? 0.35 : top);
      S.rate += (pace() - S.rate) * (1 - Math.exp(-dt * 1.1));
      /* two easings in a row, so speed neither starts nor stops changing abruptly: about three seconds from one to the other */ const rate =
        1 - Math.exp(-dt * (S.freeze ? 4.5 : S.kick > 0 ? 5 : goal > S.aim ? 1.35 : 1.05));
      S.kick -= dt;
      S.aim += (goal - S.aim) * rate;
      S.tempo += (S.aim - S.tempo) * rate;
      if (S.freeze && S.tempo < 0.004) S.tempo = 0;
      S.brake += (S.brakeTo - S.brake) * (1 - Math.exp(-dt * (S.brakeTo < S.brake ? 9 : 0.9)));
      const od = dt * S.tempo * S.rate * S.brake;
      if (!S.freeze) {
        S.left -= dt;
        if (S.phase === 'hold') {
          if (S.left <= 0 && !opts.manual) {
            S.phase = 'burst';
            S.left = U(th.burst[0], th.burst[1]) * 2.3;
            S.late = 0;
          }
        } else if (S.left <= 0) {
          S.late += dt;
          if (S.cur.length || S.tasks.length || S.late > 1.2) {
            S.phase = 'hold';
            S.left = 2.5 + U(th.hold[0], th.hold[1]) * 1.3;
            S.slow = th.slow * U(1.1, 1.7);
            S.late = 0;
          }
        }
        if (!opts.manual) {
          S.age += od;
          S.fill -= od;
          if (S.fill <= 0) {
            S.fill = 0.8;
            fill();
          }
          if (!S.plan.length && S.age >= S.len) {
            stock();
            arrange();
            plan();
          }
          S.wait -= dt;
          while (S.plan.length && S.age > S.plan[0][0] && S.wait <= 0) {
            const k = S.plan.shift()[1];
            if (S.calm && (HEAVY[k] || k === 'squirt')) continue;
            if (!fire(k))
              for (const o of ['join', 'inject', 'sweep']) if (th.w[o] && fire(o)) break;
          }
        }
      }
      let n = Math.max(1, Math.ceil(od / 0.02));
      if (od > 0) for (let i = 0; i < n; i++) physics(od / n);
      if (th.ferro) knit(od);
    }
    const api = {
      S,
      step,
      E,
      MAXL,
      size(a) {
        const ox = hx,
          oy = hy;
        hx = Math.sqrt(a);
        hy = 1 / hx;
        for (const b of S.bodies) {
          for (const l of b.L) {
            l.x *= hx / ox;
            l.y *= hy / oy;
            if (l.pin) {
              l.pin.x *= hx / ox;
              l.pin.y *= hy / oy;
            }
          }
          b.home = null;
        }
        for (const d of S.dots) {
          d.x *= hx / ox;
          d.y *= hy / oy;
        }
      },
      get half() {
        return [hx, hy];
      },
      get theme() {
        return th;
      },
      /* the speed in use: 'slow', 'normal', 'fast' or 'vary' */
      get mode() {
        return mode();
      },
      theme_(t) {
        if (th.lamp && !t.lamp) unpool();
        for (const b of S.bodies) b.foam = t.petri ? 1 : 0;
        th = t;
        if (t.lamp && !S.bodies.some((b) => b.pool)) pool();
        if (S.phase === 'hold') S.left = Math.min(S.left, 0.6);
      },
      reset(t, seed) {
        if (seed != null) R = rng(seed);
        th = t;
        S.pole = ((seed == null ? R() * 1e6 : seed) * 2.399963) % TAU;
        S.bodies.length =
          S.dots.length =
          S.tasks.length =
          S.plan.length =
          S.jets.length =
          S.cur.length =
            0;
        S.t = U(0, 50);
        magnets();
        S.phase = 'hold';
        S.left = 1.2;
        S.slow = th.slow;
        S.wv.length = 0;
        S.mt = 0;
        S.tempo = S.aim = mode() === 'vary' ? th.slow : STEADY[mode()];
        S.rate = pace();
        S.kick = 0;
        S.brake = S.brakeTo = 1;
        S.len = S.age = 0;
        S.lastFlow = '';
        const n = Math.round(U(th.big[0], th.big[1]));
        let a = 0;
        if (th.lamp) pool(true);
        for (let i = 0; i < n && a < th.cover * 1.15; i++) {
          const r = i < 2 ? U(0.75, 1) * th.size[1] : mix(th.size[0], th.size[1], R() * R()),
            [x, y] = place(r),
            b = newBody(
              x,
              y,
              r,
              i < 3 ? R() < th.chain + 0.3 : R() < th.chain * 0.7,
              R() < 0.25 ? 0.8 : th.rest,
            );
          a += area(b);
          b.age = 1;
        }
        for (let i = 0; i < 90; i++) physics(0.03);
        for (const b of S.bodies) b.home = null;
        sprinkle(th.dots, true);
        for (let i = 0; i < 40; i++) physics(0.02);
      },
      play(k) {
        S.freeze = false;
        quick(4);
        if (fire(k)) return true;
        /* nothing suitable in view: grow what is missing in the open, then play it */
        const n = k === 'join' || k === 'wrap' ? 2 : 1;
        for (let i = 0; i < n; i++) {
          let best = null,
            bs = -9;
          for (let j = 0; j < 24; j++) {
            const x = U(-0.7, 0.7) * hx,
              y = U(-0.65, 0.65) * hy,
              g = room(x, y);
            if (g > bs) {
              bs = g;
              best = [x, y];
            }
          }
          const b = newBody(best[0], best[1], 0.012, false, 1);
          b.L[0].rt = k === 'scatter' ? 0.25 : clamp(mix(th.size[0], th.size[1], 0.3), 0.14, 0.17);
          b.age = 1;
          b.home = { x: best[0], y: best[1] };
        }
        let next = 0.8;
        task((t) => {
          if (t < next) return false;
          if (fire(k) || t > 4) return true;
          next = t + 0.3;
          return false;
        });
        return true;
      },
      drop(x, y) {
        const b = newBody(x, y, 0.012, false, 1);
        b.L[0].rt = mix(th.size[0], th.size[1], 0.4);
        b.age = 1;
        b.home = { x, y };
        quick(1.6);
        return b;
      },
      /* which body is under a point */
      at(x, y) {
        let best = null,
          bd = 0.012;
        for (const b of S.bodies)
          if (!b.thin)
            for (const l of b.L) {
              const d = Math.hypot(l.x - x, l.y - y) - l.r;
              if (d < bd) {
                bd = d;
                best = b;
              }
            }
        return best;
      },
      poke(x, y) {
        const b = api.at(x, y);
        if (!b) {
          api.drop(x, y);
          return 'drop';
        }
        if (b.busy) return null;
        quick(2.4);
        const big = biggest(b).r;
        if (b.K.length) {
          E.snap(b);
          return 'snap';
        }
        if (big > 0.1) {
          const k = R() < 0.5 ? 'slice' : 'inject';
          E[k](b);
          return k;
        }
        E.sweep(b);
        return 'sweep';
      },
      stir(x, y, vx, vy) {
        quick(1.4);
        S.stir = { x, y, vx: clamp(vx, -2.5, 2.5), vy: clamp(vy, -2.5, 2.5) };
      },
    };
    return api;
  }
  /* every theme once in a random order, then again in another; never the one that is showing */
  const shuffled = (n, rand = Math.random) => {
    let left = [];
    return (now) => {
      left = left.filter((i) => i !== now);
      if (!left.length) {
        for (let i = 0; i < n; i++) if (i !== now) left.push(i);
        for (let i = left.length - 1; i > 0; i--) {
          const j = Math.floor(rand() * (i + 1));
          [left[i], left[j]] = [left[j], left[i]];
        }
      }
      return left.pop();
    };
  };
  window.BrewSim = { create, shuffled };
})();
