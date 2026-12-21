/* Card Studio — moteur parallaxe 3D WebGL2.
   Le moteur est volontairement autonome : aucune dépendance et le moteur CSS
   reste disponible tant que WebGL2 n'a pas fini de charger les plans. */
(function () {
  "use strict";

  const CARD_ASPECT = 1038 / 747;
  const DEPTH_SCALE = 0.34;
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
      uniform vec4 uRect;
      uniform float uBleedX, uBleedY, uIsBleed;
      out vec2 vUv;
      out vec2 vCard;
      out float vZ;
      void main() {
        float row = smoothstep(0.0, 1.0, aPos.y);
        float z = mix(uDepth, uDepth2, row);
        float scale = (uDistance - z) / uDistance;
        vec2 card = uRect.xy + aPos * uRect.zw;
        vec2 uv = aPos;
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
      uniform float uOpacity, uBias, uMask, uOutsideOnly, uAdditive;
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
        vec4 c = texture(uTex, vUv, uBias);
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
    if (window.createImageBitmap) return createImageBitmap(blob);
    return new Promise((resolve, reject) => { const im = new Image(); im.onload = () => resolve(im); im.onerror = reject; im.src = URL.createObjectURL(blob); });
  }

  function makeParticles(count) {
    const a = new Float32Array(Math.max(80, count || 700) * 3);
    for (let i = 0; i < a.length; i += 3) { a[i] = Math.random() - 0.5; a[i + 1] = Math.random() - 0.5; a[i + 2] = ((Math.random() * 2) - 1) * DEPTH_SCALE; }
    return a;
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
      const particles = layers.filter((l) => l.particles || l.type === "particles").map((l) => ({ l, data: makeParticles(l.count || l.particleCount) }));
      const pb = gl.createBuffer();
      const prepared = [];
      for (const L of layers) {
        if (L.particles || L.type === "particles") continue;
        if (!L.blob && !L.video) continue;
        const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        let source = null, video = null;
        if (L.video) {
          video = document.createElement("video"); video.muted = true; video.loop = L.loop !== false; video.playsInline = true; video.autoplay = true;
          video.src = URL.createObjectURL(L.video); await new Promise((resolve) => { video.addEventListener("loadeddata", resolve, { once: true }); video.addEventListener("error", resolve, { once: true }); video.load(); });
          video.playbackRate = L.speed || 1; video.play().catch(() => {}); source = video;
        } else source = await imageSource(L.blob);
        if (!source) continue;
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source); gl.generateMipmap(gl.TEXTURE_2D);
        prepared.push({ L, tex, source, video });
      }
      if (!prepared.length && !particles.length) { canvas.remove(); return false; }
      const state = { canvas, gl, lp, pp, lu, pu, mesh, prepared, particles, pb, front, card, amount: amount ?? 1, maxBleedX, maxBleedY, targetX: 0, targetY: 0, x: 0, y: 0, last: performance.now(), lastFps: performance.now(), frames: 0, scale: 1, raf: 0, dead: false };
      mounted = state;
      /* .card__front est volontairement pointer-events:none dans le moteur
         holo. Écouter le rotator est indispensable pour que la caméra WebGL
         suive réellement la souris/tactile. */
      const inputTarget = document.getElementById("rotator") || front;
      const move = (e) => { const r = inputTarget.getBoundingClientRect(); state.targetX = ((e.clientX - r.left) / r.width - 0.5) * 0.16; state.targetY = ((e.clientY - r.top) / r.height - 0.5) * 0.16; };
      const leave = () => { state.targetX = 0; state.targetY = 0; };
      const orient = (e) => { if (typeof e.gamma === "number") { state.targetX = Math.max(-0.16, Math.min(0.16, e.gamma / 45)); state.targetY = Math.max(-0.16, Math.min(0.16, (e.beta || 0) / 55)); } };
      const enableGyro = async () => {
        try {
          if (typeof DeviceOrientationEvent !== "undefined" && typeof DeviceOrientationEvent.requestPermission === "function") await DeviceOrientationEvent.requestPermission();
          window.addEventListener("deviceorientation", orient, { passive: true });
          state.gyro = true;
        } catch (e) { /* permission refusée : la souris reste active */ }
      };
      inputTarget.addEventListener("pointermove", move); inputTarget.addEventListener("pointerleave", leave);
      inputTarget.addEventListener("pointerdown", enableGyro, { once: true });
      state.cleanup = () => { inputTarget.removeEventListener("pointermove", move); inputTarget.removeEventListener("pointerleave", leave); inputTarget.removeEventListener("pointerdown", enableGyro); if (state.gyro) window.removeEventListener("deviceorientation", orient); prepared.forEach((p) => { if (p.video) { p.video.pause(); URL.revokeObjectURL(p.video.src); } gl.deleteTexture(p.tex); }); canvas.remove(); };
      const render = (now) => {
        if (state.dead) return;
        const dt = Math.min(0.05, Math.max(0.001, (now - state.last) / 1000)); state.last = now;
        const idle = Math.abs(state.targetX) + Math.abs(state.targetY) < 0.002;
        const orbit = idle ? Math.sin(now * 0.00022) * 0.008 : 0;
        const tx = state.targetX + orbit, ty = state.targetY + Math.cos(now * 0.00019) * (idle ? 0.004 : 0);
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
          const r = L.rect || { x: 0, y: 0, w: 1, h: 1 }, b = L.bleed || { x: 0, y: 0 };
          gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, P.tex);
          if (P.video && P.video.readyState >= 2) { gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, P.video); }
          gl.uniform4f(lu.uRect, r.x, r.y, r.w, r.h); gl.uniform1f(lu.uDepth, d); gl.uniform1f(lu.uDepth2, d2); gl.uniform1f(lu.uBleedX, b.x || 0); gl.uniform1f(lu.uBleedY, b.y || 0); gl.uniform1f(lu.uIsBleed, L.bleed ? 1 : 0);
          gl.uniform1f(lu.uOpacity, depthOnly ? 1 : (L.opacity ?? 1)); gl.uniform1f(lu.uBias, Math.min(4, Math.abs(d) * 5)); gl.uniform1f(lu.uMask, L.bleed ? 0 : 1); gl.uniform1f(lu.uOutsideOnly, L.outsideOnly ? 1 : 0); gl.uniform1f(lu.uRadiusX, 0.066); gl.uniform1f(lu.uRadiusY, 0.055);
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
  window.CardParallaxGL = { mount, unmount };
})();
