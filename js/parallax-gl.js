/* Card Studio — moteur parallaxe 3D WebGL2.
   Le moteur est volontairement autonome : aucune dépendance et le moteur CSS
   reste disponible tant que WebGL2 n'a pas fini de charger les plans. */
(function () {
  "use strict";

  const CARD_ASPECT = 1038 / 747;
  /* Échelle du moteur de référence : 0 = plan du cadre, ±0.9 = profondeur
     maximale. Cette amplitude rend le décalage visible sans sortir de la
     marge de 7 % autour de la carte. */
  const DEPTH_SCALE = 0.9;
  const MARGIN = 0.07;
  const MAX_DPR = 2;
  const reduced = () => !!window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const m4 = {
    identity() { return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; },
    mul(a, b) {
      const o = new Array(16);
      for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
        o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
      }
      return o;
    },
    translate(x, y, z) { const o = m4.identity(); o[12] = x; o[13] = y; o[14] = z; return o; },
    rotateX(a) { const c = Math.cos(a), s = Math.sin(a), o = m4.identity(); o[5] = c; o[6] = s; o[9] = -s; o[10] = c; return o; },
    rotateY(a) { const c = Math.cos(a), s = Math.sin(a), o = m4.identity(); o[0] = c; o[2] = -s; o[8] = s; o[10] = c; return o; },
    rotateZ(a) { const c = Math.cos(a), s = Math.sin(a), o = m4.identity(); o[0] = c; o[1] = s; o[4] = -s; o[5] = c; return o; },
    frustum(l, r, b, t, n, f) {
      const o = new Array(16).fill(0);
      o[0] = 2 * n / (r - l); o[5] = 2 * n / (t - b);
      o[8] = (r + l) / (r - l); o[9] = (t + b) / (t - b);
      o[10] = -(f + n) / (f - n); o[11] = -1; o[14] = -(2 * f * n) / (f - n);
      return o;
    },
  };

  const shaders = {
    vertex: `#version 300 es
      in vec2 aPos;
      uniform mat4 uMvp;
      uniform float uDepth, uDepth2, uCardAspect, uDistance;
      uniform vec4 uMesh;
      uniform vec2 uGrad;
      uniform float uBleedX, uBleedY, uIsBleed;
      out vec2 vUv;
      out vec2 vCard;
      out float vZ;
      void main() {
        vec2 meshCard = mix(uMesh.xy, uMesh.zw, aPos);
        float row = smoothstep(uGrad.x, max(uGrad.y, uGrad.x + 0.001), meshCard.y);
        float z = mix(uDepth, uDepth2, row);
        float scale = (uDistance - z) / uDistance;
        vec2 card = meshCard;
        vec2 uv = uIsBleed > 0.5 ? aPos : meshCard;
        if (uIsBleed > 0.5) {
          card = vec2(uv.x * (1.0 + 2.0 * uBleedX) - uBleedX,
                      uv.y * (1.0 + 2.0 * uBleedY) - uBleedY);
        }
        vec3 p = vec3((card.x - 0.5) * scale,
                      (0.5 - card.y) * uCardAspect * scale, z);
        vUv = uv;
        vCard = card;
        vZ = z;
        gl_Position = uMvp * vec4(p, 1.0);
      }`,
    fragment: `#version 300 es
      precision highp float;
      uniform sampler2D uTex;
      uniform vec4 uRect;
      uniform float uOpacity, uBias, uMask, uOutsideOnly, uAdditive;
      uniform float uTime, uWarp, uTw, uPulse;
      uniform float uRadiusX, uRadiusY;
      in vec2 vUv;
      in vec2 vCard;
      out vec4 outColor;
      float roundedBox(vec2 p, vec2 b, vec2 r) {
        vec2 q = abs(p - 0.5) - (b * 0.5 - r);
        return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - min(r.x, r.y);
      }
      void main() {
        if (uMask > 0.5) {
          if (roundedBox(vCard, vec2(1.0), vec2(uRadiusX, uRadiusY)) > 0.0) discard;
        }
        if (uOutsideOnly > 0.5 && vCard.x >= 0.0 && vCard.x <= 1.0 && vCard.y >= 0.0 && vCard.y <= 1.0) discard;
        vec2 uv = vUv;
        if (uWarp > 0.0) {
          uv.x += uWarp * sin(uv.y * 13.0 + uTime * 0.45 + sin(uv.x * 7.0 - uTime * 0.31) * 1.6);
          uv.y += uWarp * 0.6 * sin(uv.x * 11.0 - uTime * 0.38 + cos(uv.y * 6.0 + uTime * 0.23) * 1.4);
        }
        vec2 texUv = (uv - uRect.xy) / max(uRect.zw - uRect.xy, vec2(0.0001));
        vec4 c = texture(uTex, clamp(texUv, 0.0, 1.0), uBias);
        if (uTw > 0.0) {
          float h = fract(sin(dot(floor(vUv * vec2(150.0, 209.0)), vec2(127.1, 311.7))) * 43758.5453);
          float f = 0.3 + 0.7 * (0.5 + 0.5 * sin(uTime * (1.1 + h * 3.6) + h * 60.0));
          c *= mix(1.0, f, uTw * step(0.3, h));
        }
        c *= 1.0 + uPulse * (0.5 + 0.5 * sin(uTime * 1.6));
        if (c.a < 0.5) discard;
        c.a *= uOpacity;
        outColor = c;
      }`,
    particleVertex: `#version 300 es
      precision highp float;
      in vec3 aParticle;
      uniform mat4 uMvp;
      uniform float uTime, uCardAspect;
      out float vAlpha;
      void main() {
        vec3 p = aParticle;
        p.xy += vec2(sin(uTime * 0.00055 + p.z * 9.0), cos(uTime * 0.00042 + p.x * 11.0)) * 0.004;
        p.y *= uCardAspect;
        gl_Position = uMvp * vec4(p, 1.0);
        gl_PointSize = 1.5 + 2.4 * fract(p.z * 17.0);
        vAlpha = 0.25 + 0.45 * fract(p.x * 31.0 + p.y * 17.0);
      }`,
    particleFragment: `#version 300 es
      precision mediump float;
      in float vAlpha;
      out vec4 outColor;
      void main() {
        vec2 p = gl_PointCoord - 0.5;
        float a = smoothstep(0.5, 0.05, length(p)) * vAlpha;
        outColor = vec4(0.25, 1.0, 0.86, a);
      }`,
  };

  function program(gl, vs, fs) {
    const compile = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s) || "Shader invalide");
      return s;
    };
    const p = gl.createProgram();
    gl.attachShader(p, compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p) || "Programme WebGL invalide");
    return p;
  }

  function uniformMap(gl, p) {
    const out = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(p, i); out[info.name.replace(/\[0\]$/, "")] = gl.getUniformLocation(p, info.name); }
    return out;
  }

  function makeMesh(gl) {
    const rows = 64, verts = [];
    for (let y = 0; y <= rows; y++) { const v = y / rows; verts.push(0, v, 1, v); }
    const idx = [];
    for (let y = 0; y < rows; y++) { const a = y * 4, b = a + 4; idx.push(a, b, a + 1, a + 1, b, b + 1); }
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
    const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(idx), gl.STATIC_DRAW);
    return { vao, vb, ib, count: idx.length };
  }

  async function imageSource(blob) {
    if (typeof ImageBitmap !== "undefined" && blob instanceof ImageBitmap) return blob;
    if (typeof blob === "string") blob = await fetch(new URL(blob, location.href)).then((r) => { if (!r.ok) throw Error(`Asset ${r.status}`); return r.blob(); });
    if (window.createImageBitmap) return createImageBitmap(blob);
    return new Promise((resolve, reject) => { const im = new Image(); im.onload = () => resolve(im); im.onerror = reject; im.src = URL.createObjectURL(blob); });
  }

  function makeParticles(count, atlasData) {
    const source = Array.isArray(atlasData) && atlasData.length ? atlasData : null;
    const n = source ? Math.min(source.length, count || source.length) : Math.max(80, count || 700);
    const a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      if (source) {
        const p = source[i];
        /* particules.json est en coordonnées carte (origine haut-gauche).
           On conserve leurs positions et leurs profondeurs au lieu de
           recréer une poussière aléatoire qui ne correspond pas à l'illustration. */
        a[i * 3] = p[0] - 0.5;
        a[i * 3 + 1] = 0.5 - p[1];
        a[i * 3 + 2] = Math.max(-DEPTH_SCALE, Math.min(DEPTH_SCALE, (p[8] - 0.5) * DEPTH_SCALE));
      } else {
        a[i * 3] = Math.random() - 0.5;
        a[i * 3 + 1] = Math.random() - 0.5;
        a[i * 3 + 2] = ((Math.random() * 2) - 1) * DEPTH_SCALE;
      }
    }
    return a;
  }

  const MONOLITHE_PLANES = [
    ["01_fond.webp", [0, 0, 1, 1], -50, -40, 0, 1, 1],
    ["02_nebuleuse.webp", [0, 0, 1, 0.58383], -42, -42, 0, 1, 1],
    ["03_etoiles_loin.webp", [0, 0, 1, 0.48057], -36, -36, 0, 1, 0.8],
    ["04_etoiles_proches.webp", [0.01061, 0, 1, 0.48079], -25, -25, 0, 1, 0.9],
    ["05_halo.webp", [0.20047, 0.09037, 0.81958, 0.72255], -3, -3, 0, 1, 0.85],
    ["06_monolithe.webp", [0.39564, 0.21875, 0.62412, 0.75465], 0, 0, 0, 1, 1],
    ["07_lueur_symbole.webp", [0.37117, 0.34333, 0.65419, 0.52238], 0, 0, 0, 1, 1, "screen"],
    ["08_brume.webp", [0.21226, 0.5209, 0.8066, 0.91892], 6, 16, 0.549, 0.7812, 0.92],
    ["09_nuages.webp", [0, 0.51605, 1, 1], 16, 55, 0.5173, 1, 0.94],
    ["particules_atlas.webp", [0, 0.39548, 1, 1], 8, 60, 0.4012, 1, 0.55],
  ];
  function makePresetLayers(name, sourceLayers) {
    if (name !== "monolithe") return sourceLayers.map((L) => ({ ...L }));
    const frame = sourceLayers.find((L) => L.roles?.includes("frame"));
    const pop = sourceLayers.find((L) => L.outsideOnly || (L.bleed && L.names?.some((n) => /m[eè]che|pop.?out/i.test(n))));
    const planes = MONOLITHE_PLANES.map(([file, rect, depth, depth2, grad0, grad1, opacity, blend]) => file === "particules_atlas.webp"
      ? { particles: true, depth, depth2, opacity, count: 2075, particleDataUrl: "img/monolithe/particules.json", preset: "monolithe-particles" }
      : (() => {
        const r = { x: rect[0], y: rect[1], w: rect[2] - rect[0], h: rect[3] - rect[1] };
        const warp = file === "09_nuages.webp" ? 0.012 : file === "08_brume.webp" ? 0.009 : file === "05_halo.webp" ? 0.004 : 0;
        const tw = file === "03_etoiles_loin.webp" ? 0.55 : file === "04_etoiles_proches.webp" ? 0.42 : 0;
        const pulse = file === "07_lueur_symbole.webp" ? 0.18 : 0;
        return { url: `img/monolithe/${file}`, rect: r, mesh: r, texRect: r, depth, depth2, opacity, blend: blend || "normal", preset: "monolithe", grad: [grad0, grad1], warp, tw, pulse };
      })());
    const out = [...planes];
    if (frame) out.push({ ...frame, depth: 0, depth2: 0, bleed: null, preset: "monolithe-frame" });
    if (pop) out.push({ ...pop, depth: 0, depth2: 0, preset: "monolithe-pop" });
    return out;
  }

  let mounted = null;
  async function mount(layers, amount) {
    unmount();
    if (reduced() || !layers || !layers.length) return false;
    const front = document.getElementById("front");
    if (!front) return false;
    const canvas = document.createElement("canvas");
    canvas.className = "card__gl-stack";
    canvas.setAttribute("aria-hidden", "true");
    const gl = canvas.getContext("webgl2", { alpha: true, antialias: true, premultipliedAlpha: true });
    if (!gl) return false;
    const card = document.querySelector(".card");
    const maxBleedX = Math.max(MARGIN, ...layers.map((l) => l.bleed?.x || 0));
    const maxBleedY = Math.max(MARGIN, ...layers.map((l) => l.bleed?.y || 0));
    canvas.style.left = `${-maxBleedX * 100}%`;
    canvas.style.top = `${-maxBleedY * 100}%`;
    canvas.style.width = `${(1 + 2 * maxBleedX) * 100}%`;
    canvas.style.height = `${(1 + 2 * maxBleedY) * 100}%`;
    front.appendChild(canvas);
    try {
      const lp = program(gl, shaders.vertex, shaders.fragment);
      const pp = program(gl, shaders.particleVertex, shaders.particleFragment);
      const lu = uniformMap(gl, lp), pu = uniformMap(gl, pp), mesh = makeMesh(gl);
      const loc = gl.getAttribLocation(lp, "aPos");
      gl.bindVertexArray(mesh.vao); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      const ploc = gl.getAttribLocation(pp, "aParticle");
      const particleLayers = layers.filter((l) => l.particles || l.type === "particles");
      const particleData = new Map();
      await Promise.all(particleLayers.map(async (L) => {
        if (!L.particleDataUrl) return;
        try {
          const response = await fetch(new URL(L.particleDataUrl, location.href));
          if (response.ok) particleData.set(L, await response.json());
        } catch (e) { /* les particules générées restent un repli sûr */ }
      }));
      const particles = particleLayers.map((l) => ({ l, data: makeParticles(l.count || l.particleCount, particleData.get(l)) }));
      const pb = gl.createBuffer();
      const prepared = [];
      for (const L of layers) {
        if (L.particles || L.type === "particles") continue;
        if (!L.blob && !L.video && !L.url) continue;
        const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        let source = null, video = null;
        if (L.video) {
          video = document.createElement("video"); video.muted = true; video.loop = L.loop !== false; video.playsInline = true; video.autoplay = true;
          video.src = URL.createObjectURL(L.video); await new Promise((resolve) => { video.addEventListener("loadeddata", resolve, { once: true }); video.addEventListener("error", resolve, { once: true }); video.load(); });
          video.playbackRate = L.speed || 1; video.play().catch(() => {}); source = video;
        } else source = await imageSource(L.blob || L.url);
        if (!source) continue;
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source); gl.generateMipmap(gl.TEXTURE_2D);
        prepared.push({ L, tex, source, video });
      }
      if (!prepared.length && !particles.length) { canvas.remove(); return false; }
      const state = { canvas, gl, lp, pp, lu, pu, mesh, prepared, particles, pb, front, card, amount: amount ?? 1, maxBleedX, maxBleedY, targetX: 0, targetY: 0, x: 0, y: 0, last: performance.now(), lastFps: performance.now(), frames: 0, scale: 1, raf: 0, dead: false };
      mounted = state;
      if (layers.some((L) => L.preset === "monolithe" || L.preset === "monolithe-frame")) {
        const shock = () => {
          if (state.dead) return;
          front.classList.remove("plx-shock");
          void front.offsetWidth;
          front.classList.add("plx-shock");
          setTimeout(() => front.classList.remove("plx-shock"), 1200);
        };
        state.shockTimer = setInterval(shock, 7000);
        setTimeout(shock, 1400);
      }
      /* .card__front est volontairement pointer-events:none dans le moteur
         holo. Écouter le rotator est indispensable pour que la caméra WebGL
         suive réellement la souris/tactile. */
      const inputTarget = document.getElementById("rotator") || front;
      const move = (e) => { const r = inputTarget.getBoundingClientRect(); state.targetX = ((e.clientX - r.left) / r.width - 0.5) * 0.22; state.targetY = ((e.clientY - r.top) / r.height - 0.5) * 0.22; };
      const leave = () => { state.targetX = 0; state.targetY = 0; };
      const orient = (e) => { if (typeof e.gamma === "number") { state.targetX = Math.max(-0.22, Math.min(0.22, e.gamma / 36)); state.targetY = Math.max(-0.22, Math.min(0.22, (e.beta || 0) / 45)); } };
      const enableGyro = async () => {
        try {
          if (typeof DeviceOrientationEvent !== "undefined" && typeof DeviceOrientationEvent.requestPermission === "function") await DeviceOrientationEvent.requestPermission();
          window.addEventListener("deviceorientation", orient, { passive: true });
          state.gyro = true;
        } catch (e) { /* permission refusée : la souris reste active */ }
      };
      inputTarget.addEventListener("pointermove", move); inputTarget.addEventListener("pointerleave", leave);
      inputTarget.addEventListener("pointerdown", enableGyro, { once: true });
      state.cleanup = () => { inputTarget.removeEventListener("pointermove", move); inputTarget.removeEventListener("pointerleave", leave); inputTarget.removeEventListener("pointerdown", enableGyro); if (state.gyro) window.removeEventListener("deviceorientation", orient); if (state.shockTimer) clearInterval(state.shockTimer); front.classList.remove("plx-shock"); prepared.forEach((p) => { if (p.video) { p.video.pause(); URL.revokeObjectURL(p.video.src); } gl.deleteTexture(p.tex); }); canvas.remove(); };
      const render = (now) => {
        if (state.dead) return;
        const dt = Math.min(0.05, Math.max(0.001, (now - state.last) / 1000)); state.last = now;
        const idle = Math.abs(state.targetX) + Math.abs(state.targetY) < 0.002;
        const orbit = idle ? Math.sin(now * 0.00022) * 0.035 : 0;
        const tx = state.targetX + orbit, ty = state.targetY + Math.cos(now * 0.00019) * (idle ? 0.022 : 0);
        const k = 38, damp = 9.5;
        state.x += (tx - state.x) * Math.min(1, dt * k / damp); state.y += (ty - state.y) * Math.min(1, dt * k / damp);
        const dpr = Math.min(MAX_DPR, devicePixelRatio || 1) * state.scale;
        const w = Math.max(1, Math.round(front.clientWidth * (1 + 2 * maxBleedX) * dpr)), h = Math.max(1, Math.round(front.clientHeight * (1 + 2 * maxBleedY) * dpr));
        if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; gl.viewport(0, 0, w, h); }
        const D = 2.6, hw = 0.5 * (1 + 2 * maxBleedX), hh = CARD_ASPECT * 0.5 * (1 + 2 * maxBleedY), n = 0.1;
        const proj = m4.frustum((-hw - state.x) * n / D, (hw - state.x) * n / D, (-hh - state.y) * n / D, (hh - state.y) * n / D, n, 30);
        const view = m4.translate(-state.x, -state.y, -D);
        const rot = m4.mul(m4.rotateY(state.x * 0.45), m4.rotateX(-state.y * 0.45));
        const mvp = m4.mul(proj, m4.mul(view, rot));
        gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.depthMask(true);
        gl.useProgram(lp); gl.bindVertexArray(mesh.vao); gl.uniformMatrix4fv(lu.uMvp, false, mvp); gl.uniform1f(lu.uCardAspect, CARD_ASPECT); gl.uniform1f(lu.uDistance, D); gl.uniform1i(lu.uTex, 0);
        const draw = (P, depthOnly) => {
          const L = P.L, d = ((L.depth || 0) * state.amount / 100) * DEPTH_SCALE, d2 = ((L.depth2 ?? L.depth ?? 0) * state.amount / 100) * DEPTH_SCALE;
          const full = { x: 0, y: 0, w: 1, h: 1 };
          const meshRect = L.mesh || L.rect || full;
          const texRect = L.texRect || (L.mesh ? L.rect : full);
          const b = L.bleed || { x: 0, y: 0 };
          gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, P.tex);
          if (P.video && P.video.readyState >= 2) { gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, P.video); }
          gl.uniform4f(lu.uMesh, meshRect.x, meshRect.y, meshRect.x + meshRect.w, meshRect.y + meshRect.h); gl.uniform2f(lu.uGrad, L.grad?.[0] ?? 0, L.grad?.[1] ?? 1);
          gl.uniform4f(lu.uRect, texRect.x, texRect.y, texRect.w, texRect.h); gl.uniform1f(lu.uDepth, d); gl.uniform1f(lu.uDepth2, d2); gl.uniform1f(lu.uBleedX, b.x || 0); gl.uniform1f(lu.uBleedY, b.y || 0); gl.uniform1f(lu.uIsBleed, L.bleed ? 1 : 0);
          gl.uniform1f(lu.uOpacity, depthOnly ? 1 : (L.opacity ?? 1)); gl.uniform1f(lu.uBias, Math.min(4, Math.abs(d) * 5)); gl.uniform1f(lu.uMask, L.bleed ? 0 : 1); gl.uniform1f(lu.uOutsideOnly, L.outsideOnly ? 1 : 0); gl.uniform1f(lu.uRadiusX, 0.066); gl.uniform1f(lu.uRadiusY, 0.055); gl.uniform1f(lu.uTime, now / 1000); gl.uniform1f(lu.uWarp, reduced() ? 0 : (L.warp || 0)); gl.uniform1f(lu.uTw, reduced() ? 0 : (L.tw || 0)); gl.uniform1f(lu.uPulse, reduced() ? 0 : (L.pulse || 0));
          gl.uniform1f(lu.uAdditive, L.blend === "screen" || L.blend === "plus-lighter" ? 1 : 0);
          gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_INT, 0);
        };
        gl.colorMask(false, false, false, false); prepared.filter((p) => !p.L.bleed).forEach((p) => draw(p, true)); gl.colorMask(true, true, true, true); gl.depthMask(false); prepared.filter((p) => !p.L.bleed).forEach((p) => { if (p.L.blend === "screen") gl.blendFunc(gl.ONE, gl.ONE); else gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); draw(p, false); });
        gl.disable(gl.DEPTH_TEST); gl.depthMask(false); prepared.filter((p) => p.L.bleed).forEach((p) => { if (p.L.blend === "screen") gl.blendFunc(gl.ONE, gl.ONE); else gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); draw(p, false); });
        if (particles.length) {
          gl.useProgram(pp); gl.bindBuffer(gl.ARRAY_BUFFER, pb); gl.enableVertexAttribArray(ploc); gl.vertexAttribPointer(ploc, 3, gl.FLOAT, false, 0, 0); gl.uniformMatrix4fv(pu.uMvp, false, mvp); gl.uniform1f(pu.uTime, now); gl.uniform1f(pu.uCardAspect, CARD_ASPECT); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.depthMask(false); gl.blendFunc(gl.SRC_ALPHA, gl.ONE); for (const P of particles) { gl.bufferData(gl.ARRAY_BUFFER, P.data, gl.STREAM_DRAW); gl.drawArrays(gl.POINTS, 0, P.data.length / 3); } gl.disable(gl.DEPTH_TEST); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        }
        state.frames++; if (now - state.lastFps > 1000) { if (state.frames < 40 && state.scale > 0.55) state.scale *= 0.8; state.frames = 0; state.lastFps = now; }
        state.raf = requestAnimationFrame(render);
      };
      state.raf = requestAnimationFrame(render);
      return true;
    } catch (e) { console.warn("Parallaxe WebGL2 indisponible", e); canvas.remove(); return false; }
  }

  function unmount() { if (!mounted) return; mounted.dead = true; cancelAnimationFrame(mounted.raf); try { mounted.cleanup?.(); } catch (e) {} mounted = null; }
  window.CardParallaxGL = { mount, unmount, makePresetLayers };
})();
