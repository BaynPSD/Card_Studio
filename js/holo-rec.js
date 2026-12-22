/* ==========================================================================================
   🎥 Enregistrement vidéo de la Carte holo — rendu DIRECT de la scène (pas de capture d'écran)
   La carte (plans parallaxe, vidéos, pop-out) est recomposée image par image, inclinée en 3D
   (WebGL, perspective identique à la page), avec reflets holo + brillance, posée dans la galerie
   avec son reflet au sol, puis encodée en MP4 (H.264) / WebM. Aucun curseur, aucune fenêtre.
   Utilise les variables globales de app.js : card, holoPlx, settings.
   ========================================================================================== */
(function holoRecorder() {
  const btn = document.getElementById("recBtn");
  if (!btn) return;
  const msg = document.getElementById("recMsg");
  const $v = (id) => document.getElementById(id);
  const pickMime = () => ["video/mp4;codecs=avc1.640034", "video/mp4;codecs=avc1.4d0034", "video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm"].find((m) => window.MediaRecorder && MediaRecorder.isTypeSupported(m)) || "";
  const loadImg = (src) => new Promise((res, rej) => { const i = new Image(); i.crossOrigin = "anonymous"; i.onload = () => res(i); i.onerror = rej; i.src = src; });
  const even = (n) => Math.max(2, Math.round(n / 2) * 2);

  /* mêmes proportions que la scène CSS (.stage.scene) */
  const SCENE = { ratio: 1842 / 2016, cardW: 0.5, top: 0.155, gap: 0.07, tilt: 50 };

  function shapePath(c, x, y, w, h, cm) {
    const t = cm ? [0.0736 * w, 0.0559 * h] : [0.045 * w, 0.033 * h];
    const b = cm ? [0.0643 * w, 0.0443 * h] : t;
    c.beginPath();
    c.moveTo(x + t[0], y);
    c.lineTo(x + w - t[0], y);
    c.ellipse(x + w - t[0], y + t[1], t[0], t[1], 0, -Math.PI / 2, 0);
    c.lineTo(x + w, y + h - b[1]);
    c.ellipse(x + w - b[0], y + h - b[1], b[0], b[1], 0, 0, Math.PI / 2);
    c.lineTo(x + b[0], y + h);
    c.ellipse(x + b[0], y + h - b[1], b[0], b[1], 0, Math.PI / 2, Math.PI);
    c.lineTo(x, y + t[1]);
    c.ellipse(x + t[0], y + t[1], t[0], t[1], 0, Math.PI, Math.PI * 1.5);
    c.closePath();
  }

  /* ---------- WebGL : carte inclinée + reflets holo ---------- */
  const VS = `attribute vec4 aPos; attribute vec2 aUv; varying vec2 vUv; void main(){ vUv=aUv; gl_Position=aPos; }`;
  const FS = `precision highp float; varying vec2 vUv;
    uniform sampler2D uTex; uniform vec2 uPtr; uniform vec4 uBox; uniform float uFoil, uGlare;
    void main(){
      vec4 c = texture2D(uTex, vUv);
      if (c.a < 0.003) { gl_FragColor = vec4(0.0); return; }
      vec3 col = c.rgb;
      vec2 l = (vUv - uBox.xy) / (uBox.zw - uBox.xy);
      float inside = step(0.0, l.x) * step(l.x, 1.0) * step(0.0, l.y) * step(l.y, 1.0);
      float lum = dot(col, vec3(0.299, 0.587, 0.114));
      float hue = l.x * 1.15 + l.y * 0.75 + (uPtr.x + uPtr.y) * 0.9;
      vec3 rainbow = 0.5 + 0.5 * cos(6.28318 * (hue + vec3(0.0, 0.33, 0.67)));
      float bands = 0.5 + 0.5 * sin((l.x - l.y) * 16.0 + (uPtr.x - uPtr.y) * 7.0);
      float near = 1.0 - smoothstep(0.0, 0.9, distance(l, uPtr));
      vec3 foil = rainbow * (0.3 + 0.7 * bands) * (0.35 + 0.65 * lum) * (0.45 + 0.55 * near);
      col = mix(col, col + foil * (1.0 - col), 0.55 * uFoil * inside);
      float d = distance(l, uPtr);
      float g = exp(-d * d * 7.0) * uGlare * inside;
      col += g * 0.5 * (1.0 - col);
      col *= 1.0 - 0.1 * uGlare * inside * smoothstep(0.3, 1.2, d);
      gl_FragColor = vec4(col * c.a, c.a);
    }`;
  function makeGL(cv) {
    const gl = cv.getContext("webgl", { premultipliedAlpha: true, alpha: true, preserveDrawingBuffer: true, antialias: true });
    if (!gl) return null;
    const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
    const pr = gl.createProgram();
    gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(pr);
    gl.useProgram(pr);
    const pos = gl.createBuffer(), uv = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, uv);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    const aUv = gl.getAttribLocation(pr, "aUv");
    gl.enableVertexAttribArray(aUv);
    gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, 0, 0);
    const aPos = gl.getAttribLocation(pr, "aPos");
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const U = (n) => gl.getUniformLocation(pr, n);
    const u = { ptr: U("uPtr"), box: U("uBox"), foil: U("uFoil"), glare: U("uGlare") };
    /* dessine le canvas `src` (qw×qh px) incliné de rx (autour de Y) / ry (autour de X), perspective P */
    return (src, qw, qh, rx, ry, P, ptr, box, foil, glare) => {
      gl.viewport(0, 0, cv.width, cv.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
      const ay = (rx * Math.PI) / 180, ax = (ry * Math.PI) / 180;
      const hw = cv.width / 2, hh = cv.height / 2;
      const out = [];
      for (const [x0, y0] of [[-qw / 2, -qh / 2], [qw / 2, -qh / 2], [-qw / 2, qh / 2], [qw / 2, qh / 2]]) {
        /* CSS : rotateY(rx) rotateX(ry) → on applique d'abord rotateX puis rotateY ; y vers le bas, z vers l'écran */
        const y1 = y0 * Math.cos(ax), z1 = y0 * Math.sin(ax);
        const x2 = x0 * Math.cos(ay) + z1 * Math.sin(ay), z2 = -x0 * Math.sin(ay) + z1 * Math.cos(ay);
        const w = (P - z2) / P;
        out.push(x2 / hw, -y1 / hh, 0, w);
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, pos);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(out), gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 4, gl.FLOAT, false, 0, 0);
      gl.uniform2f(u.ptr, ptr[0], ptr[1]);
      gl.uniform4f(u.box, box[0], box[1], box[2], box[3]);
      gl.uniform1f(u.foil, foil);
      gl.uniform1f(u.glare, glare);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };
  }

  /* ---------- plans de la carte affichée ---------- */
  async function collectPlanes() {
    const still = card.classList.contains("plx-still");
    const stackOn = card.classList.contains("plx-stack") && typeof holoPlx !== "undefined" && holoPlx && holoPlx.layers && holoPlx.layers.length;
    if (!stackOn) {
      const im = document.getElementById("cardImg");
      const src = await loadImg(im.currentSrc || im.src);
      return { planes: [{ img: src, depth: 0, bleed: null, blend: "normal" }], amount: 0 };
    }
    if (holoPlx.preset === "monolithe") {
      const renderer = await CardParallaxGL.makeRenderer(document.createElement("canvas"), holoPlx.layers, still ? 0 : holoPlx.amount, []);
      if (!renderer) throw Error("WebGL 2 requis pour la vidéo God Candle");
      return { planes: [], renderer };
    }
    const vids = [...card.querySelectorAll(".card__stack video")];
    let vi = 0;
    const planes = [];
    for (const L of holoPlx.layers) {
      if (L.particles) continue;
      const P = { depth: L.depth || 0, bleed: L.bleed || null, outsideOnly: !!L.outsideOnly, blend: L.blend || "normal" };
      if (L.video) Object.assign(P, { video: vids[vi++], rect: L.rect, fit: L.fit, alignX: L.alignX, alignY: L.alignY, rot: L.rot || 0, opacity: L.opacity ?? 1, mask: L.mask ? await loadImg(L.mask).catch(() => null) : null });
      else P.img = await createImageBitmap(L.blob);
      planes.push(P);
    }
    return { planes, amount: still ? 0 : holoPlx.amount ?? 1 };
  }
  function drawVideo(c, P, x, y, w, h) {
    const v = P.video;
    if (!v || !v.videoWidth) return;
    const r = P.rect, rw = r.w * w, rh = r.h * h;
    const t = drawVideo.tmp || (drawVideo.tmp = document.createElement("canvas"));
    t.width = Math.max(2, Math.round(rw)); t.height = Math.max(2, Math.round(rh));
    const tc = t.getContext("2d");
    tc.clearRect(0, 0, t.width, t.height);
    const vw = v.videoWidth, vh = v.videoHeight;
    let dw = t.width, dh = t.height;
    if (P.fit !== "stretch") { const s = P.fit === "contain" ? Math.min(t.width / vw, t.height / vh) : Math.max(t.width / vw, t.height / vh); dw = vw * s; dh = vh * s; }
    const ax = P.alignX === "xMin" ? 0 : P.alignX === "xMax" ? 1 : 0.5, ay = P.alignY === "YMin" ? 0 : P.alignY === "YMax" ? 1 : 0.5;
    tc.drawImage(v, (t.width - dw) * ax, (t.height - dh) * ay, dw, dh);
    if (P.mask) { tc.globalCompositeOperation = "destination-in"; tc.drawImage(P.mask, 0, 0, t.width, t.height); tc.globalCompositeOperation = "source-over"; }
    c.save();
    c.globalAlpha *= P.opacity;
    c.translate(x + r.x * w + rw / 2, y + r.y * h + rh / 2);
    if (P.rot) c.rotate((P.rot * Math.PI) / 180);
    c.drawImage(t, -rw / 2, -rh / 2, rw, rh);
    c.restore();
  }

  let busy = false;
  async function record(manual = false) {
    if (busy) return;
    const mime = pickMime();
    if (!mime) { msg.textContent = "⚠ Ce navigateur ne sait pas enregistrer de vidéo — utilise Chrome ou Edge."; return; }
    busy = true;
    btn.disabled = true;
    try {
      const dur = +$v("recDur").value, fps = +$v("recFps").value, move = $v("recMove").value, q = +($v("recQ")?.value || 1440);
      const scene = document.getElementById("stage").classList.contains("scene");
      msg.textContent = "Préparation…";
      const { planes, amount, renderer } = await collectPlanes();
      const cm = card.classList.contains("cm-card");
      const aspect = parseFloat(getComputedStyle(card).getPropertyValue("--card-aspect")) || (cm ? 0.7197 : 0.718);
      /* sortie : la scène seule (même cadrage que la page) */
      const H = even(q), W = even(renderer ? H * .8 : scene ? H * SCENE.ratio : H * 0.82);
      const cardW = W * (renderer ? .635 : scene ? SCENE.cardW : 0.62), cardH = cardW / aspect;
      const cardX = (W - cardW) / 2, cardY = renderer ? H*.156 : scene ? H * SCENE.top : (H - cardH) / 2;
      /* carte composée (avec marge pour les pop-out) */
      const bx = Math.max(0, ...planes.map((p) => (p.bleed ? p.bleed.x : 0))), by = Math.max(0, ...planes.map((p) => (p.bleed ? p.bleed.y : 0)));
      const mx = renderer ? cardW*renderer.padX : Math.ceil(cardW * bx) + 4;
      const my = renderer ? cardH*renderer.padY : Math.ceil(cardH * by) + 4;
      const cc = document.createElement("canvas");
      cc.width = Math.ceil(cardW + 2 * mx); cc.height = Math.ceil(cardH + 2 * my);
      const c2 = cc.getContext("2d");
      const compose = (nx, ny) => {
        c2.clearRect(0, 0, cc.width, cc.height);
        for (const P of planes) {
          const k = (P.depth / 100) * amount;
          const pw = P.bleed ? cardW * (1 + 2 * P.bleed.x) : cardW, ph = P.bleed ? cardH * (1 + 2 * P.bleed.y) : cardH;
          const tx = nx * k * 0.0375 * pw, ty = ny * k * 0.027 * ph, s = P.bleed ? 1 : 1 + Math.abs(k) * 0.085;
          c2.save();
          if (!P.bleed) {
            shapePath(c2, mx, my, cardW, cardH, cm);
            c2.clip();
          } else if (P.outsideOnly) {
            /* Même règle que dans l'aperçu : le pop-out ne recouvre pas la
               partie déjà rendue par la vidéo, il n'existe qu'à l'extérieur. */
            const bx = cardW * P.bleed.x, by = cardH * P.bleed.y;
            c2.beginPath();
            c2.rect(mx - bx, my - by, cardW + 2 * bx, by);
            c2.rect(mx - bx, my + cardH, cardW + 2 * bx, by);
            c2.rect(mx - bx, my, bx, cardH);
            c2.rect(mx + cardW, my, bx, cardH);
            c2.clip();
          }
          c2.globalCompositeOperation = P.blend !== "normal" ? P.blend : "source-over";
          c2.translate(mx + cardW / 2 + tx, my + cardH / 2 + ty);
          c2.scale(s, s);
          if (P.img) c2.drawImage(P.img, -pw / 2, -ph / 2, pw, ph);
          else drawVideo(c2, P, -cardW / 2, -cardH / 2, cardW, cardH);
          c2.restore();
        }
      };
      /* WebGL */
      const gc = document.createElement("canvas");
      gc.width = Math.ceil(cc.width * 1.45); gc.height = Math.ceil(cc.height * 1.3);
      const draw3D = makeGL(gc);
      if (!draw3D) throw new Error("WebGL indisponible");
      const P3 = 600 * (cardW / Math.max(1, card.getBoundingClientRect().width || cardW));
      const box = [mx / cc.width, my / cc.height, (mx + cardW) / cc.width, (my + cardH) / cc.height];
      /* Le rendu vidéo suit le preset choisi dans « Effet holo ». Avant cela,
         l'enregistreur appliquait toujours le même arc-en-ciel, même après
         avoir sélectionné « Basique » ou un autre preset. */
      const effectId = typeof currentEffect === "string" ? currentEffect : "holo";
      const flatEffect = effectId === "basic" || effectId === "s151-basic";
      const effectGain = flatEffect ? 0 : effectId.includes("reverse") ? 0.72 : effectId.includes("cosmos") ? 1.15 : effectId.includes("rainbow") ? 1.22 : effectId.includes("secret") ? 1.12 : effectId.includes("radiant") ? 1.08 : 1;
      const foilAmt = effectGain * (0.55 + 0.45 * Math.min(1.5, parseFloat($v("glare")?.value || 1)));
      const effectGlare = flatEffect ? 0 : effectId.includes("cosmos") ? 0.22 : 0.12;
      /* décor */
      const floating=scene && renderer?.sky && stage.classList.contains("deep-space");
      const bg = scene && !floating ? await loadImg(new URL("img/scene/holo-space.png", location.href).href) : null;
      const out = document.createElement("canvas");
      out.width = W; out.height = H;
      const ctx = out.getContext("2d");
      const rf = document.createElement("canvas");
      rf.width = W; rf.height = H;
      const rc = rf.getContext("2d");
      const amp = renderer ? Math.min(settings.rotMax, 10) : settings.rotMax;
      const pose = (t) => {
        const a = (t / dur) * Math.PI * 2;
        let rx, ry;
        if (move === "sweep") { rx = Math.sin(a) * amp; ry = Math.sin(a) * amp * 0.15; }
        else if (move === "orbit") { rx = Math.cos(a) * amp; ry = Math.sin(a) * amp * 0.7; }
        else { rx = Math.sin(a) * amp; ry = Math.sin(2 * a) * amp * 0.55; }
        return { rx, ry };
      };
      const frame = (t) => {
        const { rx, ry } = pose(t);
        const px = Math.min(100, Math.max(0, 50 - rx * 3.5)), py = Math.min(100, Math.max(0, 50 + ry * 3.5));
        const phase = (t % dur) / dur * Math.PI * 2;
        const surface = renderer
          ? renderer.draw(cardW, cardH, -rx / (amp || 1), ry / (amp || 1), phase, $v("animateFrame").checked)
          : cc;
        if (!renderer) compose((px - 50) / 50, (py - 50) / 50);
        draw3D(surface, cc.width, cc.height, rx, ry, P3, [px / 100, py / 100], box,
          renderer ? foilAmt * .16 : foilAmt, renderer ? effectGlare * .42 : effectGlare);
        const hover = renderer ? Math.sin(phase*2)*cardW*.015 : 0;
        const gx = cardX + cardW / 2 - gc.width / 2, gy = cardY + cardH / 2 - gc.height / 2 + hover;
        /* fond */
        if (floating) {
          ctx.drawImage(renderer.sky.render($v("animateFrame").checked ? phase : 0),0,0,W,H);
        } else if (bg) {
          const s = Math.max(W / bg.width, H / bg.height);
          ctx.drawImage(bg, (W - bg.width * s) / 2, (H - bg.height * s) / 2, bg.width * s, bg.height * s);
          if (renderer) {
            ctx.fillStyle = "rgba(0,5,9,.42)";
            ctx.fillRect(0,0,W,H);
            if(renderer.sky){
              ctx.save();
              ctx.imageSmoothingEnabled=false;
              ctx.drawImage(renderer.sky.render($v("animateFrame").checked ? phase : 0),0,0,W,H);
              ctx.restore();
            }
          }
        } else {
          const g = ctx.createRadialGradient(W / 2, H * 0.45, 0, W / 2, H * 0.45, H * 0.8);
          g.addColorStop(0, "#1b2140"); g.addColorStop(1, "#06070d");
          ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
        }
        if (scene && !floating) {
          /* reflet au sol : la carte retournée, couchée dans la perspective du sol (comme la page), fondue */
          const mirror = cardY + cardH + cardH * (renderer ? .056 : SCENE.gap) - hover;
          rc.globalCompositeOperation = "source-over";
          rc.clearRect(0, 0, W, H);
          const th = (SCENE.tilt * Math.PI) / 180, pp = cardW * 2.4;
          const srcBottom = gc.height / 2 + cardH / 2, cx = W / 2, N = 90, span = cardH;
          const proj = (y) => (y * Math.cos(th) * pp) / (pp + y * Math.sin(th));
          for (let i = 0; i < N; i++) {
            const y0 = (span * i) / N, y1 = (span * (i + 1)) / N;
            const s = pp / (pp + ((y0 + y1) / 2) * Math.sin(th));
            const dy0 = mirror + proj(y0), dy1 = mirror + proj(y1);
            const dw = gc.width * s;
            rc.save();
            rc.translate(cx - dw / 2 + (gx + gc.width / 2 - cx) * s, dy0);
            rc.scale(s, -(dy1 - dy0) / (y1 - y0));
            rc.drawImage(gc, 0, srcBottom - y1, gc.width, y1 - y0, 0, -(y1 - y0), gc.width, y1 - y0);
            rc.restore();
          }
          rc.globalCompositeOperation = "destination-in";
          const reach = proj(span);
          const gr = rc.createLinearGradient(0, mirror, 0, mirror + reach);
          gr.addColorStop(0, "rgba(0,0,0,.5)"); gr.addColorStop(0.3, "rgba(0,0,0,.22)"); gr.addColorStop(0.6, "rgba(0,0,0,.06)"); gr.addColorStop(0.85, "rgba(0,0,0,0)");
          rc.fillStyle = gr; rc.fillRect(0, 0, W, H);
          ctx.save();
          if (renderer) ctx.filter = "blur(" + H*.004 + "px)";
          ctx.drawImage(rf, 0, 0);
          ctx.restore();
          if (renderer) {
            ctx.save();
            ctx.translate(W/2,mirror);
            ctx.scale(1,.082);
            const pool=ctx.createRadialGradient(0,0,0,0,0,cardW*.7);
            pool.addColorStop(0,"rgba(29,244,218,"+(.25+.07*Math.cos(4*phase))+")");
            pool.addColorStop(1,"rgba(0,110,110,0)");
            ctx.fillStyle=pool;
            ctx.fillRect(-cardW,-cardW,2*cardW,2*cardW);
            ctx.restore();
          }
          /* ombre de contact */
          const cy = cardY + cardH + cardH * SCENE.gap * 0.45;
          const sh = ctx.createRadialGradient(W / 2, cy, 0, W / 2, cy, cardW * 0.45);
          sh.addColorStop(0, "rgba(40,50,90,.2)"); sh.addColorStop(1, "rgba(40,50,90,0)");
          ctx.save(); ctx.translate(0, cy); ctx.scale(1, 0.12); ctx.fillStyle = sh; ctx.fillRect(0, -cardW * 0.5, W, cardW); ctx.restore();
        }
        ctx.save();
        ctx.shadowColor = floating ? "transparent" : scene ? "rgba(20,30,70,.38)" : "rgba(0,0,0,.6)";
        ctx.shadowBlur = cardW * 0.05; ctx.shadowOffsetY = cardW * 0.022;
        ctx.drawImage(gc, gx, gy);
        ctx.restore();
      };
      planes.forEach((P) => P.video && P.video.play().catch(() => {}));
      frame(0);
      if (manual) {
        window.__frame = t => { frame(t); return out; };
        window.__ready = true;
        busy = false;
        btn.disabled = false;
        msg.textContent = "Rendu image par image prêt";
        return;
      }
      /* 1er choix : encodage image par image → durée exacte (8 s = 8 s), aucune saccade */
      const bitrate = q >= 2160 ? 45e6 : q >= 1440 ? 26e6 : 15e6;
      if (window.VEnc && (await VEnc.pick(W, H, fps, bitrate))) {
        const vids = planes.filter((P) => P.video).map((P) => P.video);
        vids.forEach((v) => v.pause());
        let blob;
        try {
          blob = await VEnc.encode({ W, H, fps, dur, bitrate, canvas: out, draw: async (t) => { await VEnc.seek(vids, t); frame(t); }, onProgress: (p) => (msg.textContent = `Encodage… ${Math.round(p * 100)} %`) });
        } finally { vids.forEach((v) => v.play().catch(() => {})); }
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "carte-holo.mp4";
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 8000);
        msg.textContent = `✓ Vidéo ${W}×${H} · ${dur} s · ${fps} i/s téléchargée (MP4)`;
        planes.forEach((P) => P.img && P.img.close && P.img.close());
        btn.disabled = false;
        busy = false;
        return;
      }
      const stream = out.captureStream(fps);
      const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: q >= 2160 ? 45e6 : q >= 1440 ? 26e6 : 15e6 });
      const chunks = [];
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      const stopped = new Promise((r) => (rec.onstop = r));
      rec.start(250);
      const t0 = performance.now();
      await new Promise((res) => {
        const loop = () => {
          const t = (performance.now() - t0) / 1000;
          if (t >= dur) return res();
          frame(t);
          msg.textContent = `⏺ Enregistrement… ${Math.ceil(dur - t)} s (garde cet onglet ouvert)`;
          requestAnimationFrame(loop);
        };
        loop();
      });
      frame(dur);
      await new Promise((r) => setTimeout(r, 150));
      rec.stop();
      await stopped;
      stream.getTracks().forEach((t) => t.stop());
      if (!chunks.length) throw new Error("aucune image encodée");
      const ext = mime.includes("mp4") ? "mp4" : "webm";
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob(chunks, { type: mime.split(";")[0] }));
      a.download = "carte-holo." + ext;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 8000);
      msg.textContent = `✓ Vidéo ${W}×${H} téléchargée (${ext.toUpperCase()})`;
      planes.forEach((P) => P.img && P.img.close && P.img.close());
    } catch (e) {
      console.error(e);
      msg.textContent = "⚠ Enregistrement impossible : " + (e.message || e);
    }
    btn.disabled = false;
    busy = false;
  }
  btn.addEventListener("click", () => record());
  if (new URLSearchParams(location.search).has("render")) {
    const ready = () => {
      if (card.classList.contains("plx-gl")) record(true);
      else if (performance.now() < 30000) requestAnimationFrame(ready);
    };
    ready();
  }
})();
