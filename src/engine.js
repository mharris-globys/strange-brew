/* WebGL2 plumbing: programs, the noise tile, one draw per body, one for each layer of small bubbles, and the governor that
   trades resolution for frame rate. */
(function () {
  const TIERS = [0.45, 0.55, 0.65, 0.75, 0.87, 1, 1.2, 1.4],
    SHARP = 5760000,
    BASE = 2073600;
  /* the switch "Reduce flashing" where nobody has set it: off, the full effect. create(canvas, { calm: true }) starts with it on */
  const CALM = false;
  function create(canvas, opts) {
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
    });
    if (!gl) return null;
    const X = BREW_SHADERS,
      THEMES = BREW_THEMES,
      float =
        gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float');
    const tq = gl.getExtension('EXT_disjoint_timer_query_webgl2'),
      di = gl.getExtension('WEBGL_debug_renderer_info');
    const gpu = di ? gl.getParameter(di.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
      soft = /swiftshader|llvmpipe|basic render|software/i.test(gpu);
    const errs = [];
    const prog = (v, f) => {
      const p = gl.createProgram();
      for (const [t, s] of [
        [gl.VERTEX_SHADER, v],
        [gl.FRAGMENT_SHADER, f],
      ]) {
        const h = gl.createShader(t);
        gl.shaderSource(h, s);
        gl.compileShader(h);
        gl.attachShader(p, h);
        if (!gl.getShaderParameter(h, gl.COMPILE_STATUS)) errs.push(gl.getShaderInfoLog(h));
      }
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) errs.push(gl.getProgramInfoLog(p));
      const u = {},
        n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) || 0;
      for (let i = 0; i < n; i++) {
        const k = gl.getActiveUniform(p, i).name.replace('[0]', '');
        u[k] = gl.getUniformLocation(p, k);
      }
      return { p, u };
    };
    const Pn = prog(X.VS_FULL, X.FS_NOISE),
      Pb = prog(X.VS_BODY, X.FS_BODY),
      Pd = prog(X.VS_DOT, X.FS_DOT),
      Pg = prog(X.VS_FULL, X.FS_BACK);
    const F = float
      ? {
          drive: prog(X.VS_DRIVE, X.FS_DRIVE),
          vel: prog(X.VS_FULL, X.FS_VEL),
          div: prog(X.VS_FULL, X.FS_DIV),
          pres: prog(X.VS_FULL, X.FS_PRES),
          proj: prog(X.VS_FULL, X.FS_PROJ),
          dye: prog(X.VS_FULL, X.FS_DYE),
        }
      : null;
    if (errs.length) {
      console.error(errs.join('\n'));
      if (opts.onFail) opts.onFail();
      return null;
    }
    const va = gl.createVertexArray();
    gl.bindVertexArray(va);

    /* the noise tile, drawn once */
    const N = 1024,
      noise = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, noise);
    gl.texStorage2D(gl.TEXTURE_2D, 11, float ? gl.RGBA16F : gl.RGBA8, N, N);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, noise, 0);
    gl.viewport(0, 0, N, N);
    gl.useProgram(Pn.p);
    gl.uniform1f(Pn.u.uSize, N);
    gl.disable(gl.BLEND);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(fb);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);

    /* one row of colour per theme */
    const ramps = gl.createTexture(),
      RW = 256,
      data = new Float32Array(RW * THEMES.length * 4);
    THEMES.forEach((t, y) => {
      const l = [...t.ramp, [1, t.ramp[0][1]]];
      for (let x = 0; x < RW; x++) {
        const s = (x + 0.5) / RW;
        let i = 0;
        while (i < l.length - 2 && s >= l[i + 1][0]) i++;
        let f = (s - l[i][0]) / (l[i + 1][0] - l[i][0]);
        f = f * f * (3 - 2 * f);
        for (let c = 0; c < 3; c++)
          data[(y * RW + x) * 4 + c] = l[i][1][c] * (1 - f) + l[i + 1][1][c] * f;
      }
    });
    gl.bindTexture(gl.TEXTURE_2D, ramps);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, RW, THEMES.length, 0, gl.RGBA, gl.FLOAT, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    const MAXDOT = 400,
      dotData = new Float32Array(MAXDOT * 8),
      dotBuf = gl.createBuffer(),
      vd = gl.createVertexArray();
    gl.bindVertexArray(vd);
    gl.bindBuffer(gl.ARRAY_BUFFER, dotBuf);
    gl.bufferData(gl.ARRAY_BUFFER, dotData.byteLength, gl.DYNAMIC_DRAW);
    for (const i of [0, 1]) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 32, i * 16);
      gl.vertexAttribDivisor(i, 1);
    }

    const sim = BrewSim.create(THEMES, {
      seed: opts.seed || (Math.random() * 1e9) | 0,
      onMove: opts.onMove,
      manual: opts.manual,
    });
    /* Reduce flashing. On, the flash guard below holds the scene back when a patch of it comes near the limit. Off, nothing is held
       back. A page may set cfg.calm at the start or at any time. Reduced motion (sim.S.calm) always wants it too: ask calmed() */
    let held = opts.calm === undefined ? CALM : !!opts.calm;
    const cfg = {
        get calm() {
          return held;
        },
        set calm(v) {
          held = !!v;
          sim.S.full = !held;
        },
      },
      calmed = () => held || sim.S.calm;
    cfg.calm = held;
    const look = {
        day: 0,
        dayTo: 0,
        ground: [0.965, 0.957, 0.965],
        a: 0,
        b: 0,
        m: 1,
        glass: 1,
        mat: new Float32Array(6),
        b0: [0, 0, 0],
        b1: [0, 0, 0],
        flow: F ? 1 : 0,
      },
      uL = new Float32Array(224),
      uK = new Float32Array(112),
      uKI = new Int32Array(28),
      uD = new Float32Array(32),
      uC = new Float32Array(16);
    const perf = { ms: 16.7, cpu: 0, gpu: null, frames: 0, slow: 0 },
      hist = new Float32Array(120);
    let hi = 0;
    const q = { tier: 5, auto: true, maxPx: BASE, wait: [], top: 5 };
    function size() {
      const r = canvas.getBoundingClientRect(),
        dpr = Math.min(2, window.devicePixelRatio || 1),
        w = Math.max(2, r.width * dpr),
        h = Math.max(2, r.height * dpr),
        base = Math.min(1, Math.sqrt(q.maxPx / (w * h))),
        most = Math.min(1, Math.sqrt(SHARP / (w * h)));
      const k = q.auto ? Math.min(most, base * TIERS[q.tier]) : base * (q.low || 1);
      const up = TIERS.findIndex((x) => base * x >= most * 0.999);
      q.top = up < 0 ? TIERS.length - 1 : up;
      const W = Math.max(2, Math.round(w * k)),
        H = Math.max(2, Math.round(h * k));
      if (canvas.width !== W || canvas.height !== H) {
        canvas.width = W;
        canvas.height = H;
      }
      const a = w / h,
        [x, y] = sim.half;
      if (Math.abs(x / y - a) > 0.002) sim.size(a);
    }

    /* ---- the flow inside the bodies ---- */
    const CELLS = 34000,
      FINE = 1.7,
      JACOBI = 14,
      MAXS = 160,
      spData = new Float32Array(MAXS * 8),
      uJ = new Float32Array(96),
      uH = new Float32Array(48);
    let fl = null;
    const spBuf = gl.createBuffer(),
      vs = gl.createVertexArray();
    gl.bindVertexArray(vs);
    gl.bindBuffer(gl.ARRAY_BUFFER, spBuf);
    gl.bufferData(gl.ARRAY_BUFFER, spData.byteLength, gl.DYNAMIC_DRAW);
    for (const i of [0, 1]) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 32, i * 16);
      gl.vertexAttribDivisor(i, 1);
    }
    function target(w, h) {
      const t = gl.createTexture(),
        f = gl.createFramebuffer();
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, w, h);
      for (const [k, v] of [
        [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
        [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
        [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
        [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
      ])
        gl.texParameteri(gl.TEXTURE_2D, k, v);
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      return { t, f, w, h };
    }
    function still() {
      if (fl)
        for (const x of [...fl.vel, ...fl.pres, ...fl.dye, fl.drive, fl.div]) {
          gl.deleteTexture(x.t);
          gl.deleteFramebuffer(x.f);
        }
      fl = null;
      if (!F) return;
      const [hx, hy] = sim.half,
        w = Math.round(Math.sqrt((CELLS * hx) / hy)),
        h = Math.round(CELLS / w),
        W = Math.round(w * FINE),
        H = Math.round(h * FINE),
        two = (a, b) => [target(a, b), target(a, b)];
      fl = {
        a: hx / hy,
        t: sim.S.t,
        vel: two(w, h),
        pres: two(w, h),
        dye: two(W, H),
        drive: target(w, h),
        div: target(w, h),
      };
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    function flow() {
      if (!F || !look.flow) return;
      const [hx, hy] = sim.half,
        S = sim.S;
      if (!fl || Math.abs(fl.a - hx / hy) > 0.002) still();
      const dt = Math.min(S.t - fl.t, 0.05);
      fl.t = S.t;
      if (!(dt > 1e-5)) return;
      const to = (x) => {
          gl.bindFramebuffer(gl.FRAMEBUFFER, x.f);
          gl.viewport(0, 0, x.w, x.h);
        },
        from = (unit, x) => {
          gl.activeTexture(gl.TEXTURE0 + unit);
          gl.bindTexture(gl.TEXTURE_2D, x.t || x);
        };
      const use = (P, x, tex) => {
          gl.useProgram(P.p);
          to(x);
          gl.uniform2f(P.u.uR, 1 / x.w, 1 / x.h);
          gl.uniform2f(P.u.uHalf, hx, hy);
          gl.uniform1f(P.u.uDt, dt);
          if (P.u.uFm) gl.uniform1f(P.u.uFm, look.mat[5]);
          let i = 0;
          for (const k in tex) {
            from(i, tex[k]);
            gl.uniform1i(P.u[k], i++);
          }
        },
        go = () => gl.drawArrays(gl.TRIANGLES, 0, 3);
      let n = 0;
      for (const b of S.bodies)
        if (!b.thin)
          for (const l of b.L)
            if (n < MAXS) {
              const o = n++ * 8;
              spData[o] = l.x;
              spData[o + 1] = l.y;
              spData[o + 2] = l.r;
              spData[o + 4] = l.vx;
              spData[o + 5] = l.vy;
            }
      use(F.drive, fl.drive, {});
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.bindVertexArray(vs);
      gl.bindBuffer(gl.ARRAY_BUFFER, spBuf);
      if (n) {
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, spData, 0, n * 8);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
      }
      gl.disable(gl.BLEND);
      gl.bindVertexArray(va);
      const J = S.jets.slice(-11);
      if (S.stir && Math.hypot(S.stir.vx, S.stir.vy) > 0.03)
        J.push({
          x: S.stir.x,
          y: S.stir.y,
          r: 0.16,
          fx: S.stir.vx * 3,
          fy: S.stir.vy * 3,
          spin: 0,
          left: 1,
          life: 1,
          hue: 0,
          op: 0,
          dye: 0,
        });
      J.forEach((j, i) => {
        const g = Math.min(1, (j.left / j.life) * 2);
        uJ.set([j.x, j.y, Math.max(j.r, 0.02), 0, j.fx * g, j.fy * g, j.spin * g, 0], i * 8);
        uH.set([j.hue, j.op, j.dye * g, 0], i * 4);
      });
      const jets = (P) => {
        gl.uniform1i(P.u.uNJ, J.length);
        if (J.length) {
          gl.uniform4fv(P.u.uJ, uJ, 0, J.length * 8);
          if (P.u.uH) gl.uniform4fv(P.u.uH, uH, 0, J.length * 4);
        }
      };
      const V = fl.vel,
        Q = fl.pres,
        D = fl.dye;
      use(F.vel, V[1], { uV: V[0], uG: fl.drive, uNoise: noise });
      gl.uniform1f(F.vel.u.uTm, S.t);
      gl.uniform1f(F.vel.u.uAmp, 0.1 * (sim.theme.swirl || 1));
      jets(F.vel);
      go();
      use(F.div, fl.div, { uV: V[1] });
      go();
      for (let i = 0; i < JACOBI; i++) {
        use(F.pres, Q[1], { uV: Q[0], uG: fl.div });
        go();
        Q.reverse();
      }
      use(F.proj, V[0], { uV: V[1], uG: Q[0] });
      go();
      use(F.dye, D[1], { uV: V[0], uG: fl.drive, uD: D[0] });
      jets(F.dye);
      go();
      D.reverse();
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }

    function body(b, px) {
      const L = b.L.length > sim.MAXL ? b.L.slice(0, sim.MAXL) : b.L,
        idx = new Map(L.map((l, i) => [l, i]));
      let x0 = 9,
        y0 = 9,
        x1 = -9,
        y1 = -9;
      const grow = (x, y, r) => {
        x0 = Math.min(x0, x - r);
        x1 = Math.max(x1, x + r);
        y0 = Math.min(y0, y - r);
        y1 = Math.max(y1, y + r);
      };
      L.forEach((l, i) => {
        const o = i * 16;
        uL[o] = l.x;
        uL[o + 1] = l.y;
        uL[o + 2] = l.r;
        uL[o + 3] = l.s;
        uL[o + 4] = l.mx - l.x;
        uL[o + 5] = l.my - l.y;
        uL[o + 6] = l.op;
        uL[o + 7] = l.core;
        uL[o + 8] = l.ex;
        uL[o + 9] = l.ey;
        uL[o + 10] = -(l.gx || 0);
        uL[o + 11] = -(l.gy || 0);
        uL[o + 12] = l.ax;
        uL[o + 13] = l.ay;
        uL[o + 14] = l.bx;
        uL[o + 15] = l.by;
        const st = 1 - Math.min(0.75, Math.hypot(l.ex, l.ey));
        grow(
          l.x,
          l.y,
          (l.r * (1 + Math.hypot(l.ax, l.ay) + Math.hypot(l.bx, l.by))) / st +
            0.012 +
            (look.mat[4] + look.mat[5] > 0 ? 0.095 : 0),
        );
      });
      let n = 0;
      const put = (ax, ay, bx, by, ra, rb, rm, i, j, half) => {
        if (n >= 14) return;
        const o = n * 8;
        uK[o] = ax;
        uK[o + 1] = ay;
        uK[o + 2] = bx;
        uK[o + 3] = by;
        uK[o + 4] = ra;
        uK[o + 5] = rb;
        uK[o + 6] = rm;
        uK[o + 7] = half ? 1 : 0;
        uKI[n * 2] = i;
        uKI[n * 2 + 1] = j;
        n++;
      };
      for (const k of b.K) {
        const i = idx.get(k.a),
          j = idx.get(k.b);
        if (i == null || j == null) continue;
        const u = Math.min(1, k.w * 1.6);
        put(
          k.a.x,
          k.a.y,
          k.b.x,
          k.b.y,
          Math.min(k.a.r, k.b.r * 1.5) * 0.82 * u,
          Math.min(k.b.r, k.a.r * 1.5) * 0.82 * u,
          k.rm,
          i,
          k.drop ? i : j,
        );
      }
      for (const t of b.T) {
        const i = idx.get(t.l);
        if (i == null) continue;
        /* a broken neck starts as exactly half of the neck it was, then draws back in and rounds off */
        const D = Math.hypot(t.dx, t.dy) || 1e-4,
          r = t.l.r,
          f = t.f * t.f,
          len = Math.min(D, r * 0.5) + Math.max(0, D - r * 0.5) * f,
          g = Math.min(1, t.f / 0.4),
          z = g * g * (3 - 2 * g),
          soft = 1 - f;
        const ra = t.neck + (t.whole ? (r * 0.6 - t.neck) * soft : 0),
          rb = t.whole ? t.tip + (r * 0.2 - t.tip) * soft : ra,
          rm = t.rm + (r * (t.whole ? 0.4 : 0.26) - t.rm) * soft,
          x = t.l.x + (t.dx / D) * len,
          y = t.l.y + (t.dy / D) * len;
        put(t.l.x, t.l.y, x, y, ra * z, rb * z, rm * z, i, i, !t.whole);
        grow(x, y, 0.01 + Math.max(0, rm, t.whole ? rb : 0));
      }
      const nd = Math.min(8, b.dents.length);
      for (let i = 0; i < nd; i++) {
        const d = b.dents[i];
        uD[i * 4] = d.x;
        uD[i * 4 + 1] = d.y;
        uD[i * 4 + 2] = d.r;
        uD[i * 4 + 3] = 0.022;
      }
      const nc = Math.min(2, b.cuts.length);
      for (let i = 0; i < nc; i++) {
        const c = b.cuts[i],
          o = i * 8;
        uC[o] = c.nx;
        uC[o + 1] = c.ny;
        uC[o + 2] = c.l.x + c.nx * c.d;
        uC[o + 3] = c.l.y + c.ny * c.d;
        uC[o + 4] = c.k;
        uC[o + 5] = c.c;
        uC[o + 6] = c.far || 0;
      }
      /* overlapping lobes swell past their own circles, by at most log(count) / k */
      const pad = 0.075 + b.rough * 0.12 + Math.log(1 + L.length + n) / b.k + 0.05 * look.mat[4],
        [hx, hy] = sim.half;
      x0 = Math.max(x0 - pad, -hx);
      y0 = Math.max(y0 - pad, -hy);
      x1 = Math.min(x1 + pad, hx);
      y1 = Math.min(y1 + pad, hy);
      if (x1 <= x0 || y1 <= y0) return;
      const u = Pb.u;
      gl.uniform4f(u.uBox, x0, y0, x1, y1);
      gl.uniform4fv(u.uL, uL, 0, L.length * 16);
      gl.uniform1f(u.uG, b.clean || 0);
      if (n) {
        gl.uniform4fv(u.uK, uK, 0, n * 8);
        gl.uniform2iv(u.uKI, uKI, 0, n * 2);
      }
      if (nd) gl.uniform4fv(u.uD, uD, 0, nd * 4);
      if (nc) gl.uniform4fv(u.uC, uC, 0, nc * 8);
      gl.uniform4i(u.uN, L.length, n, nd, nc);
      gl.uniform4f(u.uB, b.k, b.n0, b.m, b.rough);
      let sq = 0;
      for (const l of L) sq += l.r * l.r;
      const reach = Math.min(0.5, 0.75 * Math.sqrt(sq)); /* how far colour may have travelled */
      const I = b.inner;
      if (I) {
        gl.uniform4f(u.uIn, I.l.x + I.ox, I.l.y + I.oy, I.r, I.s);
        gl.uniform4f(u.uJn, I.op, I.soft, I.wob, reach);
      } else {
        gl.uniform4f(u.uIn, 0, 0, 0, 0);
        gl.uniform4f(u.uJn, 0, 0, 0, reach);
      }
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      void px;
    }
    const wf = new Float32Array(12),
      wg = new Float32Array(6),
      mg = new Float32Array(8),
      NONE = [0, 0, 0, 0, 0, 0],
      DARK = [
        [0, 0, 0],
        [0, 0, 0],
      ];
    /* materials and backdrop colours of the theme, cross-faded like its palette */
    function matter() {
      const A = THEMES[look.a],
        B = THEMES[look.b],
        m = look.m,
        a = A.mat || NONE,
        b = B.mat || NONE,
        p = A.back || B.back || DARK,
        q = B.back || A.back || DARK;
      for (let i = 0; i < 6; i++) look.mat[i] = a[i] + (b[i] - a[i]) * m;
      for (let i = 0; i < 3; i++) {
        look.b0[i] = p[0][i] + (q[0][i] - p[0][i]) * m;
        look.b1[i] = p[1][i] + (q[1][i] - p[1][i]) * m;
      }
    }
    function shared(P, px) {
      gl.useProgram(P.p);
      const u = P.u,
        [hx, hy] = sim.half,
        n = THEMES.length;
      gl.uniform2f(u.uHalf, hx, hy);
      gl.uniform4f(u.uS, px, sim.S.t, (look.a + 0.5) / n, (look.b + 0.5) / n);
      gl.uniform2f(u.uT, look.m, look.glass);
      gl.uniform1f(u.uDay, look.day);
      const w = look.mat;
      gl.uniform4f(u.uW, w[0], w[1], w[2], w[3]);
      gl.uniform2f(u.uX, w[4], w[5]);
      if (u.uH2) gl.uniform2f(u.uH2, hx, hy);
      if (u.uF) {
        const W = sim.S.wv;
        for (let i = 0; i < 3; i++) {
          const o = W[i],
            k = i * 4;
          wf[k + 3] = 0;
          wg[i * 2] = 1;
          if (!o) continue;
          const f = Math.min(1, o.t / 1.6),
            g = Math.min(1, Math.max(0, (o.T - o.t) / 1.6));
          wf[k] = o.x;
          wf[k + 1] = o.y;
          wf[k + 2] = o.r;
          wf[k + 3] = o.a * f * f * (3 - 2 * f) * g * g * (3 - 2 * g);
          wg[i * 2] = o.w;
          wg[i * 2 + 1] = o.k;
        }
        gl.uniform4fv(u.uF, wf);
        gl.uniform2fv(u.uFw, wg);
        for (let i = 0; i < 2; i++) mg.set(sim.S.mg[i], i * 4);
        if (u.uMg) gl.uniform4fv(u.uMg, mg);
      }
      gl.uniform1i(u.uNoise, 0);
      gl.uniform1i(u.uRamp, 1);
      gl.uniform1i(u.uFlow, 2);
      if (u.uPrev) gl.uniform1i(u.uPrev, 3);
      gl.uniform1f(u.uFl, fl ? look.flow : 0);
    }
    function dots(front, px) {
      let n = 0;
      for (const d of sim.S.dots)
        if (d.front === front && d.r > 0.001 && n < MAXDOT) {
          const o = n++ * 8;
          dotData[o] = d.x;
          dotData[o + 1] = d.y;
          dotData[o + 2] = d.r;
          dotData[o + 3] = d.s;
          dotData[o + 4] = d.op;
          dotData[o + 5] = d.sd;
          dotData[o + 6] = 0;
          dotData[o + 7] = d.a;
        }
      if (!n) return;
      shared(Pd, px);
      gl.bindVertexArray(vd);
      gl.bindBuffer(gl.ARRAY_BUFFER, dotBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, dotData, 0, n * 8);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    }
    function draw() {
      size();
      const [hx] = sim.half,
        px = (2 * hx) / canvas.width;
      gl.viewport(0, 0, canvas.width, canvas.height);
      {
        const d = look.day,
          g = look.ground;
        gl.clearColor(g[0] * d, g[1] * d, g[2] * d, 1);
      }
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, gd.tex);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, fl ? fl.dye[0].t : null);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, ramps);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, noise);
      matter();
      if (look.mat[0] + look.mat[2] + look.mat[3] + look.mat[4] + look.mat[5] > 0.002) {
        shared(Pg, px);
        gl.uniform2f(Pg.u.uR, 1 / canvas.width, 1 / canvas.height);
        gl.uniform3fv(Pg.u.uB0, look.b0);
        gl.uniform3fv(Pg.u.uB1, look.b1);
        gl.bindVertexArray(va);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      dots(false, px);
      shared(Pb, px);
      gl.bindVertexArray(va);
      const rank = (b) => (b.z ? 10 : 0) + (b.dying ? -1 : 0) + (b.into ? 1 : 0) + b.hard;
      for (const b of sim.S.bodies.slice().sort((a, c) => rank(a) - rank(c))) body(b, px);
      dots(true, px);
    }

    /* ---- the flash guard, for Reduce flashing: no patch may flash more than three times in a second. A 64 x 36 copy of each frame is
       read back a frame or two late and split into 16 x 9 patches; when one has turned from lighter to darker and back too often,
       the clock is slowed until it has calmed down. It reads as one more moment of slow motion. It watches with the switch off as
       well, so that it knows the last second when the switch is turned on ---- */
    const GW = 64,
      GH = 36,
      GN = 144,
      gd = {
        fb: gl.createFramebuffer(),
        tex: gl.createTexture(),
        pbo: gl.createBuffer(),
        px: new Uint8Array(GW * GH * 4),
        sync: null,
        t: 0,
        at: 0,
        ext: new Float32Array(GN).fill(-1),
        dir: new Int8Array(GN),
        times: Array.from({ length: GN }, () => []),
        worst: 0,
        trips: 0,
        lin: Float32Array.from({ length: 256 }, (_, i) => Math.pow(i / 255, 2.2)),
      };
    gl.bindFramebuffer(gl.FRAMEBUFFER, gd.fb);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, gd.tex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, GW, GH);
    for (const [k, v] of [
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
      [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    ])
      gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, gd.tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, gd.pbo);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, gd.px.length, gl.STREAM_READ);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    function judge(t) {
      const { px, lin, ext, dir, times } = gd;
      gd.worst = 0;
      for (let c = 0; c < GN; c++) {
        const x0 = (c % 16) * 4,
          y0 = ((c / 16) | 0) * 4;
        let s = 0;
        for (let y = 0; y < 4; y++)
          for (let x = 0; x < 4; x++) {
            const o = ((y0 + y) * GW + x0 + x) * 4;
            s += 0.2126 * lin[px[o]] + 0.7152 * lin[px[o + 1]] + 0.0722 * lin[px[o + 2]];
          }
        s /= 16;
        if (ext[c] < 0) {
          ext[c] = s;
          continue;
        }
        const d = s - ext[c],
          l = times[c];
        if (d * dir[c] > 0) ext[c] = s;
        else if (Math.abs(d) >= 0.093) {
          dir[c] = Math.sign(d);
          ext[c] = s;
          l.push(t);
        } else if (!dir[c]) {
          /* waiting for a first real change */
        }
        while (l.length && l[0] <= t - 1) l.shift();
        if (l.length > gd.worst) gd.worst = l.length;
      }
      if (!calmed()) {
        sim.S.brakeTo = 1;
        return;
      }
      /* near the limit nothing new is started; closer still, the clock gives way until it has passed */
      if (gd.worst >= 4) sim.S.wait = 0.8;
      const goal = gd.worst >= 6 ? 0.18 : gd.worst >= 5 ? 0.5 : 1;
      if (goal < 0.4 && sim.S.brake >= 0.4) gd.trips++;
      sim.S.brakeTo = goal;
    }
    function guard(dt, now) {
      gd.t += dt;
      if (gd.sync) {
        const r = gl.getSyncParameter(gd.sync, gl.SYNC_STATUS);
        if (r !== gl.SIGNALED) return;
        gl.deleteSync(gd.sync);
        gd.sync = null;
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, gd.pbo);
        gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, gd.px);
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
        judge(gd.at);
      }
      if (!now && gd.t - gd.at < 0.045) return;
      gd.at = gd.t;
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, gd.fb);
      gl.blitFramebuffer(
        0,
        0,
        canvas.width,
        canvas.height,
        0,
        0,
        GW,
        GH,
        gl.COLOR_BUFFER_BIT,
        gl.LINEAR,
      );
      gl.bindFramebuffer(gl.FRAMEBUFFER, gd.fb);
      if (now) {
        gl.readPixels(0, 0, GW, GH, gl.RGBA, gl.UNSIGNED_BYTE, gd.px);
        judge(gd.t);
      } else {
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, gd.pbo);
        gl.readPixels(0, 0, GW, GH, gl.RGBA, gl.UNSIGNED_BYTE, 0);
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
        gd.sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }

    let raf = 0,
      last = 0,
      dead = false,
      qs = [],
      calm = 0;
    function ease(dt) {
      if (look.m < 1) look.m = Math.min(1, look.m + dt / 2.5);
      const g = THEMES[look.b].glass;
      look.glass += (g - look.glass) * Math.min(1, dt);
      const d = look.dayTo - look.day;
      look.day += Math.sign(d) * Math.min(Math.abs(d), dt / 0.7);
    }
    function frame(now) {
      raf = 0;
      if (dead) return;
      raf = requestAnimationFrame(frame);
      const raw = now - last;
      last = now;
      if (raw <= 0) return;
      const dt = Math.min(raw, 60) / 1000;
      if (raw < 500) {
        hist[hi++ % 120] = raw;
        perf.ms = perf.ms * 0.94 + raw * 0.06;
        perf.frames++;
      }
      const c0 = performance.now();
      sim.step(dt);
      ease(dt);
      if (opts.onFrame) opts.onFrame(dt);
      /* every theme, in random order: with a varying speed the change waits for the next slow stretch */
      if (
        touring &&
        !sim.S.freeze &&
        (tour += dt) > TOUR &&
        (sim.mode !== 'vary' || sim.S.phase === 'hold')
      ) {
        const next = THEMES[turn(look.b)];
        api.theme(next.id);
        if (opts.onTheme) opts.onTheme(next);
      }
      let qa = null;
      if (tq) {
        while (qs.length && gl.getQueryParameter(qs[0], gl.QUERY_RESULT_AVAILABLE)) {
          const x = qs.shift();
          if (!gl.getParameter(tq.GPU_DISJOINT_EXT)) {
            const m = gl.getQueryParameter(x, gl.QUERY_RESULT) / 1e6;
            perf.gpu = perf.gpu == null ? m : perf.gpu * 0.9 + m * 0.1;
          }
          gl.deleteQuery(x);
        }
        if (qs.length < 4) {
          qa = gl.createQuery();
          gl.beginQuery(tq.TIME_ELAPSED_EXT, qa);
        }
      }
      flow();
      draw();
      guard(dt);
      if (qa) {
        gl.endQuery(tq.TIME_ELAPSED_EXT);
        qs.push(qa);
      }
      perf.cpu = perf.cpu * 0.94 + (performance.now() - c0) * 0.06;
      if (q.auto && perf.frames > 90) {
        if (perf.ms > 18.2 || (perf.gpu != null && perf.gpu > 14.5)) {
          calm = 0;
          const on = Math.min(q.tier, q.top);
          if (q.held) perf.slow = 0;
          else if (++perf.slow > 40 && on > 0) {
            if (perf.gpu == null && Math.abs(perf.ms - 33.3) < 1.2) {
              if (q.try == null) q.try = on;
              else if (q.try - on >= 2) {
                q.held = true;
                q.tier = q.try;
                q.try = null;
                perf.slow = 0;
                return;
              }
            } else q.try = null;
            q.tier = on - 1;
            q.wait[on] = q.wait[on] ? Math.min(q.wait[on] * 2, 24000) : 1500;
            perf.slow = 0;
            perf.frames = 30;
          }
        } else {
          perf.slow = Math.max(0, perf.slow - 1);
          if (perf.ms < 25) q.held = false;
          if (
            (perf.gpu != null ? perf.gpu < 9 : perf.ms < 17.2) &&
            ++calm > (q.wait[q.tier + 1] || 240) &&
            q.tier < q.top
          ) {
            q.tier++;
            calm = 0;
            perf.frames = 30;
          }
        }
      }
    }
    const shown = () => {
        last = performance.now();
      },
      lost = (e) => {
        e.preventDefault();
        dead = true;
        cancelAnimationFrame(raf);
        if (opts.onLost) opts.onLost();
      };
    document.addEventListener('visibilitychange', shown);
    canvas.addEventListener('webglcontextlost', lost);
    const TOUR = 60;
    const turn = BrewSim.shuffled(THEMES.length);
    let touring = false,
      tour = 0;
    const api = {
      gl,
      sim,
      cfg,
      calmed,
      perf,
      q,
      gpu,
      soft,
      draw,
      look,
      still,
      guard,
      gd,
      start() {
        last = performance.now();
        if (!raf && !dead) raf = requestAnimationFrame(frame);
      },
      stop() {
        cancelAnimationFrame(raf);
        raf = 0;
      },
      /* seconds at a theme before the tour moves on: TOUR. Off, the theme stays */
      tour(on) {
        touring = on;
        tour = 0;
      },
      theme(id, now) {
        tour = 0;
        const i = Math.max(
          0,
          THEMES.findIndex((t) => t.id === id),
        );
        if (now) {
          look.a = look.b = i;
          look.m = 1;
          look.glass = THEMES[i].glass;
        } else if (i !== look.b) {
          look.a = look.b;
          look.b = i;
          look.m = 0;
        }
        sim.theme_(THEMES[i]);
      },
      /* light or dark ground */
      light(v, now) {
        look.dayTo = v ? 1 : 0;
        if (now) look.day = look.dayTo;
      },
      reset(id, seed) {
        size();
        api.theme(id, true);
        sim.reset(THEMES[look.b], seed);
        still();
      },
      adv(s) {
        for (let i = 0; i < Math.round(s * 60); i++) {
          sim.step(1 / 60);
          ease(1 / 60);
          flow();
        }
      },
      world(cx, cy) {
        const r = canvas.getBoundingClientRect(),
          [hx, hy] = sim.half;
        return [(((cx - r.left) / r.width) * 2 - 1) * hx, (1 - ((cy - r.top) / r.height) * 2) * hy];
      },
      res: () => [canvas.width, canvas.height],
      p95() {
        const n = Math.min(hi, 120);
        return n ? Array.from(hist.subarray(0, n)).sort((a, b) => a - b)[Math.floor(n * 0.95)] : 0;
      },
      setQuality(k) {
        q.auto = k === 'auto';
        q.maxPx = k === 'ultra' ? SHARP : BASE;
        q.low = k === 'low' ? 0.6 : 1;
        q.tier = 5;
        q.wait = [];
        q.held = false;
        q.try = null;
      },
      destroy() {
        dead = true;
        cancelAnimationFrame(raf);
        document.removeEventListener('visibilitychange', shown);
        canvas.removeEventListener('webglcontextlost', lost);
        const l = gl.getExtension('WEBGL_lose_context');
        if (l) l.loseContext();
      },
    };
    return api;
  }
  window.BrewEngine = { create };
})();
