/* Card Studio — éditeur de cartes (vanilla, 100 % statique).
   Modèle : project.layers[] (index 0 = derrière). Rendu : un seul <svg viewBox="0 0 747 1038">.
   Sélection / poignées / guides : overlay HTML au-dessus. Export : SVG autonome (images + polices embarquées) → PNG. */
"use strict";

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const LS_KEY = "cardstudio.editor.v1";
const FONTS = ["Poppins", "Montserrat", "Exo 2", "Barlow Condensed", "Anton", "Bebas Neue", "Russo One", "Archivo Black", "Space Grotesk", "JetBrains Mono", "Noto Sans JP"];
const TYPE_LABEL = { text: "TEXTE", image: "IMAGE", rect: "FORME", ellipse: "FORME", rule: "FILET", svg: "MICROGRAPHIC", attack: "ATTAQUE", badge: "RARETÉ", hp: "HP", token: "ROND", video: "VIDÉO", particles: "PARTICULES" };
const TYPE_ICON = { text: "T", image: "🖼", rect: "□", ellipse: "○", rule: "—", svg: "✦", attack: "⚔", badge: "◈", hp: "♥", token: "◉", video: "🎬", particles: "✦" };
const GRID = CARD_W / 24;

const svgEl = $("#cardSvg");
const overlay = $("#overlay");
const wrap = $("#canvasWrap");
const stage = $("#stage");

let project = null;
let sel = []; /* ids sélectionnés */
let zoom = 1;
let hist = [];
let hIndex = -1;
let clipboard = null;
let editing = null;
let saveTimer = null;
let commitTimer = null;

/* ================= utilitaires ================= */
const uid = () => "l" + Math.random().toString(36).slice(2, 9);
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const r2 = (v) => Math.round(v * 10) / 10;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const byId = (id) => project.layers.find((l) => l.id === id);
const selLayers = () => sel.map(byId).filter(Boolean);
function toast(msg, ms = 2200) {
  const t = $("#toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => (t.hidden = true), ms);
}
function logoUrl() { return project.logo || ASSETS.logo; }

function withDefaults(l) {
  const d = { id: uid(), rot: 0, opacity: 1, hidden: false, locked: false, x: 0, y: 0, w: 100, h: 100 };
  const o = Object.assign(d, JSON.parse(JSON.stringify(l)));
  if (o.type === "text") Object.assign(o, Object.assign({ font: "Poppins", size: 24, weight: 600, italic: false, ls: 0, lh: 1.15, color: "#ffffff", align: "left", wrap: false, shadow: false }, o));
  if (o.type === "svg" && !o.svg) {
    const mg = MICRO.find((m) => m.id === o.mg);
    if (mg) { o.svg = mg.svg; o.vb = mg.vb || "0 0 100 100"; }
  }
  if (o.type === "svg") o.vb = o.vb || "0 0 100 100";
  return o;
}
function projectFromTemplate(t) {
  return {
    app: "card-studio-editor", v: 1, name: t.name + (t.sub ? " — " + t.sub.split("·").pop().trim() : ""),
    logo: project ? project.logo : null, uploads: project ? project.uploads : [],
    finish: { grain: 0 }, showGrid: false, snapGrid: false,
    layers: t.layers().map(withDefaults),
  };
}

/* ================= mesure du texte ================= */
const mctx = document.createElement("canvas").getContext("2d");
function fontStr(font, size, weight, italic) { return `${italic ? "italic " : ""}${weight || 400} ${size}px "${font || "Poppins"}"`; }
function textW(str, font, size, weight, italic, ls = 0) {
  mctx.font = fontStr(font, size, weight, italic);
  try { mctx.letterSpacing = ls + "px"; } catch (e) {}
  return mctx.measureText(str).width;
}
function textLines(l) {
  const paras = String(l.text ?? "").split("\n");
  if (!l.wrap) return paras;
  const out = [];
  for (const p of paras) {
    const words = p.split(/(\s+)/);
    let line = "";
    for (const w of words) {
      const t = line + w;
      if (line && textW(t.trimEnd(), l.font, l.size, l.weight, l.italic, l.ls) > l.w) { out.push(line.trimEnd()); line = w.trimStart(); }
      else line = t;
    }
    out.push(line.trimEnd());
  }
  return out;
}
/* recalcule la boîte des calques à taille automatique (texte non contraint, HP, badge) */
function autoSize(l) {
  if (l.type === "text") {
    const lines = textLines(l);
    if (!l.wrap) {
      const nw = Math.max(8, ...lines.map((s) => textW(s, l.font, l.size, l.weight, l.italic, l.ls))) + 2;
      if (l.align === "right") l.x += l.w - nw;
      else if (l.align === "center") l.x += (l.w - nw) / 2;
      l.w = nw;
    }
    l.h = l.size * (1 + (lines.length - 1) * (l.lh || 1.15)) + l.size * 0.12;
    l._lines = lines;
  } else if (l.type === "hp") {
    /* bloc HP = [HP][valeur] + rond icône à droite ; le bord droit reste fixe */
    const ic = hpIcon(l);
    const tw = textW(l.label || "", l.font, l.size * 0.4, 800, true) + l.size * 0.12 + textW(l.value || "", l.font, l.size, 800, true, -1) + 4;
    const nw = tw + (ic ? ic.d + ic.gap : 0);
    l.x += l.w - nw;
    l.w = nw;
    l.h = ic ? Math.max(ic.d, l.size) : l.size;
  } else if (l.type === "badge" && l.look !== "emblem" && l.look !== "plaque") {
    const lw = l.laurels ? l.h * 0.5 + 2 : 0;
    const inner = Math.max(l.size * 2.82, textW(l.text || "", l.font, l.size, 900, true) + l.size * 0.9);
    const nw = inner + 2 * lw;
    l.x += (l.w - nw) / 2;
    l.w = nw;
  }
}

/* rond d'icône du bloc HP (∞ intégré, logo du projet, image importée, ou aucun) */
function hpIcon(l) {
  if (!l.icon || l.icon === "none") return null;
  return { d: l.size * 1.17, gap: l.size * 0.33 };
}
function hpIconMarkup(l, x, y, d, idp) {
  const ring = `<circle cx="50" cy="50" r="45" fill="#0b1630" stroke="${esc(l.iconRing || "#e8eef8")}" stroke-width="6"/>`;
  let inner = "";
  if (l.icon === "inf") inner = `<path d="M24 50C24 33 42 33 50 50C58 67 76 67 76 50C76 33 58 33 50 50C42 67 24 67 24 50Z" fill="${esc(l.iconColor || "#45e3c6")}"/>`;
  else if (l.icon === "logo") inner = logoImg(20, 20, 60, idp, false);
  else if (l.icon === "custom" && l.iconSrc) inner = `<clipPath id="${idp}-hpc-${l.id}"><circle cx="50" cy="50" r="40"/></clipPath><image href="${esc(l.iconSrc)}" x="10" y="10" width="80" height="80" preserveAspectRatio="xMidYMid slice" clip-path="url(#${idp}-hpc-${l.id})"/>`;
  else if (GLYPHS[l.icon]) inner = `<g transform="translate(50 50) scale(.62) translate(-50 -50)" color="${esc(l.iconColor || "#45e3c6")}">${GLYPHS[l.icon].svg}</g>`;
  return `<svg x="${r2(x)}" y="${r2(y)}" width="${r2(d)}" height="${r2(d)}" viewBox="0 0 100 100" overflow="visible">${ring}${inner}</svg>`;
}

/* activer la parallaxe sur un calque à profondeur 0 : on lui donne une profondeur selon sa place (sous le cadre = arrière, au-dessus = avant) */
function defaultDepth(l) {
  const fr = project.layers.find((x) => x.role === "frame" && !x.hidden);
  return fr && project.layers.indexOf(l) > project.layers.indexOf(fr) ? 40 : -40;
}
/* profondeur effective : un calque épinglé 📌 reste fixe (la parallaxe ne le touche pas), sa profondeur est gardée */
const effDepth = (l) => (l.plxLock ? 0 : l.depth || 0);

/* ================= rendu SVG ================= */
function gradVec(a) {
  const r = (a * Math.PI) / 180;
  return { x1: 50 - 50 * Math.sin(r), y1: 50 + 50 * Math.cos(r), x2: 50 + 50 * Math.sin(r), y2: 50 - 50 * Math.cos(r) };
}
function logoImg(x, y, s, idp, white) {
  return `<image href="${esc(logoUrl())}" x="${x}" y="${y}" width="${s}" height="${s}" preserveAspectRatio="xMidYMid meet"${white ? ` filter="url(#${idp}-white)"` : ""}/>`;
}
function mgMarkup(markup, idp) {
  return String(markup || "")
    .replace(/\{\{LOGO_WHITE\}\}/g, logoImg(19, 19, 62, idp, true))
    .replace(/\{\{LOGO_TEAL\}\}/g, logoImg(20, 20, 60, idp, false));
}
function glyphMarkup(g, cx, cy, d, idp) {
  const s = d * 0.62;
  if (g === "logo") return logoImg(r2(cx - s / 2), r2(cy - s / 2), r2(s), idp, true);
  const gl = GLYPHS[g] || GLYPHS.inf;
  return `<svg x="${r2(cx - s / 2)}" y="${r2(cy - s / 2)}" width="${r2(s)}" height="${r2(s)}" viewBox="0 0 100 100" color="#ffffff" overflow="visible">${gl.svg}</svg>`;
}
function textAttrs(font, size, weight, italic, ls, fill) {
  return `font-family="${esc(font)}" font-size="${r2(size)}" font-weight="${weight}" font-style="${italic ? "italic" : "normal"}"${ls ? ` letter-spacing="${ls}"` : ""} fill="${esc(fill)}"`;
}

function renderLayer(l, idp, defs) {
  const { x, y, w, h } = l;
  let body = "";
  const hit = `<rect x="${x}" y="${y}" width="${Math.max(w, 1)}" height="${Math.max(h, 1)}" fill="transparent" pointer-events="all"/>`;
  switch (l.type) {
    case "image": {
      const par = l.fit === "stretch" ? "none" : `${l.alignX || "xMid"}${l.alignY || "YMid"} ${l.fit === "contain" ? "meet" : "slice"}`;
      let filt = "";
      if (l.white) filt = ` filter="url(#${idp}-white)"`;
      else if (l.fx && (l.fx.gray || l.fx.contrast !== 1 || l.fx.bright !== 1 || l.fx.sat !== 1)) {
        const f = l.fx, c = f.contrast ?? 1, b = f.bright ?? 1, sat = (f.sat ?? 1) * (1 - (f.gray || 0));
        const fn = (t) => `<feFunc${t} type="linear" slope="${(c * b).toFixed(3)}" intercept="${((0.5 - 0.5 * c) * b).toFixed(3)}"/>`;
        defs.push(`<filter id="${idp}-fx-${l.id}" color-interpolation-filters="sRGB"><feColorMatrix type="saturate" values="${sat.toFixed(3)}"/><feComponentTransfer>${fn("R")}${fn("G")}${fn("B")}</feComponentTransfer></filter>`);
        filt = ` filter="url(#${idp}-fx-${l.id})"`;
      }
      const src = l.src === "{{LOGO}}" ? logoUrl() : l.src;
      body = `<image href="${esc(src)}" x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="${par}"${filt}/>`;
      break;
    }
    case "rect":
    case "ellipse": {
      let fill = l.fill || "#ffffff";
      if (l.fill2) {
        const v = gradVec(l.angle ?? 180), st = l.stops || [0, 1];
        defs.push(`<linearGradient id="${idp}-g-${l.id}" x1="${v.x1}%" y1="${v.y1}%" x2="${v.x2}%" y2="${v.y2}%"><stop offset="${st[0]}" stop-color="${esc(l.fill)}"/><stop offset="${st[1]}" stop-color="${esc(l.fill2)}"/></linearGradient>`);
        fill = `url(#${idp}-g-${l.id})`;
      }
      const stroke = l.strokeW ? ` stroke="${esc(l.stroke || "#ffffff")}" stroke-width="${l.strokeW}"` : "";
      body = l.type === "rect"
        ? `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${l.radius || 0}" fill="${fill}"${stroke}/>`
        : `<ellipse cx="${x + w / 2}" cy="${y + h / 2}" rx="${w / 2}" ry="${h / 2}" fill="${fill}"${stroke}/>`;
      break;
    }
    case "rule": {
      const c = esc(l.color || "#e1ebff");
      defs.push(`<linearGradient id="${idp}-g-${l.id}"><stop offset="0" stop-color="${c}" stop-opacity=".35"/><stop offset=".15" stop-color="${c}" stop-opacity=".9"/><stop offset=".85" stop-color="${c}" stop-opacity=".9"/><stop offset="1" stop-color="${c}" stop-opacity=".2"/></linearGradient>`);
      body = hit + `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${h / 2}" fill="url(#${idp}-g-${l.id})"/>`;
      break;
    }
    case "svg":
      body = hit + `<svg x="${x}" y="${y}" width="${w}" height="${h}" viewBox="${l.vb || "0 0 100 100"}" preserveAspectRatio="none" color="${esc(l.color || "#ffffff")}" overflow="visible">${mgMarkup(l.svg, idp)}</svg>`;
      break;
    case "text": {
      const lines = l._lines || textLines(l);
      const anchor = l.align === "center" ? "middle" : l.align === "right" ? "end" : "start";
      const ax = l.align === "center" ? x + w / 2 : l.align === "right" ? x + w : x;
      const lh = l.size * (l.lh || 1.15);
      const tsp = lines.map((s, i) => `<tspan x="${r2(ax)}" y="${r2(y + l.size * 0.8 + i * lh)}">${esc(s) || " "}</tspan>`).join("");
      body = hit + `<text text-anchor="${anchor}" ${textAttrs(l.font, l.size, l.weight, l.italic, l.ls, l.color)}${l.shadow ? ` filter="url(#${idp}-sh)"` : ""} xml:space="preserve">${tsp}</text>`;
      break;
    }
    case "video": {
      const par = l.fit === "stretch" ? "none" : `${l.alignX || "xMid"}${l.alignY || "YMid"} ${l.fit === "contain" ? "meet" : "slice"}`;
      if (idp === "c") body = `<foreignObject x="${x}" y="${y}" width="${w}" height="${h}" pointer-events="none"><div xmlns="http://www.w3.org/1999/xhtml" class="vslot" data-vid="${l.id}"></div></foreignObject>` + hit;
      else body = l._frame ? `<image href="${l._frame}" x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="none"/>` : `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#0b1630"/><text x="${x + w / 2}" y="${y + h / 2}" text-anchor="middle" font-size="${Math.min(w, h) / 3}" fill="#8b8fa3">🎬</text>`;
      break;
    }
    case "particles":
      /* Les particules sont générées dans le shader WebGL2 de la vue holo.
         Dans l'éditeur et les exports plats, ce calque reste volontairement
         transparent pour ne pas modifier le PNG/SVG existant. */
      body = hit;
      break;
    case "token": {
      const d = Math.min(w, h);
      body = hit + hpIconMarkup(l, x + (w - d) / 2, y + (h - d) / 2, d, idp);
      break;
    }
    case "hp": {
      const ic = hpIcon(l);
      const tEnd = x + w - (ic ? ic.d + ic.gap : 0);
      const base = ic ? y + h / 2 + l.size * 0.3 : y + l.size * 0.8;
      body = hit + `<text x="${r2(tEnd)}" y="${r2(base)}" text-anchor="end" ${textAttrs(l.font, l.size, 800, true, 0, l.color)}><tspan font-size="${r2(l.size * 0.4)}">${esc(l.label)}</tspan><tspan dx="${r2(l.size * 0.12)}" letter-spacing="-1">${esc(l.value)}</tspan></text>` +
        (ic ? hpIconMarkup(l, x + w - ic.d, y + (h - ic.d) / 2, ic.d, idp) : "");
      break;
    }
    case "badge": {
      if (l.look === "emblem" || l.look === "plaque") {
        const hue = +l.hue || 0, sat = l.sat == null ? 100 : +l.sat, lum = l.lum == null ? 100 : +l.lum;
        let flt = "";
        if (hue || sat !== 100 || lum !== 100) {
          const k = (lum / 100).toFixed(3);
          defs.push(`<filter id="${idp}-hue-${l.id}" color-interpolation-filters="sRGB"><feColorMatrix type="hueRotate" values="${hue}"/><feColorMatrix type="saturate" values="${(sat / 100).toFixed(3)}"/><feComponentTransfer><feFuncR type="linear" slope="${k}"/><feFuncG type="linear" slope="${k}"/><feFuncB type="linear" slope="${k}"/></feComponentTransfer></filter>`);
          flt = ` filter="url(#${idp}-hue-${l.id})"`;
        }
        const url = l.look === "plaque" ? plaqueUrl(l.text) : rarityUrl(l.text);
        body = hit + `<image href="${esc(url)}" x="${r2(x)}" y="${r2(y)}" width="${r2(w)}" height="${r2(h)}" preserveAspectRatio="xMidYMid meet"${flt}/>`;
        break;
      }
      const lw = l.laurels ? h * 0.5 : 0, g = l.laurels ? 2 : 0;
      const bx = x + lw + g, bw = w - 2 * (lw + g), by = y + h * 0.07, bh = h * 0.86, rx = bh * 0.2;
      let lau = "";
      if (l.laurels) {
        const lp = LAUREL_PATH(esc(l.laurelColor || "#efe3c8"));
        lau = `<svg x="${x}" y="${y}" width="${lw}" height="${h}" viewBox="0 0 20 40" preserveAspectRatio="none">${lp}</svg>` +
          `<g transform="translate(${r2(2 * x + w)} 0) scale(-1 1)"><svg x="${x}" y="${y}" width="${lw}" height="${h}" viewBox="0 0 20 40" preserveAspectRatio="none">${lp}</svg></g>`;
      }
      body = hit + lau +
        `<rect x="${r2(bx)}" y="${r2(by)}" width="${r2(bw)}" height="${r2(bh)}" rx="${r2(rx)}" fill="rgba(8,18,45,.55)" stroke="${esc(l.color)}" stroke-width="${r2(l.size * 0.07)}"/>` +
        `<rect x="${r2(bx + l.size * 0.12)}" y="${r2(by + l.size * 0.12)}" width="${r2(bw - l.size * 0.24)}" height="${r2(bh - l.size * 0.24)}" rx="${r2(rx * 0.7)}" fill="none" stroke="rgba(210,222,245,.5)" stroke-width="${r2(l.size * 0.045)}"/>` +
        `<text x="${r2(bx + bw / 2)}" y="${r2(y + h / 2 + l.size * 0.35)}" text-anchor="middle" ${textAttrs(l.font, l.size, 900, true, 0, l.color)}>${esc(l.text)}</text>`;
      break;
    }
    case "attack": {
      const d = l.iconSize, gap = d * 0.18, cy = h / 2, n = clamp(l.cost | 0, 0, 6);
      const tot = n * d + Math.max(0, n - 1) * gap;
      const start = Math.max(l.iconCx - tot / 2, d * 0.1); /* jamais hors de la ligne */
      const nameX = Math.max(l.nameX, start + tot + d * 0.45); /* le nom recule si les jetons débordent */
      let icons = "";
      for (let i = 0; i < n; i++) {
        const cx = start + d / 2 + i * (d + gap), sw = d * 0.085;
        icons += `<circle cx="${r2(cx)}" cy="${r2(cy)}" r="${r2(d / 2 - sw / 2)}" fill="rgba(8,18,45,.35)" stroke="${esc(l.ring || "#e6eefb")}" stroke-width="${r2(sw)}"/>` + glyphMarkup(l.glyph || "logo", cx, cy, d, idp);
      }
      const base = r2(cy + l.size * 0.35);
      body = `<g transform="translate(${r2(x)} ${r2(y)})"><rect width="${w}" height="${h}" fill="transparent" pointer-events="all"/>${icons}` +
        `<text x="${r2(nameX)}" y="${base}" ${textAttrs(l.font, l.size, 800, true, -0.3, l.color)} filter="url(#${idp}-sh)">${esc(l.text)}</text>` +
        (l.dmg ? `<text x="${r2(w)}" y="${base}" text-anchor="end" ${textAttrs(l.font, l.size, 800, true, 0, l.color)} filter="url(#${idp}-sh)">${esc(l.dmg)}</text>` : "") + "</g>";
      break;
    }
  }
  const cx = x + w / 2, cy = y + h / 2;
  const tr = l.rot ? ` transform="rotate(${r2(l.rot)} ${r2(cx)} ${r2(cy)})"` : "";
  const op = l.opacity !== 1 ? ` opacity="${l.opacity}"` : "";
  const pe = l.locked ? ` pointer-events="none"` : "";
  const bl = l.blend && l.blend !== "normal" ? ` style="mix-blend-mode:${l.blend}"` : "";
  const g = `<g data-id="${l.id}"${tr}${op}${pe}${bl}>${body}</g>`;
  return effDepth(l) ? `<g class="plx" data-d="${effDepth(l)}">${g}</g>` : g;
}

function renderSVG(p, idp) {
  const defs = [
    `<clipPath id="${idp}-clip"><path d="M55,0H692A55,58 0 0 1 747,58V992A48,46 0 0 1 699,1038H48A48,46 0 0 1 0,992V58A55,58 0 0 1 55,0Z"/></clipPath>`,
    /* Un pop-out doit uniquement compléter l'extérieur de la carte. Si son PNG
       contient aussi la partie déjà présente dans l'illustration, cette zone
       intérieure est masquée pour éviter le doublage de l'objet. */
    `<clipPath id="${idp}-bleed"><rect x="-${BLEED.x}" y="-${BLEED.y}" width="${CARD_W + 2 * BLEED.x}" height="${BLEED.y}"/><rect x="-${BLEED.x}" y="${CARD_H}" width="${CARD_W + 2 * BLEED.x}" height="${BLEED.y}"/><rect x="-${BLEED.x}" y="0" width="${BLEED.x}" height="${CARD_H}"/><rect x="${CARD_W}" y="0" width="${BLEED.x}" height="${CARD_H}"/></clipPath>`,
    `<filter id="${idp}-white" color-interpolation-filters="sRGB"><feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 1 0"/></filter>`,
    `<filter id="${idp}-sh" x="-10%" y="-30%" width="120%" height="160%"><feDropShadow dx="0" dy="1.3" stdDeviation="2" flood-color="#000014" flood-opacity=".5"/></filter>`,
    `<filter id="${idp}-grain" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" stitchTiles="stitch"/><feColorMatrix type="saturate" values="0"/></filter>`,
  ];
  /* calques consécutifs découpés à la carte ; un calque « déborde » (pop-out) sort de la découpe */
  let out = "", run = "";
  const flush = () => { if (run) out += `<g clip-path="url(#${idp}-clip)">${run}</g>`; run = ""; };
  for (const l of p.layers) {
    if (l.hidden) continue;
    const m = renderLayer(l, idp, defs);
    if (l.bleed) { flush(); out += l.outsideOnly ? `<g clip-path="url(#${idp}-bleed)">${m}</g>` : m; } else run += m;
  }
  const g = p.finish && p.finish.grain ? `<rect width="${CARD_W}" height="${CARD_H}" filter="url(#${idp}-grain)" opacity="${p.finish.grain}" style="mix-blend-mode:overlay" pointer-events="none"/>` : "";
  run += g;
  flush();
  return `<defs>${defs.join("")}</defs>${out}`;
}

function renderCanvas() {
  for (const l of project.layers) autoSize(l);
  svgEl.innerHTML = renderSVG(project, "c");
  attachVideos();
  drawOverlay();
}

/* ================= 🎬 CALQUES VIDÉO =================
   Le fichier vidéo est rangé en IndexedDB (clé « vid:<id> »), le projet ne garde que `videoId`.
   Un <video> par calque, persistant : remis dans son emplacement à chaque rendu (la lecture ne s'interrompt pas). */
const videoEls = new Map(); /* layerId -> <video> */
const videoURLs = new Map(); /* videoId -> blob URL */
async function videoURL(id) {
  if (videoURLs.has(id)) return videoURLs.get(id);
  const blob = await idbGetE("vid:" + id);
  if (!blob) return null;
  const u = URL.createObjectURL(blob);
  videoURLs.set(id, u);
  return u;
}
async function storeVideo(blob) {
  const id = "v" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  await idbSet("vid:" + id, blob);
  return id;
}
function videoEl(l) {
  let v = videoEls.get(l.id);
  if (!v) {
    v = document.createElement("video");
    v.muted = true;
    v.playsInline = true;
    v.autoplay = true;
    v.setAttribute("muted", "");
    v.setAttribute("playsinline", "");
    v.className = "vlayer";
    videoEls.set(l.id, v);
    v._vid = null;
  }
  if (v._vid !== l.videoId) {
    v._vid = l.videoId;
    videoURL(l.videoId).then((u) => { if (u && v._vid === l.videoId) { v.src = u; v.play().catch(() => {}); } });
  }
  v.loop = l.loop !== false;
  v.playbackRate = l.speed || 1;
  const ax = l.alignX === "xMin" ? "0%" : l.alignX === "xMax" ? "100%" : "50%";
  const ay = l.alignY === "YMin" ? "0%" : l.alignY === "YMax" ? "100%" : "50%";
  v.style.objectFit = l.fit === "contain" ? "contain" : l.fit === "stretch" ? "fill" : "cover";
  v.style.objectPosition = ax + " " + ay;
  if (l.paused && !v.paused) v.pause();
  if (!l.paused && v.paused && v.src) v.play().catch(() => {});
  return v;
}
function applyVideoMask(el, url) {
  const v = url ? `url("${url}")` : "";
  el.style.webkitMaskImage = el.style.maskImage = v;
  el.style.webkitMaskSize = el.style.maskSize = url ? "100% 100%" : "";
  el.style.webkitMaskRepeat = el.style.maskRepeat = url ? "no-repeat" : "";
}
function attachVideos() {
  const live = new Set();
  svgEl.querySelectorAll(".vslot").forEach((slot) => {
    const l = byId(slot.dataset.vid);
    if (!l) return;
    live.add(l.id);
    applyVideoMask(slot, l.mask);
    slot.appendChild(videoEl(l));
  });
  for (const [id, v] of videoEls) if (!live.has(id) && !(project.layers.some((l) => l.id === id))) { v.pause(); v.removeAttribute("src"); v.load(); videoEls.delete(id); }
}
/* image figée de la vidéo (export PNG/SVG, vignettes, image aplatie de la Carte holo) */
function captureFrames(p) {
  for (const l of p.layers) {
    if (l.type !== "video") continue;
    const v = videoEls.get(l.id);
    if (!v || !v.videoWidth) continue;
    /* image figée cadrée comme à l'écran (remplissage / ancrage), à la taille du calque, gomme appliquée */
    const sc = Math.min(2, 1600 / Math.max(l.w, l.h));
    const c = document.createElement("canvas");
    c.width = Math.max(8, Math.round(l.w * sc));
    c.height = Math.max(8, Math.round(l.h * sc));
    const ctx = c.getContext("2d");
    const pl = imgPlacement({ w: c.width, h: c.height, fit: l.fit || "cover", alignX: l.alignX, alignY: l.alignY }, v.videoWidth, v.videoHeight);
    try {
      ctx.drawImage(v, pl.ox, pl.oy, pl.dw, pl.dh);
      if (l._mcv || l.mask) { ctx.globalCompositeOperation = "destination-in"; if (l._mcv) ctx.drawImage(l._mcv, 0, 0, c.width, c.height); }
      l._frame = c.toDataURL("image/webp", 0.9);
    } catch (e) {}
  }
}
function videoMeta(file) {
  return new Promise((res) => {
    const v = document.createElement("video");
    v.muted = true;
    v.preload = "metadata";
    v.onloadedmetadata = () => { res({ w: v.videoWidth || 16, h: v.videoHeight || 9, ok: true }); URL.revokeObjectURL(v.src); };
    v.onerror = () => { res({ w: 16, h: 9, ok: false }); URL.revokeObjectURL(v.src); };
    v.src = URL.createObjectURL(file);
  });
}
function render() {
  renderCanvas();
  renderLayersPanel();
  renderInspector();
  $("#metaName").textContent = (project.name || "CARTE").toUpperCase();
  $("#docName").value = project.name || "";
  if (cards.length) renderCardTabs();
}

/* ================= historique + sauvegarde ================= */
function snapshot() {
  return JSON.stringify(project, (k, v) => (k.startsWith("_") ? undefined : v));
}
function commit() {
  clearTimeout(commitTimer);
  commitTimer = null;
  const s = snapshot();
  if (hist[hIndex] === s) return;
  hist = hist.slice(0, hIndex + 1);
  hist.push(s);
  const cap = s.length > 4e6 ? 25 : s.length > 1e6 ? 60 : 120;
  while (hist.length > cap) hist.shift();
  hIndex = hist.length - 1;
  scheduleSave();
}
function commitSoon() { clearTimeout(commitTimer); commitTimer = setTimeout(commit, 450); }
function restore(s) {
  project = JSON.parse(s);
  for (const l of project.layers) { l._cv = null; l._orig = null; l._mcv = null; }
  sel = sel.filter((id) => byId(id));
  render();
  scheduleSave();
}
function undo() { if (hIndex > 0) { hIndex--; restore(hist[hIndex]); } }
function redo() { if (hIndex < hist.length - 1) { hIndex++; restore(hist[hIndex]); } }
/* autosave en IndexedDB (plusieurs centaines de Mo possibles, contre ~5 Mo pour localStorage) */
function idbReq(mode, fn) {
  return new Promise((res, rej) => {
    let rq;
    try { rq = indexedDB.open("cardstudio", 1); } catch (e) { return rej(e); }
    rq.onupgradeneeded = () => rq.result.createObjectStore("kv");
    rq.onerror = () => rej(rq.error);
    rq.onsuccess = () => {
      const tx = rq.result.transaction("kv", mode);
      const r = fn(tx.objectStore("kv"));
      tx.oncomplete = () => res(r && "result" in r ? r.result : undefined);
      tx.onerror = () => rej(tx.error);
    };
  });
}
const idbSet = (k, v) => idbReq("readwrite", (st) => st.put(v, k));
const idbGetE = (k) => idbReq("readonly", (st) => st.get(k)).catch(() => null);
let saveDirty = false;
async function saveNow() {
  clearTimeout(saveTimer);
  if (!project) return;
  const snap = snapshot();
  try {
    syncActiveCard();
    await idbSet("workspace", { active: activeCard, cards: cards.map((c) => c.snap) });
    await idbSet("editor", snap);
    saveDirty = false;
    $("#saveState").textContent = "✓ Enregistré sur cet appareil";
    try { localStorage.removeItem(LS_KEY); } catch (e) {}
  } catch (e) {
    try { localStorage.setItem(LS_KEY, snap); saveDirty = false; $("#saveState").textContent = "✓ Enregistré sur cet appareil"; }
    catch (e2) { $("#saveState").textContent = "⚠ Autosave impossible — pense à 💾 Enregistrer"; }
  }
}
function scheduleSave() {
  saveDirty = true;
  $("#saveState").textContent = "… enregistrement";
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 400);
}
/* on quitte l'onglet / la page : on enregistre tout de suite (y compris un changement encore en attente) */
function flushSave() {
  if (commitTimer) { clearTimeout(commitTimer); commit(); }
  if (saveDirty) saveNow();
  try { localStorage.setItem("cardstudio.editor.ui", JSON.stringify({ tab: $(".tabs button.on")?.dataset.tab, plx: plxPreview, zoom })); } catch (e) {}
}
window.addEventListener("pagehide", flushSave);
document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && flushSave());

/* ================= zoom ================= */
function setZoom(z) {
  zoom = clamp(z, 0.15, 3);
  svgEl.setAttribute("width", r2(CARD_W * zoom));
  svgEl.setAttribute("height", r2(CARD_H * zoom));
  wrap.style.width = CARD_W * zoom + "px";
  wrap.style.height = CARD_H * zoom + "px";
  $("#zoomVal").textContent = Math.round(zoom * 100) + "%";
  drawOverlay();
}
function zoomFit() {
  const r = stage.getBoundingClientRect();
  setZoom(Math.min((r.width - 50) / CARD_W, (r.height - 50) / CARD_H));
}

/* ================= overlay : sélection, poignées, guides ================= */
function boxStyle(el, l) {
  el.style.left = l.x * zoom + "px";
  el.style.top = l.y * zoom + "px";
  el.style.width = l.w * zoom + "px";
  el.style.height = l.h * zoom + "px";
  el.style.transform = l.rot ? `rotate(${l.rot}deg)` : "";
}
const HANDLES = { nw: [0, 0], n: [0.5, 0], ne: [1, 0], e: [1, 0.5], se: [1, 1], s: [0.5, 1], sw: [0, 1], w: [0, 0.5] };
const CURSORS = { nw: "nwse-resize", se: "nwse-resize", ne: "nesw-resize", sw: "nesw-resize", n: "ns-resize", s: "ns-resize", e: "ew-resize", w: "ew-resize" };
function drawOverlay() {
  overlay.querySelectorAll(".selbox,.grid-ov,.minibar").forEach((e) => e.remove());
  if (project.showGrid) {
    const g = document.createElement("div");
    g.className = "grid-ov";
    g.style.backgroundSize = `${GRID * zoom}px ${GRID * zoom}px`;
    overlay.prepend(g);
  }
  const ls = selLayers();
  for (const l of ls) {
    const b = document.createElement("div");
    b.className = "selbox" + (ls.length > 1 || l.locked ? " multi" : "");
    boxStyle(b, l);
    if (ls.length === 1 && !l.locked) {
      for (const [k, [fx, fy]] of Object.entries(HANDLES)) {
        if (l.type === "text" && !l.wrap && (k === "n" || k === "s")) continue;
        const h = document.createElement("i");
        h.className = "h";
        h.dataset.h = k;
        h.style.left = fx * 100 + "%";
        h.style.top = fy * 100 + "%";
        h.style.cursor = CURSORS[k];
        b.appendChild(h);
      }
      const stem = document.createElement("i");
      stem.className = "stem";
      const rot = document.createElement("i");
      rot.className = "h rot";
      rot.dataset.h = "rot";
      rot.style.left = "50%";
      rot.style.top = "-26px";
      rot.title = "Rotation (Shift = pas de 15°)";
      b.append(stem, rot);
    }
    overlay.appendChild(b);
  }
  if (ls.length) {
    /* mini-barre flottante : verrouiller / dupliquer / ordre / supprimer */
    const bb = bbox(ls);
    const allLocked = ls.every((x) => x.locked);
    const mb = document.createElement("div");
    mb.className = "minibar";
    mb.innerHTML =
      `<button data-a="lock" class="${allLocked ? "on" : ""}" title="${allLocked ? "Déverrouiller" : "Verrouiller"} (Ctrl+L)">${allLocked ? "🔒 Verrouillé" : "🔓 Verrouiller"}</button>` +
      (ls.length === 1 && (ls[0].type === "image" || ls[0].type === "video") && !ls[0].locked ? `<button data-a="erase" class="${eraser.on ? "on" : ""}" title="Gomme (E)">🧽 Gomme</button>` : "") +
      `<button data-a="back" title="Descendre (Ctrl+[)">⤓</button><button data-a="front" title="Monter (Ctrl+])">⤒</button>` +
      `<button data-a="dup" title="Dupliquer (Ctrl+D)">⧉</button><button data-a="del" title="Supprimer (Suppr)">🗑</button>`;
    const top = bb.y * zoom - (ls.length === 1 && !allLocked ? 66 : 38);
    mb.style.left = (bb.x + bb.w / 2) * zoom + "px";
    mb.style.top = (top < 4 ? (bb.y + bb.h) * zoom + 10 : top) + "px";
    mb.addEventListener("pointerdown", (ev) => ev.stopPropagation());
    mb.addEventListener("click", (ev) => {
      const k = ev.target.closest("button")?.dataset.a;
      if (k === "lock") toggleLock();
      if (k === "erase") { const l0 = selLayers()[0]; setEraser(!(eraser.on && eraser.layerId === l0.id), l0, "erase"); drawOverlay(); }
      if (k === "back") arrange(-1);
      if (k === "front") arrange(1);
      if (k === "dup") duplicate();
      if (k === "del") {
        if (selLayers().every((x) => x.locked)) toast("Calque verrouillé — déverrouille-le d'abord");
        removeSel();
      }
    });
    overlay.appendChild(mb);
  }
}
function clearGuides() { overlay.querySelectorAll(".guide").forEach((g) => g.remove()); }
function showGuide(kind, v) {
  const g = document.createElement("div");
  g.className = "guide " + kind;
  if (kind === "v") g.style.left = v * zoom + "px";
  else g.style.top = v * zoom + "px";
  overlay.appendChild(g);
}

/* ================= interactions sur la toile ================= */
function cardPt(e) {
  const r = svgEl.getBoundingClientRect();
  return { x: (e.clientX - r.left) / zoom, y: (e.clientY - r.top) / zoom };
}
function layerFromEvent(e) {
  const g = e.target.closest && e.target.closest("[data-id]");
  return g ? byId(g.dataset.id) : null;
}
function select(ids, additive = false) {
  if (eraser.on && !(ids.length === 1 && ids[0] === eraser.layerId)) setEraser(false);
  if (additive) {
    for (const id of ids) sel = sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id];
  } else sel = ids;
  drawOverlay();
  /* simple changement de sélection : on met à jour la liste sur place (la redessiner casserait le double-clic) */
  const lis = $$("#layerList li[data-id]");
  if (lis.length === project.layers.length) lis.forEach((li) => li.classList.toggle("on", sel.includes(li.dataset.id)));
  else renderLayersPanel();
  renderInspector();
}

function snapMove(boxes, dx, dy, shift) {
  /* boxes : positions de départ ; renvoie dx/dy aimantés + guides */
  if (shift) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
  const minX = Math.min(...boxes.map((b) => b.x)) + dx, maxX = Math.max(...boxes.map((b) => b.x + b.w)) + dx;
  const minY = Math.min(...boxes.map((b) => b.y)) + dy, maxY = Math.max(...boxes.map((b) => b.y + b.h)) + dy;
  const guides = [];
  if (project.snapGrid) {
    dx += Math.round(minX / GRID) * GRID - minX;
    dy += Math.round(minY / GRID) * GRID - minY;
    return { dx, dy, guides };
  }
  const thr = 6 / zoom;
  const xs = [0, CARD_W / 2, CARD_W], ys = [0, CARD_H / 2, CARD_H];
  for (const l of project.layers) {
    if (sel.includes(l.id) || l.hidden || (l.w >= CARD_W - 1 && l.h >= CARD_H - 1)) continue;
    xs.push(l.x, l.x + l.w / 2, l.x + l.w);
    ys.push(l.y, l.y + l.h / 2, l.y + l.h);
  }
  const best = (cands, vals) => {
    let bd = thr + 1, bv = null, off = 0;
    for (const c of cands) for (const v of vals) { const d = c - v; if (Math.abs(d) < Math.abs(bd)) { bd = d; bv = c; off = d; } }
    return Math.abs(bd) <= thr ? { off, line: bv } : null;
  };
  if (!(shift && dx === 0)) {
    const sx = best(xs, [minX, (minX + maxX) / 2, maxX]);
    if (sx) { dx += sx.off; guides.push(["v", sx.line]); }
  }
  if (!(shift && dy === 0)) {
    const sy = best(ys, [minY, (minY + maxY) / 2, maxY]);
    if (sy) { dy += sy.off; guides.push(["h", sy.line]); }
  }
  return { dx, dy, guides };
}

function startDrag(e, onMove, onUp) {
  const start = { x: e.clientX, y: e.clientY };
  let moved = false;
  const mv = (ev) => {
    const dx = (ev.clientX - start.x) / zoom, dy = (ev.clientY - start.y) / zoom;
    if (!moved && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 3) return;
    moved = true;
    onMove(dx, dy, ev);
  };
  const up = (ev) => {
    window.removeEventListener("pointermove", mv);
    window.removeEventListener("pointerup", up);
    clearGuides();
    onUp && onUp(moved, ev);
  };
  window.addEventListener("pointermove", mv);
  window.addEventListener("pointerup", up);
}

/* tous les calques sous le point (du plus haut au plus bas), verrouillés compris */
function layersAt(p) {
  return [...project.layers].reverse().filter((l) => {
    if (l.hidden) return false;
    const cx = l.x + l.w / 2, cy = l.y + l.h / 2, a = (-(l.rot || 0) * Math.PI) / 180;
    const dx = p.x - cx, dy = p.y - cy;
    const lx = dx * Math.cos(a) - dy * Math.sin(a), ly = dx * Math.sin(a) + dy * Math.cos(a);
    return Math.abs(lx) <= l.w / 2 + 2 && Math.abs(ly) <= l.h / 2 + 2;
  });
}
svgEl.addEventListener("pointerdown", (e) => {
  if (e.button !== 0 || editing) return;
  const p = cardPt(e);
  let l = layerFromEvent(e);
  /* Alt + clic = sélectionner le calque juste en dessous (traverser les couches) */
  if (e.altKey) {
    const stack = layersAt(p);
    const cur = sel.length === 1 ? stack.findIndex((x) => x.id === sel[0]) : -1;
    l = stack[(cur + 1) % Math.max(stack.length, 1)] || null;
    if (l) { e.preventDefault(); select([l.id]); }
    return;
  }
  /* rien de déverrouillé ici : on sélectionne quand même le calque verrouillé le plus haut (pour le déverrouiller) */
  if (!l) {
    l = layersAt(p)[0] || null;
    if (!l) { select([]); return; }
    e.preventDefault();
    select([l.id]);
    return;
  }
  e.preventDefault();
  if (e.shiftKey) { select([l.id], true); return; }
  if (!sel.includes(l.id)) select([l.id]);
  const movers = selLayers().filter((x) => !x.locked);
  const starts = movers.map((x) => ({ x: x.x, y: x.y, w: x.w, h: x.h }));
  startDrag(e, (dx, dy, ev) => {
    const s = snapMove(starts, dx, dy, ev.shiftKey);
    movers.forEach((m, i) => { m.x = r2(starts[i].x + s.dx); m.y = r2(starts[i].y + s.dy); });
    renderCanvas();
    clearGuides();
    s.guides.forEach(([k, v]) => showGuide(k, v));
    syncGeomFields();
  }, (moved) => { if (moved) { commit(); renderInspector(); } });
});
stage.addEventListener("pointerdown", (e) => {
  if (e.target === stage || e.target === wrap) select([]);
});

/* poignées : redimensionner / tourner */
overlay.addEventListener("pointerdown", (e) => {
  const h = e.target.closest(".h");
  if (!h) return;
  e.preventDefault();
  e.stopPropagation();
  const l = selLayers()[0];
  if (!l) return;
  const k = h.dataset.h;
  const s0 = JSON.parse(JSON.stringify(l));
  const cx = s0.x + s0.w / 2, cy = s0.y + s0.h / 2;
  if (k === "rot") {
    startDrag(e, (dx, dy, ev) => {
      const p = cardPt(ev);
      let a = (Math.atan2(p.y - cy, p.x - cx) * 180) / Math.PI + 90;
      if (ev.shiftKey) a = Math.round(a / 15) * 15;
      a = ((a + 540) % 360) - 180;
      l.rot = Math.abs(a) < 1.5 ? 0 : r2(a);
      renderCanvas();
      syncGeomFields();
    }, (m) => m && commit());
    return;
  }
  const uniform = ["text", "attack", "hp", "badge"].includes(l.type) && k.length === 2;
  const rad = (-(s0.rot || 0) * Math.PI) / 180;
  startDrag(e, (dx, dy, ev) => {
    /* delta dans le repère du calque (tient compte de la rotation) */
    const lx = dx * Math.cos(rad) - dy * Math.sin(rad);
    const ly = dx * Math.sin(rad) + dy * Math.cos(rad);
    let nx = s0.x, ny = s0.y, nw = s0.w, nh = s0.h;
    if (k.includes("e")) nw = s0.w + lx;
    if (k.includes("w")) { nw = s0.w - lx; nx = s0.x + lx; }
    if (k.includes("s")) nh = s0.h + ly;
    if (k.includes("n")) { nh = s0.h - ly; ny = s0.y + ly; }
    if (uniform || (ev.shiftKey && k.length === 2)) {
      const f = Math.max(nw / s0.w, nh / s0.h);
      nw = s0.w * f; nh = s0.h * f;
      if (k.includes("w")) nx = s0.x + s0.w - nw;
      if (k.includes("n")) ny = s0.y + s0.h - nh;
    }
    nw = Math.max(6, nw); nh = Math.max(3, nh);
    applyResize(l, s0, k, nx, ny, nw, nh, uniform);
    renderCanvas();
    syncGeomFields();
  }, (m) => { if (m) { commit(); renderInspector(); } });
});
function applyResize(l, s0, k, nx, ny, nw, nh, uniform) {
  const f = nw / s0.w;
  if (l.type === "text") {
    if (uniform) { l.size = r2(s0.size * f); l.x = r2(nx); l.y = r2(ny); if (s0.wrap) l.w = r2(nw); }
    else if (k === "e" || k === "w") { l.wrap = true; l.w = r2(nw); l.x = r2(nx); }
    return;
  }
  if (l.type === "attack") {
    if (uniform) {
      for (const p of ["size", "iconSize", "iconCx", "nameX"]) l[p] = r2(s0[p] * f);
      l.w = r2(nw); l.h = r2(s0.h * f); l.x = r2(nx); l.y = r2(ny);
    } else if (k === "e" || k === "w") { l.w = r2(nw); l.x = r2(nx); }
    return;
  }
  if (l.type === "hp" || l.type === "badge") {
    const ff = (k === "n" || k === "s") ? nh / s0.h : f;
    l.size = r2(s0.size * ff); l.h = r2(s0.h * ff); l.w = r2(s0.w * ff);
    l.x = r2(k.includes("w") ? s0.x + s0.w - l.w : nx); l.y = r2(k.includes("n") ? s0.y + s0.h - l.h : ny);
    return;
  }
  if (l.type === "token") {
    const d = Math.max(nw, nh);
    l.x = r2(k.includes("w") ? s0.x + s0.w - d : nx); l.y = r2(k.includes("n") ? s0.y + s0.h - d : ny); l.w = l.h = r2(d);
    return;
  }
  l.x = r2(nx); l.y = r2(ny); l.w = r2(nw); l.h = r2(nh);
}

/* survol */
svgEl.addEventListener("pointermove", (e) => {
  overlay.querySelectorAll(".hoverbox").forEach((x) => x.remove());
  const l = layerFromEvent(e);
  if (!l || sel.includes(l.id) || e.buttons) return;
  const b = document.createElement("div");
  b.className = "hoverbox";
  boxStyle(b, l);
  overlay.appendChild(b);
});
svgEl.addEventListener("pointerleave", () => overlay.querySelectorAll(".hoverbox").forEach((x) => x.remove()));

/* ================= édition de texte en place (double-clic) ================= */
svgEl.addEventListener("dblclick", (e) => {
  const l = layerFromEvent(e);
  if (!l || l.locked) return;
  if (l.type === "token") { pickFile("image/*", async (f) => { l.iconSrc = await fileToDataURL(f, 400); l.icon = "custom"; render(); commit(); }); return; }
  if (l.type === "image" || l.type === "svg") { if (l.type === "image") pickImageFor(l); return; }
  let field = "text";
  if (l.type === "hp") field = "value";
  if (l.type === "attack" && l.dmg) {
    const p = cardPt(e);
    if (p.x - l.x > l.w - textW(l.dmg, l.font, l.size, 800, true) - 16) field = "dmg";
  }
  if (!["text", "attack", "hp", "badge"].includes(l.type)) return;
  startInlineEdit(l, field);
});
function startInlineEdit(l, field) {
  if (editing) return;
  const ta = document.createElement("textarea");
  ta.className = "inline-edit";
  ta.value = l[field] ?? "";
  ta.spellcheck = false;
  let bx = l.x, by = l.y, bw = l.w, bh = l.h, size = l.size, weight = l.weight || 800, italic = l.type !== "text" || l.italic;
  if (l.type === "attack") {
    if (field === "dmg") { bw = Math.max(80, textW(l.dmg, l.font, l.size, 800, true) + 30); bx = l.x + l.w - bw; }
    else { bx = l.x + l.nameX - 4; bw = l.w - l.nameX - 70; }
  }
  if (l.type === "badge") weight = 900;
  if (l.type === "hp" && hpIcon(l)) { const ic = hpIcon(l); bw = l.w - ic.d - ic.gap; by = l.y + (l.h - l.size * 1.2) / 2; bh = l.size * 1.2; }
  Object.assign(ta.style, {
    left: bx * zoom + "px", top: by * zoom + "px", width: Math.max(bw, 60) * zoom + "px", height: Math.max(bh, size * 1.3) * zoom + "px",
    font: `${italic ? "italic " : ""}${weight} ${size * zoom}px/${(l.lh || 1.15)} "${l.font}"`,
    letterSpacing: (l.ls || 0) * zoom + "px", color: l.color || "#fff", textAlign: field === "dmg" || l.type === "hp" ? "right" : l.align || "left",
  });
  overlay.appendChild(ta);
  editing = { l, field, ta, before: ta.value };
  ta.focus();
  ta.select();
  const multi = l.type === "text";
  ta.addEventListener("input", () => { l[field] = ta.value; renderCanvas(); ta.style.height = Math.max(l.h, size * 1.3) * zoom + "px"; if (l.type === "text" && !l.wrap) ta.style.width = (l.w + size) * zoom + "px"; });
  ta.addEventListener("keydown", (ev) => {
    ev.stopPropagation();
    if (ev.key === "Escape") { l[field] = editing.before; endInlineEdit(); }
    if (ev.key === "Enter" && (!multi || !ev.shiftKey) && !(multi && ev.altKey)) { if (!multi || !ev.shiftKey) { ev.preventDefault(); endInlineEdit(); } }
  });
  ta.addEventListener("blur", () => endInlineEdit());
}
function endInlineEdit() {
  if (!editing) return;
  const { ta } = editing;
  editing = null;
  ta.remove();
  renderCanvas();
  renderInspector();
  renderLayersPanel();
  commit();
}

/* ================= panneau Calques ================= */
function renderLayersPanel() {
  const ul = $("#layerList");
  const n = project.layers.length;
  $("#layerCount").textContent = n;
  $("#layerCount2").textContent = n;
  ul.innerHTML = "";
  [...project.layers].reverse().forEach((l) => {
    const li = document.createElement("li");
    li.draggable = true;
    li.dataset.id = l.id;
    li.className = (sel.includes(l.id) ? "on " : "") + (l.hidden ? "hidden-l" : "");
    li.innerHTML = `<span class="ico">${TYPE_ICON[l.type] || "•"}</span><span class="nm">${esc(l.name || TYPE_LABEL[l.type])}</span>` +
      `<button class="lb ren" title="Renommer" aria-label="Renommer">✏</button>` +
      `<button class="lb pin ${l.plxLock ? "off" : (l.depth || 0) ? "act" : "zero"}" title="${l.plxLock ? "Parallaxe COUPÉE sur ce calque (clic = réactiver)" : "Parallaxe active sur ce calque" + ((l.depth || 0) ? " (profondeur " + l.depth + ")" : " — profondeur 0 : ne bouge pas (clic = lui donner une profondeur)") + ((l.depth || 0) ? " — clic = couper" : "")}" aria-label="Parallaxe du calque">🧿</button>` +
      `<button class="lb eye" title="Afficher / masquer" aria-label="Afficher ou masquer">${l.hidden ? "◌" : "👁"}</button>` +
      `<button class="lb lock ${l.locked ? "act" : ""}" title="${l.locked ? "Déverrouiller" : "Verrouiller"}" aria-label="Verrouiller">${l.locked ? "🔒" : "🔓"}</button>`;
    li.addEventListener("click", (e) => {
      if (e.target.closest(".ren")) { renameLayer(l.id); return; }
      if (e.target.closest(".pin")) {
        if (!l.plxLock && !(l.depth || 0)) { l.depth = defaultDepth(l); renderCanvas(); renderLayersPanel(); renderInspector(); commit(); toast("🧿 Profondeur " + l.depth + " donnée à ce calque — règle-la dans le panneau de droite"); return; }
        l.plxLock = !l.plxLock;
        renderCanvas(); renderLayersPanel(); renderInspector(); commit();
        toast(l.plxLock ? "🧿 Parallaxe coupée sur ce calque (il reste fixe)" : "🧿 Parallaxe réactivée — profondeur " + (l.depth || 0));
        return;
      }
      if (e.target.closest(".eye")) { l.hidden = !l.hidden; renderCanvas(); renderLayersPanel(); commit(); return; }
      if (e.target.closest(".lock")) { l.locked = !l.locked; renderCanvas(); renderLayersPanel(); renderInspector(); commit(); return; }
      if (e.target.tagName === "INPUT") return;
      select([l.id], e.shiftKey);
    });
    li.addEventListener("dragstart", (e) => { e.dataTransfer.setData("text/plain", l.id); e.dataTransfer.effectAllowed = "move"; });
    li.addEventListener("dragover", (e) => {
      e.preventDefault();
      const r = li.getBoundingClientRect();
      li.classList.toggle("drop-before", e.clientY < r.top + r.height / 2);
      li.classList.toggle("drop-after", e.clientY >= r.top + r.height / 2);
    });
    li.addEventListener("dragleave", () => li.classList.remove("drop-before", "drop-after"));
    li.addEventListener("drop", (e) => {
      e.preventDefault();
      const id = e.dataTransfer.getData("text/plain");
      const before = li.classList.contains("drop-before");
      li.classList.remove("drop-before", "drop-after");
      if (!id || id === l.id) return;
      const moving = byId(id);
      project.layers = project.layers.filter((x) => x.id !== id);
      let idx = project.layers.findIndex((x) => x.id === l.id);
      /* liste affichée inversée : "avant" visuel = au-dessus = index + 1 */
      project.layers.splice(before ? idx + 1 : idx, 0, moving);
      render();
      commit();
    });
    ul.appendChild(li);
  });
}

/* renommer : bouton ✏, double-clic sur la ligne (délégué : la liste est redessinée au 1er clic), F2, ou champ de l'inspecteur */
function renameLayer(id) {
  const li = $(`#layerList li[data-id="${id}"]`);
  const l = byId(id);
  if (!li || !l) return;
  const nm = li.querySelector(".nm");
  if (nm.querySelector("input")) return;
  li.draggable = false;
  nm.innerHTML = `<input value="${esc(l.name || "")}" aria-label="Nom du calque" />`;
  const inp = nm.querySelector("input");
  inp.focus();
  inp.select();
  let done = false;
  const finish = (save) => {
    if (done) return;
    done = true;
    if (save) l.name = inp.value.trim() || l.name;
    renderLayersPanel();
    renderInspector();
    if (save) commit();
  };
  inp.addEventListener("keydown", (ev) => { ev.stopPropagation(); if (ev.key === "Enter") finish(true); if (ev.key === "Escape") finish(false); });
  inp.addEventListener("blur", () => finish(true));
  inp.addEventListener("pointerdown", (ev) => ev.stopPropagation());
  inp.addEventListener("click", (ev) => ev.stopPropagation());
}
$("#layerList").addEventListener("dblclick", (e) => {
  const li = e.target.closest("li[data-id]");
  if (!li || e.target.closest(".lb") || e.target.tagName === "INPUT") return;
  renameLayer(li.dataset.id);
});

/* ================= inspecteur ================= */
const ins = $("#inspector");
function h(html) { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstElementChild; }
function box(title, tag) {
  const b = h(`<div class="card-box"><div class="ins-head"><h3>${title}</h3>${tag ? `<span class="tag">${tag}</span>` : ""}</div></div>`);
  ins.appendChild(b);
  return b;
}
function onEdit(fn, heavy) { return (v) => { fn(v); heavy ? render() : renderCanvas(); commitSoon(); }; }
function fNum(parent, label, get, set, step = 1, cls) {
  const el = h(`<label class="num ${cls || ""}"><i>${label}</i><input type="number" step="${step}" /></label>`);
  const inp = el.querySelector("input");
  inp.value = r2(get());
  inp.dataset.geom = label;
  inp.addEventListener("input", () => { if (inp.value !== "") onEdit(set)(parseFloat(inp.value)); });
  /* glisser sur l'étiquette = régler (façon Figma) */
  el.querySelector("i").addEventListener("pointerdown", (e) => {
    e.preventDefault();
    const v0 = get(), x0 = e.clientX;
    const mv = (ev) => { const v = r2(v0 + ((ev.clientX - x0) * step) / (ev.shiftKey ? 0.1 : 1)); set(v); inp.value = v; renderCanvas(); };
    const up = () => { window.removeEventListener("pointermove", mv); window.removeEventListener("pointerup", up); commit(); };
    window.addEventListener("pointermove", mv);
    window.addEventListener("pointerup", up);
  });
  el._get = get;
  parent.appendChild(el);
  return el;
}
function fText(parent, label, get, set, area) {
  const el = h(`<label class="f"><span>${label}</span>${area ? '<textarea class="in"></textarea>' : '<input class="in" />'}</label>`);
  const inp = el.querySelector("input,textarea");
  inp.value = get() ?? "";
  inp.addEventListener("input", () => onEdit(set)(inp.value));
  inp.addEventListener("change", () => renderLayersPanel());
  parent.appendChild(el);
  return inp;
}
function fColor(parent, label, get, set) {
  const v = get() || "#ffffff";
  const isHex = /^#[0-9a-f]{6}$/i.test(v);
  const el = h(`<div class="f">${label ? `<span>${label}</span>` : ""}<label class="colorf"><input type="color" value="${isHex ? v : "#ffffff"}" /><input type="text" value="${esc(v)}" spellcheck="false" /></label></div>`);
  const [c, t] = el.querySelectorAll("input");
  c.addEventListener("input", () => { t.value = c.value; onEdit(set)(c.value); });
  t.addEventListener("change", () => { if (/^#[0-9a-f]{6}$/i.test(t.value)) c.value = t.value; onEdit(set)(t.value); });
  parent.appendChild(el);
}
function fRange(parent, label, get, set, min, max, step, fmt = (v) => v) {
  const el = h(`<div class="rng"><div class="top"><span>${label}</span><b></b></div><input type="range" min="${min}" max="${max}" step="${step}" /></div>`);
  const inp = el.querySelector("input"), out = el.querySelector("b");
  inp.value = get();
  out.textContent = fmt(get());
  inp.addEventListener("input", () => { out.textContent = fmt(+inp.value); onEdit(set)(+inp.value); });
  parent.appendChild(el);
}
function fToggle(parent, label, get, set, heavy) {
  const el = h(`<div class="tog"><span>${label}</span><label class="switch"><input type="checkbox" /><span></span></label></div>`);
  const inp = el.querySelector("input");
  inp.checked = !!get();
  inp.addEventListener("change", () => onEdit(set, heavy)(inp.checked));
  parent.appendChild(el);
}
function fSelect(parent, label, opts, get, set, heavy) {
  const el = h(`<label class="f">${label ? `<span>${label}</span>` : ""}<select class="sel"></select></label>`);
  const s = el.querySelector("select");
  for (const o of opts) { const [v, t] = Array.isArray(o) ? o : [o, o]; s.add(new Option(t, v)); }
  s.value = get();
  s.addEventListener("change", () => onEdit(set, heavy)(s.value));
  parent.appendChild(el);
  return s;
}
function row(parent, cls = "grid2") { const r = h(`<div class="${cls}"></div>`); parent.appendChild(r); return r; }
function fontField(parent, l) {
  fSelect(parent, "", FONTS, () => l.font, (v) => { l.font = v; document.fonts.load(fontStr(v, 40, l.weight || 800, l.italic)).then(() => renderCanvas()); });
}
function iconChooser(b, l) {
  b.appendChild(h(`<span class="lab">Icône</span>`));
  const gr = h(`<div class="glyphs"></div>`);
  const opts = [["inf", "∞"], ["logo", "logo"], ["bolt", "⚡"], ["heart", "♥"], ["star", "★"], ["diamond", "◆"], ["custom", "🖼"], ["none", "∅"]];
  for (const [k, t] of opts) {
    const gb = h(`<button class="${(l.icon || "none") === k ? "on" : ""}" title="${k === "custom" ? "Importer une image" : k === "none" ? "Sans icône" : k === "logo" ? "Logo du projet" : t}">${k === "logo" ? `<img src="${esc(logoUrl())}" alt="logo">` : t}</button>`);
    gb.onclick = () => {
      if (k === "custom") {
        pickFile("image/*", async (f) => { l.iconSrc = await fileToDataURL(f, 400); l.icon = "custom"; render(); commit(); });
        return;
      }
      l.icon = k;
      render();
      commit();
    };
    gr.appendChild(gb);
  }
  b.appendChild(gr);
  if (l.icon && l.icon !== "none") {
    const r = row(b);
    if (l.icon !== "logo" && l.icon !== "custom") fColor(r, "Symbole", () => l.iconColor || "#45e3c6", (v) => (l.iconColor = v));
    fColor(r, "Anneau", () => l.iconRing || "#e8eef8", (v) => (l.iconRing = v));
  }
  b.appendChild(h(`<p class="hint">Le logo = celui du projet (Image Lab → « Logo : importer »). 🖼 = n'importe quelle image, recadrée en rond.</p>`));
}
function blendField(b, l) {
  fSelect(b, "Fusion", [["normal", "Normale"], ["screen", "Écran — le noir devient transparent"], ["multiply", "Produit — le blanc devient transparent"], ["lighten", "Éclaircir"], ["overlay", "Incrustation"]], () => l.blend || "normal", (v) => (l.blend = v));
}
function syncGeomFields() {
  const l = selLayers()[0];
  if (!l) return;
  const map = { X: l.x, Y: l.y, L: l.w, H: l.h, "°": l.rot || 0, Aa: l.size };
  ins.querySelectorAll("input[data-geom]").forEach((i) => { const k = i.dataset.geom; if (k in map && document.activeElement !== i) i.value = r2(map[k]); });
}

function renderInspector() {
  if (editing) return;
  ins.innerHTML = "";
  const ls = selLayers();
  if (ls.length === 0) return renderImageLab();
  if (ls.length > 1) return renderMulti(ls);
  const l = ls[0];
  const titles = { text: "PROPRIÉTÉS TEXTE", attack: "ATTAQUE", hp: "HP", badge: "BADGE DE RARETÉ", image: "IMAGE", rect: "FORME", ellipse: "FORME", rule: "FILET", svg: "MICROGRAPHIC", token: "ROND D'ICÔNE", video: "VIDÉO" };
  if ((l.type === "image" || l.type === "video") && !l.locked) eraserPanel(l);
  const b = box("✥ " + titles[l.type], l.locked ? "🔒 VERROUILLÉ" : TYPE_LABEL[l.type]);
  if (l.locked) {
    b.appendChild(h(`<p class="hint">Calque verrouillé : déverrouille-le pour le modifier.</p>`));
    const btn = h(`<button class="bigbtn">🔓 Déverrouiller</button>`);
    btn.onclick = () => toggleLock();
    b.appendChild(btn);
    if (l.type !== "image") return;
  }
  switch (l.type) {
    case "text": {
      fText(b, "Texte", () => l.text, (v) => (l.text = v), true);
      fontField(b, l);
      const r = row(b);
      fNum(r, "Aa", () => l.size, (v) => (l.size = Math.max(4, v)), 0.5);
      fNum(r, "↔", () => l.ls || 0, (v) => (l.ls = v), 0.1);
      const br = h(`<div class="btnrow"></div>`);
      b.appendChild(br);
      const wsel = h(`<select class="sel" style="width:auto;flex:1" title="Graisse">${[300, 400, 500, 600, 700, 800, 900].map((w) => `<option ${w === +l.weight ? "selected" : ""}>${w}</option>`).join("")}</select>`);
      wsel.onchange = () => onEdit(() => (l.weight = +wsel.value))();
      br.appendChild(wsel);
      const it = h(`<button class="tbtn ${l.italic ? "on" : ""}" title="Italique"><i>I</i></button>`);
      it.onclick = () => { l.italic = !l.italic; it.classList.toggle("on"); renderCanvas(); commitSoon(); };
      br.appendChild(it);
      for (const [a, ic] of [["left", "⇤"], ["center", "↔"], ["right", "⇥"]]) {
        const ab = h(`<button class="tbtn ${l.align === a ? "on" : ""}" title="Aligner">${ic}</button>`);
        ab.onclick = () => { l.align = a; renderInspector(); renderCanvas(); commitSoon(); };
        br.appendChild(ab);
      }
      fToggle(b, "Ajuster à la largeur (retour à la ligne)", () => l.wrap, (v) => (l.wrap = v), true);
      fRange(b, "Interligne", () => l.lh || 1.15, (v) => (l.lh = v), 0.7, 2.2, 0.05, (v) => v.toFixed(2) + "×");
      fColor(b, "Couleur", () => l.color, (v) => (l.color = v));
      fToggle(b, "Ombre portée", () => l.shadow, (v) => (l.shadow = v));
      break;
    }
    case "attack": {
      const r = row(b);
      const n1 = fText(r, "Nom de l'attaque", () => l.text, (v) => (l.text = v));
      fText(r, "Dégâts", () => l.dmg, (v) => (l.dmg = v));
      n1.closest(".f").style.margin = "0";
      b.appendChild(h(`<span class="lab">Coût en énergie</span>`));
      const cr = h(`<div class="btnrow"></div>`);
      for (let i = 0; i <= 5; i++) {
        const cb = h(`<button class="tbtn ${i === (l.cost | 0) ? "on" : ""}">${i}</button>`);
        cb.onclick = () => { l.cost = i; renderInspector(); renderCanvas(); commitSoon(); };
        cr.appendChild(cb);
      }
      b.appendChild(cr);
      b.appendChild(h(`<span class="lab">Symbole des jetons</span>`));
      const gr = h(`<div class="glyphs"></div>`);
      for (const g of Object.keys(GLYPHS)) {
        const gb = h(`<button class="${l.glyph === g ? "on" : ""}" title="${GLYPHS[g].label}">${g === "logo" ? `<img src="${esc(logoUrl())}" alt="logo">` : `<svg viewBox="0 0 100 100" width="16" height="16" color="#fff">${GLYPHS[g].svg}</svg>`}</button>`);
        gb.onclick = () => { l.glyph = g; renderInspector(); renderCanvas(); commitSoon(); };
        gr.appendChild(gb);
      }
      b.appendChild(gr);
      fontField(b, l);
      const r2_ = row(b);
      fNum(r2_, "Aa", () => l.size, (v) => (l.size = Math.max(6, v)), 0.5);
      fNum(r2_, "◯", () => l.iconSize, (v) => (l.iconSize = Math.max(8, v)), 0.5);
      const r3 = row(b);
      fNum(r3, "↦ nom", () => l.nameX, (v) => (l.nameX = v), 1);
      fNum(r3, "↦ jetons", () => l.iconCx, (v) => (l.iconCx = v), 1);
      const r4 = row(b);
      fColor(r4, "Texte", () => l.color, (v) => (l.color = v));
      fColor(r4, "Anneaux", () => l.ring, (v) => (l.ring = v));
      break;
    }
    case "hp": {
      const r = row(b);
      fText(r, "Étiquette", () => l.label, (v) => (l.label = v));
      fText(r, "Valeur", () => l.value, (v) => (l.value = v));
      fontField(b, l);
      fNum(row(b), "Aa", () => l.size, (v) => (l.size = Math.max(6, v)), 0.5);
      fColor(b, "Couleur du texte", () => l.color, (v) => (l.color = v));
      b.appendChild(h(`<p class="hint">Le rond d'icône à côté est un calque séparé : clique dessus pour le changer.</p>`));
      break;
    }
    case "video": {
      const r = h(`<div class="btnrow"></div>`);
      const pl = h(`<button class="tbtn" style="flex:1">${l.paused ? "▶ Lire" : "⏸ Pause"}</button>`);
      pl.onclick = () => { l.paused = !l.paused; renderCanvas(); renderInspector(); commit(); };
      const rw = h(`<button class="tbtn" style="flex:1">⏮ Début</button>`);
      rw.onclick = () => { const v = videoEls.get(l.id); if (v) { v.currentTime = 0; if (!l.paused) v.play().catch(() => {}); } };
      const rp = h(`<button class="tbtn" style="flex:1">↺ Remplacer</button>`);
      rp.onclick = () => pickFile("video/*", async (f) => { l.videoId = await storeVideo(f); renderCanvas(); commit(); });
      r.append(pl, rw, rp);
      b.appendChild(r);
      fSelect(b, "Remplissage", [["cover", "Remplir (recadré)"], ["contain", "Tout voir"], ["stretch", "Étirer"]], () => l.fit || "cover", (v) => (l.fit = v));
      const r2b = row(b);
      fSelect(r2b, "Ancrage X", [["xMin", "Gauche"], ["xMid", "Centre"], ["xMax", "Droite"]], () => l.alignX || "xMid", (v) => (l.alignX = v));
      fSelect(r2b, "Ancrage Y", [["YMin", "Haut"], ["YMid", "Milieu"], ["YMax", "Bas"]], () => l.alignY || "YMid", (v) => (l.alignY = v));
      blendField(b, l);
      fToggle(b, "Lecture en boucle", () => l.loop !== false, (v) => (l.loop = v));
      fRange(b, "Vitesse", () => l.speed || 1, (v) => (l.speed = v), 0.25, 3, 0.05, (v) => v.toFixed(2) + "×");
      b.appendChild(h(`<p class="hint">Vidéo muette, en boucle. Formats conseillés : MP4 (H.264) ou WebM — un WebM avec transparence garde la transparence. L'export PNG fige l'image en cours ; « ✨ Voir en holo » garde la vidéo animée.</p>`));
      break;
    }
    case "token": {
      iconChooser(b, l);
      b.appendChild(h(`<p class="hint">Double-clic sur le rond = importer une image directement.</p>`));
      break;
    }
    case "badge": {
      fSelect(b, "Style", [["emblem", "Emblème illustré"], ["plaque", "Plaque gravée"], ["classic", "Classique (texte + lauriers)"]], () => l.look || "classic", (v) => {
        const cx = l.x + l.w / 2, cy = l.y + l.h / 2;
        l.look = v;
        if (v === "emblem") Object.assign(l, EMBLEM_BOX(cx, cy));
        else if (v === "plaque") { Object.assign(l, PLAQUE_BOX(cx, cy)); if (!PLAQUES.includes(l.text)) l.text = "SAR"; }
        else Object.assign(l, { w: 149, h: 52, x: cx - 74.5, y: cy - 26 });
      }, true);
      if (l.look === "emblem" || l.look === "plaque") {
        const pl = l.look === "plaque";
        const g = h(`<div class="rar-grid${pl ? " wide" : ""}"></div>`);
        for (const r of pl ? PLAQUES : RARITIES) {
          const bt = h(`<button class="${l.text === r ? "on" : ""}" title="${r}"><img src="${pl ? plaqueUrl(r) : rarityUrl(r)}" alt="${r}"><span>${r}</span></button>`);
          bt.onclick = () => { l.text = r; l.name = "Rareté " + r; renderInspector(); renderCanvas(); renderLayersPanel(); commitSoon(); };
          g.appendChild(bt);
        }
        b.appendChild(g);
        fRange(b, "Teinte", () => +l.hue || 0, (v) => (l.hue = v), -180, 180, 1, (v) => (v > 0 ? "+" : "") + v + "°");
        fRange(b, "Saturation", () => (l.sat == null ? 100 : l.sat), (v) => (l.sat = v), 0, 200, 1, (v) => v + " %");
        fRange(b, "Luminosité", () => (l.lum == null ? 100 : l.lum), (v) => (l.lum = v), 40, 160, 1, (v) => v + " %");
        const rs = h(`<button class="bigbtn">↺ Couleurs d'origine</button>`);
        rs.onclick = () => { l.hue = 0; l.sat = 100; l.lum = 100; renderInspector(); renderCanvas(); commitSoon(); };
        b.appendChild(rs);
        break;
      }
      fText(b, "Rareté", () => l.text, (v) => (l.text = v));
      fSelect(b, "", RARITIES.map((x) => [x, "Préréglage : " + x]), () => l.text, (v) => (l.text = v), true);
      fontField(b, l);
      fNum(row(b), "Aa", () => l.size, (v) => { const f = v / l.size; l.size = Math.max(6, v); l.h *= f; }, 0.5);
      const r = row(b);
      fColor(r, "Couleur", () => l.color, (v) => (l.color = v));
      fColor(r, "Lauriers", () => l.laurelColor, (v) => (l.laurelColor = v));
      fToggle(b, "Lauriers", () => l.laurels, (v) => (l.laurels = v));
      break;
    }
    case "image": {
      if (!l.locked) {
        const up = h(`<button class="bigbtn">↑ Remplacer l'image</button>`);
        up.onclick = () => pickImageFor(l);
        b.appendChild(up);
      }
      fSelect(b, "Remplissage", [["cover", "Remplir (recadré)"], ["contain", "Tout voir"], ["stretch", "Étirer"]], () => l.fit || "cover", (v) => (l.fit = v));
      const r = row(b);
      fSelect(r, "Ancrage X", [["xMin", "Gauche"], ["xMid", "Centre"], ["xMax", "Droite"]], () => l.alignX || "xMid", (v) => (l.alignX = v));
      fSelect(r, "Ancrage Y", [["YMin", "Haut"], ["YMid", "Milieu"], ["YMax", "Bas"]], () => l.alignY || "YMid", (v) => (l.alignY = v));
      blendField(b, l);
      fToggle(b, "Teinter en blanc (logo)", () => l.white, (v) => (l.white = v));
      if (!l.white) {
        l.fx = l.fx || { gray: 0, contrast: 1, bright: 1, sat: 1 };
        fToggle(b, "Noir & blanc", () => l.fx.gray >= 1, (v) => (l.fx.gray = v ? 1 : 0));
        fRange(b, "Contraste", () => l.fx.contrast, (v) => (l.fx.contrast = v), 0.5, 2, 0.01, (v) => Math.round(v * 100) + "%");
        fRange(b, "Luminosité", () => l.fx.bright, (v) => (l.fx.bright = v), 0.4, 1.8, 0.01, (v) => Math.round(v * 100) + "%");
        fRange(b, "Saturation", () => l.fx.sat, (v) => (l.fx.sat = v), 0, 2.5, 0.01, (v) => Math.round(v * 100) + "%");
      }
      if (l.locked) return;
      break;
    }
    case "rect":
    case "ellipse": {
      fToggle(b, "Dégradé", () => !!l.fill2, (v) => (l.fill2 = v ? l.fill2 || "#08122b" : null), true);
      const r = row(b);
      fColor(r, l.fill2 ? "Couleur 1" : "Remplissage", () => l.fill, (v) => (l.fill = v));
      if (l.fill2) fColor(r, "Couleur 2", () => l.fill2, (v) => (l.fill2 = v));
      if (l.fill2) fRange(b, "Angle", () => l.angle ?? 180, (v) => (l.angle = v), 0, 360, 1, (v) => v + "°");
      if (l.type === "rect") fRange(b, "Arrondi", () => l.radius || 0, (v) => (l.radius = v), 0, 200, 1, (v) => v + "px");
      const r2b = row(b);
      fColor(r2b, "Contour", () => l.stroke, (v) => (l.stroke = v));
      fNum(r2b, "ép.", () => l.strokeW || 0, (v) => (l.strokeW = Math.max(0, v)), 0.5).style.alignSelf = "end";
      break;
    }
    case "rule":
      fColor(b, "Couleur", () => l.color, (v) => (l.color = v));
      fRange(b, "Épaisseur", () => l.h, (v) => (l.h = v), 1, 12, 0.5, (v) => v + "px");
      break;
    case "svg": {
      fColor(b, "Couleur", () => l.color, (v) => (l.color = v));
      const up = h(`<button class="bigbtn">⟨/⟩ Remplacer par mon SVG</button>`);
      up.onclick = () => { pendingSvgTarget = l; $("#svgFile").click(); };
      b.appendChild(up);
      break;
    }
  }
  /* géométrie + actions communes */
  const nmBox = box("✏ NOM DU CALQUE");
  fText(nmBox, "", () => l.name, (v) => (l.name = v));
  nmBox.querySelector("input").addEventListener("input", () => renderLayersPanel());
  const g = box("⌗ POSITION", "PX");
  const r1 = row(g);
  fNum(r1, "X", () => l.x, (v) => (l.x = v));
  fNum(r1, "Y", () => l.y, (v) => (l.y = v));
  const r2r = row(g);
  fNum(r2r, "L", () => l.w, (v) => { if (l.type === "text") { l.wrap = true; } l.w = Math.max(4, v); });
  fNum(r2r, "H", () => l.h, (v) => (l.h = Math.max(2, v)));
  const r3 = row(g);
  fNum(r3, "°", () => l.rot || 0, (v) => (l.rot = v));
  fNum(r3, "%", () => Math.round(l.opacity * 100), (v) => (l.opacity = clamp(v / 100, 0, 1)));
  g.appendChild(h(`<span class="lab">Aligner sur la carte</span>`));
  const al = h(`<div class="btnrow"></div>`);
  for (const [k, ic] of [["l", "⇤"], ["cx", "↔"], ["r", "⇥"], ["t", "⤒"], ["cy", "↕"], ["b", "⤓"]]) {
    const btn = h(`<button class="tbtn">${ic}</button>`);
    btn.onclick = () => { alignTo([l], k, { x: 0, y: 0, w: CARD_W, h: CARD_H }); };
    al.appendChild(btn);
  }
  g.appendChild(al);
  fRange(g, "Opacité", () => l.opacity, (v) => (l.opacity = v), 0, 1, 0.01, (v) => Math.round(v * 100) + "%");
  if (["image", "svg", "rect", "ellipse", "video"].includes(l.type) && !["frame", "bg"].includes(l.role)) {
    fToggle(g, "Déborder de la carte (pop-out)", () => l.bleed, (v) => (l.bleed = v), true);
    const po = h(`<button class="bigbtn" style="background:#2a2c45;color:var(--text)">${l.bleed ? "↩ Remettre dans la carte" : "🪄 Pop-out : devant le cadre + déborde + profondeur +50"}</button>`);
    po.onclick = () => popOut(l, !l.bleed);
    g.appendChild(po);
  }
  const frameL = roleLayer("frame");
  if (frameL && !frameL.hidden && effDepth(l) > 0 && !l.bleed && project.layers.indexOf(l) < project.layers.indexOf(frameL)) {
    const w = h(`<div class="warn">⚠ Profondeur « avant » mais calque <b>sous le cadre</b> : en holo il restera derrière le bord de carte.<button class="tbtn">⤒ Passer devant le cadre</button></div>`);
    w.querySelector("button").onclick = () => {
      project.layers = project.layers.filter((x) => x !== l);
      project.layers.splice(project.layers.indexOf(frameL) + 1, 0, l);
      render();
      commit();
      toast("Calque passé devant le cadre ✓");
    };
    g.appendChild(w);
  }
  fToggle(g, "🧿 Effet parallaxe sur ce calque", () => !l.plxLock, (v) => { l.plxLock = !v; if (v && !(l.depth || 0)) l.depth = defaultDepth(l); renderCanvas(); renderLayersPanel(); setTimeout(renderInspector, 0); });
  if (!l.plxLock && !(l.depth || 0)) {
    const w = h(`<div class="warn">⚠ Profondeur à <b>0</b> : la parallaxe est activée mais ce calque ne bouge pas.<button class="tbtn">Donner une profondeur ${defaultDepth(l) > 0 ? "avant (+40)" : "arrière (−40)"}</button></div>`);
    w.querySelector("button").onclick = () => { l.depth = defaultDepth(l); renderCanvas(); renderLayersPanel(); renderInspector(); commit(); };
    g.appendChild(w);
  }
  if (!l.plxLock) fRange(g, "🧿 Profondeur parallaxe (← arrière · avant →)", () => l.depth || 0, (v) => { const was = Math.sign(l.depth || 0); l.depth = v; if (was !== Math.sign(v)) { setTimeout(renderInspector, 0); renderLayersPanel(); } }, -100, 100, 1, (v) => (v === 0 ? "fixe" : v > 0 ? "avant +" + v : "arrière " + v));
  if (!l.plxLock && ["image", "svg", "video", "particles"].includes(l.type)) fRange(g, "🧿 Profondeur en bas", () => l.depth2 ?? l.depth ?? 0, (v) => { l.depth2 = v; renderCanvas(); }, -100, 100, 1, (v) => (v === 0 ? "fixe" : v > 0 ? "avant +" + v : "arrière " + v));
  g.appendChild(actionsRow());
}
function actionsRow() {
  const a = h(`<div class="actions">
    <button data-a="back" title="Descendre (Ctrl+[)">⤓</button>
    <button data-a="front" title="Monter (Ctrl+])">⤒</button>
    <button data-a="dup" title="Dupliquer (Ctrl+D)">⧉</button>
    <button data-a="lock" title="Verrouiller">🔒</button>
    <button data-a="del" class="danger" title="Supprimer (Suppr)">🗑</button></div>`);
  a.onclick = (e) => {
    const k = e.target.closest("button")?.dataset.a;
    if (k === "back") arrange(-1);
    if (k === "front") arrange(1);
    if (k === "dup") duplicate();
    if (k === "lock") toggleLock();
    if (k === "del") removeSel();
  };
  return a;
}
function renderMulti(ls) {
  const b = box(`✥ ${ls.length} CALQUES`, "SÉLECTION");
  b.appendChild(h(`<span class="lab">Aligner entre eux</span>`));
  const al = h(`<div class="btnrow"></div>`);
  const bb = bbox(ls);
  for (const [k, ic] of [["l", "⇤"], ["cx", "↔"], ["r", "⇥"], ["t", "⤒"], ["cy", "↕"], ["b", "⤓"]]) {
    const btn = h(`<button class="tbtn">${ic}</button>`);
    btn.onclick = () => alignTo(selLayers(), k, bbox(selLayers()));
    al.appendChild(btn);
  }
  b.appendChild(al);
  b.appendChild(h(`<p class="hint">Glisse pour les déplacer ensemble. Shift + clic pour ajouter / retirer.</p>`));
  b.appendChild(actionsRow());
  void bb;
}
function bbox(ls) {
  const x = Math.min(...ls.map((l) => l.x)), y = Math.min(...ls.map((l) => l.y));
  return { x, y, w: Math.max(...ls.map((l) => l.x + l.w)) - x, h: Math.max(...ls.map((l) => l.y + l.h)) - y };
}
function alignTo(ls, k, r) {
  for (const l of ls) {
    if (l.locked) continue;
    if (k === "l") l.x = r.x;
    if (k === "cx") l.x = r2(r.x + r.w / 2 - l.w / 2);
    if (k === "r") l.x = r2(r.x + r.w - l.w);
    if (k === "t") l.y = r.y;
    if (k === "cy") l.y = r2(r.y + r.h / 2 - l.h / 2);
    if (k === "b") l.y = r2(r.y + r.h - l.h);
  }
  renderCanvas();
  syncGeomFields();
  commit();
}

/* ---------- Image Lab (rien de sélectionné) ---------- */
function roleLayer(role) { return project.layers.find((l) => l.role === role); }
function renderImageLab() {
  const art = roleLayer("art");
  const b = box("✺ IMAGE LAB", "ILLUSTRATION");
  const up = h(`<button class="bigbtn">↑ Importer une illustration</button>`);
  up.onclick = () => (art ? pickImageFor(art, true) : addImage());
  b.appendChild(up);
  const imgs = [{ src: ASSETS.art, name: "Défaut" }, { src: ASSETS.ref, name: "Carte ALI" }, ...(project.uploads || [])];
  const grid = h(`<div class="lab-grid"></div>`);
  imgs.forEach((im) => {
    const bt = h(`<button title="${esc(im.name)}"><span>${esc(im.name)}</span></button>`);
    bt.style.backgroundImage = `url("${im.src}")`;
    bt.onclick = () => { if (art) { setArt(art, im.src); } };
    grid.appendChild(bt);
  });
  b.appendChild(grid);
  const sp = h(`<div class="split"><span>${imgs.length} IMAGES</span><span><button class="linkbtn" id="logoUp">Logo : importer</button>${project.logo ? ' · <button class="linkbtn" id="logoReset">réinitialiser</button>' : ""}</span></div>`);
  b.appendChild(sp);
  sp.querySelector("#logoUp").onclick = () => pickFile("image/*", async (f) => { project.logo = await fileToDataURL(f, 800); render(); commit(); toast("Logo remplacé partout (en-tête + jetons d'attaque)"); });
  const lr = sp.querySelector("#logoReset");
  if (lr) lr.onclick = () => { project.logo = null; render(); commit(); };

  const px = box("🧿 PARALLAXE", depthGroups().filter((g) => g.depth).length + " PLANS");
  fToggle(px, "Aperçu parallaxe (bouge la souris sur la carte)", () => plxPreview, (v) => setPlxPreview(v));
  const imp = h(`<button class="bigbtn">↑ Importer des calques parallaxe…</button>`);
  imp.onclick = importParallaxLayers;
  px.appendChild(imp);
  const part = h(`<button class="bigbtn">✦ Ajouter des particules de profondeur</button>`);
  part.onclick = () => { addLayer({ type: "particles", name: "✦ Particules", x: 0, y: 0, w: CARD_W, h: CARD_H, depth: 18, depth2: -8, count: 850, opacity: 0.55 }, false); toast("Particules ajoutées — visibles dans la vue holo"); };
  px.appendChild(part);
  const spread = h(`<button class="bigbtn" style="background:#2a2c45;color:var(--text)">⇅ Répartir les profondeurs (ordre des calques)</button>`);
  spread.onclick = () => { spreadDepths(); render(); commit(); toast("Profondeurs réparties : bas de pile = arrière, haut = avant"); };
  px.appendChild(spread);
  fRange(px, "Intensité", () => project.plxAmount ?? 1, (v) => (project.plxAmount = v), 0, 2.5, 0.05, (v) => Math.round(v * 100) + "%");
  px.appendChild(h(`<p class="hint">3 plans : <b>derrière</b> le cadre = négatif (ciel, paysage) · <b>0 = fixe</b> avec le cadre (rocher, arbre de bord) · <b>devant</b> le cadre = positif (perso en pop-out, qui peut déborder de la carte). « Répartir » suit l'ordre des calques ; clique un calque pour régler sa profondeur ou le passer en 🪄 pop-out.</p>`));

  const f = box("◐ FINITION");
  if (art) {
    art.fx = art.fx || { gray: 0, contrast: 1, bright: 1, sat: 1 };
    fToggle(f, "Illustration noir & blanc", () => art.fx.gray >= 1, (v) => (art.fx.gray = v ? 1 : 0));
    fRange(f, "Contraste", () => art.fx.contrast, (v) => (art.fx.contrast = v), 0.5, 2, 0.01, (v) => Math.round(v * 100) + "%");
    fRange(f, "Saturation", () => art.fx.sat, (v) => (art.fx.sat = v), 0, 2.5, 0.01, (v) => Math.round(v * 100) + "%");
  }
  fRange(f, "Grain d'impression", () => project.finish.grain || 0, (v) => (project.finish.grain = v), 0, 0.6, 0.01, (v) => Math.round((v / 0.6) * 100) + "%");

  const s = box("⚙ RÉGLAGES CARTE");
  const frame = roleLayer("frame");
  fSelect(s, "Cadre", [["silver", "Argent Outcome"], ["none", "Aucun"], ["custom", "Importer un cadre PNG…"]],
    () => (!frame || frame.hidden ? "none" : frame.src === ASSETS.frame ? "silver" : "custom"),
    (v) => {
      if (!frame) return;
      if (v === "none") frame.hidden = true;
      if (v === "silver") { frame.hidden = false; frame.src = ASSETS.frame; }
      if (v === "custom") pickFile("image/png,image/webp", async (file) => { frame.hidden = false; frame.src = await fileToDataURL(file, 2200); render(); commit(); });
    }, true);
  const bg = roleLayer("bg");
  if (bg) {
    const r = row(s);
    fColor(r, "Fond haut", () => bg.fill, (v) => (bg.fill = v));
    fColor(r, "Fond bas", () => bg.fill2 || bg.fill, (v) => (bg.fill2 = v));
  }
  fToggle(s, "Afficher la grille", () => project.showGrid, (v) => { project.showGrid = v; drawOverlay(); });
  fToggle(s, "Aimanter à la grille", () => project.snapGrid, (v) => (project.snapGrid = v));
  s.appendChild(h(`<p class="hint">Astuce : clique sur un élément de la carte pour voir ses propriétés. Ctrl+Z annule tout.</p>`));
}

/* ================= fichiers & images ================= */
let pendingSvgTarget = null;
function pickFile(accept, cb) {
  const i = document.createElement("input");
  i.type = "file";
  i.accept = accept;
  i.onchange = () => i.files[0] && cb(i.files[0]);
  i.click();
}
function fileToDataURL(file, maxSide = 2000) {
  return new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onerror = rej;
    fr.onload = () => {
      if (!/^image\/(png|jpe?g|webp)/.test(file.type)) return res(fr.result);
      const im = new Image();
      im.onload = () => {
        const sc = Math.min(1, maxSide / Math.max(im.width, im.height));
        if (sc === 1 && file.size < 1.5e6) return res(fr.result);
        const c = document.createElement("canvas");
        c.width = Math.round(im.width * sc);
        c.height = Math.round(im.height * sc);
        c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
        res(c.toDataURL(file.type === "image/jpeg" ? "image/jpeg" : "image/webp", 0.92));
      };
      im.onerror = () => res(fr.result);
      im.src = fr.result;
    };
    fr.readAsDataURL(file);
  });
}
function setArt(l, src) {
  l.src = src;
  l.fit = "cover";
  l.x = 0; l.y = 0; l.w = CARD_W; l.h = CARD_H;
  const fade = roleLayer("fade");
  if (fade && src !== ASSETS.art) { fade.y = 600; fade.h = 438; fade.fill = "rgba(8,18,45,0)"; fade.fill2 = "rgba(8,18,45,.82)"; fade.stops = [0, 0.55]; }
  if (src === ASSETS.art) { l.h = 746; if (fade) { fade.y = 480; fade.h = 558; fade.fill = "rgba(12,27,61,0)"; fade.fill2 = "#0c1b3d"; fade.stops = [0, 0.32]; } }
  render();
  commit();
}
function pickImageFor(l, isArt) {
  pickFile("image/*", async (f) => {
    const src = await fileToDataURL(f);
    project.uploads = [{ src, name: f.name.replace(/\.[^.]+$/, "").slice(0, 14) }, ...(project.uploads || [])].slice(0, 6);
    if (isArt || l.role === "art") setArt(l, src);
    else { l.src = src; render(); commit(); }
  });
}
function addLayer(l, center = true) {
  const o = withDefaults(l);
  if (center) { autoSize(o); o.x = r2((CARD_W - o.w) / 2); o.y = r2((CARD_H - o.h) / 2); }
  /* inséré sous le cadre s'il s'agit d'une image, sinon tout devant */
  project.layers.push(o);
  sel = [o.id];
  render();
  commit();
  return o;
}
function addImage() {
  pickFile("image/*", async (f) => {
    const src = await fileToDataURL(f);
    const im = new Image();
    im.onload = () => {
      const w = 360, hh = (w * im.height) / im.width;
      addLayer({ type: "image", name: f.name.slice(0, 24), src, w, h: hh, fit: "contain", fx: { gray: 0, contrast: 1, bright: 1, sat: 1 } });
    };
    im.src = src;
  });
}
$("#svgFile").addEventListener("change", async (e) => {
  for (const f of e.target.files) {
    const txt = await f.text();
    const doc = new DOMParser().parseFromString(txt, "image/svg+xml");
    const root = doc.querySelector("svg");
    if (!root) continue;
    root.querySelectorAll("script,foreignObject").forEach((n) => n.remove());
    [...root.querySelectorAll("*")].forEach((n) => [...n.attributes].forEach((a) => { if (/^on/i.test(a.name)) n.removeAttribute(a.name); }));
    const vb = root.getAttribute("viewBox") || `0 0 ${parseFloat(root.getAttribute("width")) || 100} ${parseFloat(root.getAttribute("height")) || 100}`;
    const [, , vw, vh] = vb.split(/[\s,]+/).map(Number);
    if (pendingSvgTarget) {
      Object.assign(pendingSvgTarget, { svg: root.innerHTML, vb });
      pendingSvgTarget = null;
      render();
      commit();
    } else {
      const w = 160, hh = (w * vh) / vw || 160;
      addLayer({ type: "svg", name: f.name.replace(/\.svg$/i, "").slice(0, 24), svg: root.innerHTML, vb, w, h: hh, color: "#ffffff" });
    }
  }
  e.target.value = "";
});

/* ================= actions ================= */
function toggleLock() {
  const ls = selLayers();
  if (!ls.length) return;
  const lock = !ls.every((l) => l.locked);
  ls.forEach((l) => (l.locked = lock));
  render();
  commit();
  toast(lock ? "🔒 Verrouillé — il ne bougera plus (clic = le resélectionner)" : "🔓 Déverrouillé — tu peux le déplacer");
}
function removeSel() {
  const ls = selLayers().filter((l) => !l.locked);
  if (!ls.length) return;
  project.layers = project.layers.filter((l) => !ls.includes(l));
  sel = [];
  render();
  commit();
}
function duplicate(src = selLayers(), offset = 14) {
  const ids = [];
  for (const l of src) {
    const c = JSON.parse(JSON.stringify(l));
    c.id = uid();
    c.x += offset;
    c.y += offset;
    c.locked = false;
    c.name = (l.name || "") + " copie";
    project.layers.splice(project.layers.indexOf(l) + 1 + ids.length, 0, c);
    ids.push(c.id);
  }
  sel = ids;
  render();
  commit();
}
function arrange(dir) {
  const ls = selLayers();
  if (!ls.length) return;
  const arr = project.layers;
  const order = dir > 0 ? [...ls].sort((a, b) => arr.indexOf(b) - arr.indexOf(a)) : [...ls].sort((a, b) => arr.indexOf(a) - arr.indexOf(b));
  for (const l of order) {
    const i = arr.indexOf(l), j = clamp(i + dir, 0, arr.length - 1);
    if (i === j || ls.includes(arr[j])) continue;
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  render();
  commit();
}

/* ================= bibliothèque ================= */
let mgCat = "Tout";
function mgPreview(m) {
  if (m.kind === "frame") return `<img src="${m.src}" alt="" style="max-width:100%;max-height:100%;object-fit:contain">`;
  if (m.kind === "svg") return `<svg viewBox="${m.vb || "0 0 100 100"}" color="${m.color || "currentColor"}" preserveAspectRatio="xMidYMid meet">${mgMarkup(m.svg, "c")}</svg>`;
  const tmp = { project: null };
  void tmp;
  if (m.kind === "attack") {
    const l = withDefaults({ type: "attack", x: 0, y: 0, w: 300, h: 50, cost: m.props.cost, glyph: "logo", text: m.props.name, dmg: m.props.dmg, font: "Poppins", size: 30, color: "#fff", ring: "#e6eefb", iconSize: 36, iconCx: 46, nameX: 108 });
    return `<svg viewBox="-6 -6 312 62">${renderLayer(l, "c", [])}</svg>`;
  }
  if (m.kind === "badge" && m.props.look === "plaque") return `<img src="${plaqueUrl(m.props.text)}" alt="${m.props.text}" style="max-width:100%;max-height:100%;object-fit:contain">`;
  if (m.kind === "badge" && m.props.look === "emblem") return `<img src="${rarityUrl(m.props.text)}" alt="${m.props.text}" style="max-width:100%;max-height:100%;object-fit:contain">`;
  if (m.kind === "badge") {
    const l = withDefaults({ type: "badge", x: 0, y: 0, w: 149, h: 52, text: m.props.text, font: "Poppins", size: 33, color: "#fff", laurels: m.props.laurels !== false, laurelColor: "#efe3c8" });
    autoSize(l);
    return `<svg viewBox="${l.x - 4} -4 ${l.w + 8} 60">${renderLayer(l, "c", [])}</svg>`;
  }
  if (m.kind === "hp") return `<svg viewBox="0 0 200 60"><text x="196" y="46" text-anchor="end" font-family="Poppins" font-weight="800" font-style="italic" font-size="46" fill="#fff"><tspan font-size="18">HP</tspan><tspan dx="6">150</tspan></text></svg>`;
  if (m.kind === "token") { const l = withDefaults({ type: "token", x: 0, y: 0, w: 100, h: 100, icon: m.icon, iconColor: "#45e3c6" }); return `<svg viewBox="-4 -4 108 108">${renderLayer(l, "c", [])}</svg>`; }
  if (m.kind === "rule") return `<svg viewBox="0 0 200 60"><rect x="6" y="28" width="188" height="4" rx="2" fill="#e1ebff"/></svg>`;
  if (m.kind === "flavor") return `<svg viewBox="0 0 200 60"><text x="8" y="38" font-family="Poppins" font-style="italic" font-size="17" fill="#dde5f5">A calculated bet…</text></svg>`;
  if (m.kind === "text") return `<svg viewBox="0 0 100 100"><text x="50" y="60" text-anchor="middle" font-family="${esc(m.props.font || "Poppins")}" font-weight="${m.props.weight || 600}" font-size="${Math.min(30, 160 / Math.max(3, m.props.text.length))}" fill="currentColor">${esc(m.props.text)}</text></svg>`;
  return "";
}
function renderLibrary() {
  const cats = $("#mgCats");
  cats.innerHTML = "";
  for (const c of MG_CATS) {
    const b = h(`<button class="${c === mgCat ? "on" : ""}">${c}</button>`);
    b.onclick = () => { mgCat = c; renderLibrary(); };
    cats.appendChild(b);
  }
  const grid = $("#mgGrid");
  grid.innerHTML = "";
  const list = MICRO.filter((m) => mgCat === "Tout" || m.cat === mgCat);
  $("#mgCount").textContent = MICRO.length;
  for (const m of list) {
    const b = h(`<button class="mg" title="${esc(m.name)}"${m.wide ? " data-wide" : ""}>${mgPreview(m)}</button>`);
    b.onclick = () => addMicro(m);
    grid.appendChild(b);
  }
  const upl = h(`<button class="mg" title="Importer tes SVG"><svg viewBox="0 0 100 100"><path d="M50 70V30M32 46L50 28L68 46M26 76H74" fill="none" stroke="currentColor" stroke-width="6" stroke-linecap="round"/></svg><span class="lbl">Tes SVG</span></button>`);
  upl.onclick = () => { pendingSvgTarget = null; $("#svgFile").click(); };
  grid.appendChild(upl);
}
function nextAttackY() {
  const atks = project.layers.filter((l) => l.type === "attack");
  if (!atks.length) return 708;
  const last = atks.reduce((a, b) => (a.y > b.y ? a : b));
  return clamp(last.y + 72, 40, CARD_H - 120);
}
function addMicro(m) {
  if (m.kind === "frame") {
    /* remplace le cadre de la carte (ou l'ajoute au-dessus de l'illustration) */
    const f = project.layers.find((l) => l.role === "frame");
    if (f) { f.src = m.src; f.name = m.name; select([f.id]); renderCanvas(); renderLayersPanel(); commit(); return; }
    return addLayer({ type: "image", name: m.name, role: "frame", x: 0, y: 0, w: CARD_W, h: CARD_H, src: m.src, fit: "stretch", locked: true });
  }
  if (m.kind === "svg") return addLayer({ type: "svg", name: m.name, mg: m.id, svg: m.svg, vb: m.vb || "0 0 100 100", w: m.w || 70, h: m.h || 70, color: m.color || "#ffffff" });
  if (m.kind === "attack") {
    const y = nextAttackY();
    /* pousse vers le bas ce qui est sous la nouvelle attaque (filets, description) */
    for (const l of project.layers) if ((l.type === "text" || l.type === "rule") && l.y >= y - 10 && l.y < 935 && l.w < CARD_W - 10) l.y = r2(l.y + 72);
    return addLayer({ type: "attack", name: "Attaque", x: 60, y, w: 608.6, h: 50, cost: m.props.cost, glyph: "logo", text: m.props.name, dmg: m.props.dmg, font: "Poppins", size: 33.1, color: "#ffffff", ring: "#e6eefb", iconSize: 41, iconCx: 54.3, nameX: 147.7 }, false);
  }
  if (m.kind === "rule") return addLayer({ type: "rule", name: "Filet", x: 76.6, y: nextAttackY() - 12, w: 580, h: 3, color: "#e1ebff" }, false);
  if (m.kind === "badge" && m.props.look === "plaque") return addLayer(Object.assign({ type: "badge", name: "Rareté " + m.props.text, look: "plaque", text: m.props.text, font: "Poppins", size: 33, color: "#ffffff", laurels: false, laurelColor: "#efe3c8" }, PLAQUE_BOX()), false);
  if (m.kind === "badge" && m.props.look === "emblem") return addLayer(Object.assign({ type: "badge", name: "Rareté " + m.props.text, look: "emblem", text: m.props.text, font: "Poppins", size: 33, color: "#ffffff", laurels: false, laurelColor: "#efe3c8" }, EMBLEM_BOX()), false);
  if (m.kind === "badge") return addLayer({ type: "badge", name: "Rareté " + m.props.text, x: 566, y: 946, w: 149, h: 52, text: m.props.text, font: "Poppins", size: 33, color: "#ffffff", laurels: m.props.laurels !== false, laurelColor: "#efe3c8" }, false);
  if (m.kind === "hp") return addLayer({ type: "hp", name: "HP", x: 497, y: 36.5, w: 140, h: 50.4, label: "HP", value: "150", font: "Poppins", size: 50.4, color: "#ffffff", icon: "none" }, false);
  if (m.kind === "token") return addLayer({ type: "token", name: "Rond d'icône", x: 652.5, y: 30.2, w: 59, h: 59, icon: m.icon, iconColor: "#45e3c6" }, false);
  if (m.kind === "flavor") return addLayer({ type: "text", name: "Description", x: 84, y: 868.4, text: "A calculated bet, a decisive move.", font: "Poppins", size: 19.2, weight: 400, italic: true, color: "#dde5f5" }, false);
  if (m.kind === "text") return addLayer(Object.assign({ type: "text", name: m.name, font: "Poppins", color: "#ffffff" }, m.props));
}
$$(".add-grid button").forEach((b) =>
  b.addEventListener("click", () => {
    const k = b.dataset.add;
    if (k === "text") addLayer({ type: "text", name: "Texte", text: "Nouveau texte", font: "Poppins", size: 40, weight: 800, italic: true, color: "#ffffff" });
    if (k === "rect") addLayer({ type: "rect", name: "Forme", w: 220, h: 140, fill: "#b9bdff", radius: 12 });
    if (k === "video") { const i = document.createElement("input"); i.type = "file"; i.accept = "video/*"; i.multiple = true; i.onchange = () => addFilesAsLayers([...i.files], null, null); i.click(); }
    if (k === "image") { const i = document.createElement("input"); i.type = "file"; i.accept = "image/*"; i.multiple = true; i.onchange = () => addFilesAsLayers([...i.files], null, null); i.click(); }
    if (k === "svg") { pendingSvgTarget = null; $("#svgFile").click(); }
  })
);

/* ================= styles : modèles + palette ================= */
function renderStyles() {
  const g = $("#tplGrid");
  g.innerHTML = "";
  $("#tplCount").textContent = TEMPLATES.length;
  TEMPLATES.forEach((t, i) => {
    const p = { layers: t.layers().map(withDefaults), finish: {}, logo: project.logo };
    p.layers.forEach(autoSize);
    const b = h(`<button class="tpl"><div class="thumb"><svg viewBox="0 0 ${CARD_W} ${CARD_H}">${renderSVG(p, "t" + i)}</svg><span class="num">${t.num}</span></div><b>${esc(t.name)}</b><small>${esc(t.sub)}</small></button>`);
    b.onclick = () => {
      const keepName = project.name, keepId = project.cardId;
      project = projectFromTemplate(t);
      project.cardId = keepId;
      if (cards.length > 1 && keepName) project.name = keepName;
      sel = [];
      render();
      commit();
      toast("Modèle appliqué — Ctrl+Z pour revenir en arrière");
    };
    g.appendChild(b);
  });
  renderPalette();
}
let palMode = "solid";
function renderPalette() {
  const p = $("#palette");
  p.innerHTML = "";
  PALETTES.forEach(([a, b]) => {
    const s = h(`<button title="${a} → ${b}"></button>`);
    s.style.background = palMode === "grad" ? `linear-gradient(160deg, ${a}, ${b})` : a;
    s.onclick = () => applyPalette(a, b);
    p.appendChild(s);
  });
  $$("#palMode button").forEach((x) => x.classList.toggle("on", x.dataset.m === palMode));
}
$$("#palMode button").forEach((x) => x.addEventListener("click", () => { palMode = x.dataset.m; renderPalette(); }));
function applyPalette(a, b) {
  const ls = selLayers();
  if (ls.length) {
    for (const l of ls) {
      if (l.type === "rect" || l.type === "ellipse") { l.fill = a; l.fill2 = palMode === "grad" ? b : null; }
      else if (l.type === "badge") l.color = a;
      else l.color = a;
    }
  } else {
    const bg = roleLayer("bg");
    if (bg) { bg.fill = a; bg.fill2 = palMode === "grad" ? b : shade(a); }
  }
  render();
  commit();
}
function shade(hex) {
  const n = parseInt(hex.slice(1), 16);
  const f = (v) => Math.round(v * 0.35).toString(16).padStart(2, "0");
  return "#" + f(n >> 16) + f((n >> 8) & 255) + f(n & 255);
}
$("#shuffleBtn").addEventListener("click", () => {
  const [a, b] = PALETTES[Math.floor(Math.random() * PALETTES.length)];
  const bg = roleLayer("bg");
  if (bg) { bg.fill = a; bg.fill2 = b; }
  const hpIco = project.layers.find((l) => l.type === "token" && l.icon !== "logo" && l.icon !== "custom");
  if (hpIco) hpIco.iconColor = ["#45e3c6", "#ffcf5a", "#ff7ab8", "#8fd3ff", "#b6ff7a"][Math.floor(Math.random() * 5)];
  render();
  commit();
});
$$(".tabs button").forEach((b) =>
  b.addEventListener("click", () => {
    $$(".tabs button").forEach((x) => x.classList.toggle("on", x === b));
    $$(".tabpane").forEach((p) => (p.hidden = p.dataset.pane !== b.dataset.tab));
  })
);

/* ================= projet : enregistrer / ouvrir ================= */
function download(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
const fileBase = () => (project.name || "carte").replace(/[^\w\-]+/g, "_").replace(/_+/g, "_").slice(0, 40) || "carte";
async function saveProject() {
  /* images relatives (assets) gardées en chemin ; uploads déjà en dataURL ; vidéos embarquées en dataURL → projet portable */
  const data = JSON.parse(snapshot());
  for (const l of data.layers) {
    if (l.type !== "video" || !l.videoId) continue;
    const blob = await idbGetE("vid:" + l.videoId);
    if (blob) l.videoData = await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(blob); });
  }
  download(new Blob([JSON.stringify(data)], { type: "application/json" }), fileBase() + ".card.json");
  toast("Projet enregistré (.card.json)");
}
function openProject() { $("#projFile").click(); }
$("#projFile").addEventListener("change", async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    if (!data.layers) throw new Error("format");
    for (const l of data.layers) {
      if (l.type === "video" && l.videoData) {
        const blob = await (await fetch(l.videoData)).blob();
        l.videoId = await storeVideo(blob);
        delete l.videoData;
      }
    }
    const p2 = Object.assign({ finish: { grain: 0 }, uploads: [] }, data);
    p2.name = p2.name || f.name.replace(/\.card\.json$|\.json$/i, "");
    addCard(p2);
    toast("Projet ouvert dans un nouvel onglet");
  } catch (err) {
    toast("⚠ Ce fichier n'est pas un projet de l'éditeur (.card.json)");
  }
  e.target.value = "";
});
$("#saveProjBtn").onclick = saveProject;
$("#openBtn").onclick = openProject;
$("#openBtn2").onclick = openProject;
$("#docName").addEventListener("input", (e) => { project.name = e.target.value; $("#metaName").textContent = project.name.toUpperCase(); const n = $("#cardTabs .ctab.on .ct-n"); if (n) n.textContent = project.name || "Carte"; commitSoon(); });

/* ================= export ================= */
const dataCache = new Map();
async function toDataURL(url) {
  if (url.startsWith("data:")) return url;
  if (dataCache.has(url)) return dataCache.get(url);
  const blob = await (await fetch(url)).blob();
  const d = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(blob); });
  dataCache.set(url, d);
  return d;
}
function usedFonts(p = project) {
  const m = new Map();
  const add = (font, weight, italic, str) => {
    const k = font + "|" + weight + "|" + (italic ? 1 : 0);
    m.set(k, (m.get(k) || "") + str);
  };
  for (const l of p.layers) {
    if (l.hidden) continue;
    if (l.type === "text") add(l.font, l.weight || 400, l.italic, l.text);
    if (l.type === "hp") add(l.font, 800, true, (l.label || "") + (l.value || ""));
    if (l.type === "badge") add(l.font, 900, true, l.text || "");
    if (l.type === "attack") add(l.font, 800, true, (l.text || "") + (l.dmg || ""));
    if (l.type === "svg" && /<text/.test(l.svg)) add("Poppins", 900, false, "$");
  }
  return m;
}
async function fontFaceCSS(p = project) {
  let css = "";
  for (const [k, chars] of usedFonts(p)) {
    const [font, weight, it] = k.split("|");
    const fam = font.replace(/ /g, "+");
    const text = encodeURIComponent([...new Set(chars + " ")].join(""));
    const tries = [`${fam}:ital,wght@${it},${weight}`, `${fam}:wght@${weight}`, fam];
    for (const q of tries) {
      try {
        const r = await fetch(`https://fonts.googleapis.com/css2?family=${q}&text=${text}`);
        if (!r.ok) continue;
        const t = await r.text();
        const url = (t.match(/url\((https:[^)]+)\)/) || [])[1];
        if (!url) continue;
        const d = await toDataURL(url);
        css += `@font-face{font-family:"${font}";font-weight:${weight};font-style:${it === "1" ? "italic" : "normal"};src:url(${d});}`;
        break;
      } catch (e) { /* hors ligne : police système */ }
    }
  }
  return css;
}
const BLEED = { x: 90, y: 125 }; /* marge autour de la carte pour les calques qui débordent */
const hasBleed = (p) => p.layers.some((l) => l.bleed && !l.hidden);
async function buildExportSVG(p = project, margin = hasBleed(p)) {
  const mx = margin ? BLEED.x : 0, my = margin ? BLEED.y : 0;
  for (const l of p.layers) autoSize(l);
  captureFrames(p);
  let inner = renderSVG(p, "x");
  const urls = [...new Set([...inner.matchAll(/href="([^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, "&")))].filter((u) => !u.startsWith("data:"));
  for (const u of urls) {
    const d = await toDataURL(new URL(u, location.href).href);
    inner = inner.split(`href="${esc(u)}"`).join(`href="${d}"`);
  }
  const css = await fontFaceCSS(p);
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="${-mx} ${-my} ${CARD_W + 2 * mx} ${CARD_H + 2 * my}" width="${CARD_W + 2 * mx}" height="${CARD_H + 2 * my}"><style>${css}</style>${inner}</svg>`;
}
async function renderPNG(scale, type = "image/png", q, p = project, margin = hasBleed(p)) {
  const svg = await buildExportSVG(p, margin);
  const mx = margin ? BLEED.x : 0, my = margin ? BLEED.y : 0;
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  const im = new Image();
  im.src = url;
  await im.decode();
  await new Promise((r) => setTimeout(r, 120));
  const c = document.createElement("canvas");
  c.width = Math.round((CARD_W + 2 * mx) * scale);
  c.height = Math.round((CARD_H + 2 * my) * scale);
  c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
  URL.revokeObjectURL(url);
  return { canvas: c, blob: await new Promise((r) => c.toBlob(r, type, q)), svg };
}
function exportErr(e) {
  console.warn(e);
  $("#expMsg").textContent = location.protocol === "file:" ? "⚠ En local (file://) le navigateur bloque l'export : ouvre l'éditeur depuis le site GitHub Pages." : "⚠ Export impossible : " + (e.message || e);
}
const modal = $("#exportModal");
$("#exportBtn").onclick = () => { $("#expMsg").textContent = ""; modal.hidden = false; };
modal.addEventListener("click", (e) => { if (e.target === modal || e.target.closest("[data-close]")) modal.hidden = true; });
$("#expScale").onchange = () => { const s = +$("#expScale").value; $("#expDims").textContent = `${CARD_W * s} × ${CARD_H * s}`; };
$("#expPng").onclick = async () => {
  $("#expMsg").textContent = "Rendu en cours…";
  try { const { blob } = await renderPNG(+$("#expScale").value); download(blob, fileBase() + ".png"); $("#expMsg").textContent = "✓ PNG téléchargé"; } catch (e) { exportErr(e); }
};
$("#expSvg").onclick = async () => {
  $("#expMsg").textContent = "Préparation du SVG…";
  try { download(new Blob([await buildExportSVG()], { type: "image/svg+xml" }), fileBase() + ".svg"); $("#expMsg").textContent = "✓ SVG téléchargé"; } catch (e) { exportErr(e); }
};
$("#expProj").onclick = saveProject;
/* couches consécutives de même profondeur = 1 image transparente (l'ordre d'empilement est respecté) */
function depthGroups() {
  const groups = [];
  for (const l of project.layers) {
    if (l.hidden) continue;
    const d = effDepth(l);
    const b = !!l.bleed;
    const last = groups[groups.length - 1];
    const d2 = l.depth2 ?? d;
    if (l.type === "video") { groups.push({ depth: d, depth2: d2, bleed: b, layers: [l], video: true, blend: l.blend }); continue; }
    if (l.type === "particles") { groups.push({ depth: d, depth2: d2, bleed: false, layers: [l], particles: true, blend: l.blend }); continue; }
    if (l.blend && l.blend !== "normal") { groups.push({ depth: d, depth2: d2, bleed: b, layers: [l], blend: l.blend }); continue; }
    if (last && !last.video && !last.particles && last.depth === d && last.depth2 === d2 && last.bleed === b) last.layers.push(l);
    else groups.push({ depth: d, depth2: d2, bleed: b, layers: [l] });
  }
  return groups;
}
function idbPut(key, val) {
  return new Promise((res, rej) => {
    const rq = indexedDB.open("cardstudio", 1);
    rq.onupgradeneeded = () => rq.result.createObjectStore("kv");
    rq.onerror = () => rej(rq.error);
    rq.onsuccess = () => {
      const tx = rq.result.transaction("kv", "readwrite");
      tx.objectStore("kv").put(val, key);
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    };
  });
}
/* Reconstitution push-pull des pixels cachés par les plans placés devant.
   Le plan reste donc complet quand la caméra l'incline, au lieu de révéler
   une seconde copie de l'objet sous le plan supérieur. */
async function reconstructPlan(blob, frontBlobs, depth) {
  if (!blob || !frontBlobs.length || !window.createImageBitmap) return blob;
  try {
    const src = await createImageBitmap(blob);
    const c = document.createElement("canvas"); c.width = src.width; c.height = src.height;
    const ctx = c.getContext("2d", { willReadFrequently: true }); ctx.drawImage(src, 0, 0);
    const img = ctx.getImageData(0, 0, c.width, c.height), cov = document.createElement("canvas"); cov.width = c.width; cov.height = c.height;
    const cc = cov.getContext("2d");
    for (const fb of frontBlobs) { const b = await createImageBitmap(fb); cc.drawImage(b, 0, 0, c.width, c.height); b.close?.(); }
    const ca = cc.getImageData(0, 0, c.width, c.height).data;
    const levels = [{ w: c.width, h: c.height, r: new Float32Array(c.width * c.height), g: new Float32Array(c.width * c.height), b: new Float32Array(c.width * c.height), a: new Float32Array(c.width * c.height) }];
    for (let i = 0, j = 0; i < img.data.length; i += 4, j++) { const a = img.data[i + 3] / 255; levels[0].a[j] = a; levels[0].r[j] = img.data[i] / 255 * a; levels[0].g[j] = img.data[i + 1] / 255 * a; levels[0].b[j] = img.data[i + 2] / 255 * a; }
    while (levels[levels.length - 1].w > 2 || levels[levels.length - 1].h > 2) {
      const p = levels[levels.length - 1], w = Math.max(1, Math.ceil(p.w / 2)), h = Math.max(1, Math.ceil(p.h / 2));
      const n = { w, h, r: new Float32Array(w * h), g: new Float32Array(w * h), b: new Float32Array(w * h), a: new Float32Array(w * h) };
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let rr = 0, gg = 0, bb = 0, aa = 0, count = 0; for (let oy = 0; oy < 2; oy++) for (let ox = 0; ox < 2; ox++) { const px = Math.min(p.w - 1, x * 2 + ox), py = Math.min(p.h - 1, y * 2 + oy), q = py * p.w + px; if (p.a[q] > 0.01) { rr += p.r[q]; gg += p.g[q]; bb += p.b[q]; aa += p.a[q]; count++; } } const q = y * w + x; if (count) { n.r[q] = rr / count; n.g[q] = gg / count; n.b[q] = bb / count; n.a[q] = aa / count; } }
      levels.push(n);
    }
    const sample = (u, v) => {
      for (let li = levels.length - 1; li >= 0; li--) { const p = levels[li], x = Math.min(p.w - 1, Math.max(0, Math.round(u * (p.w - 1)))), y = Math.min(p.h - 1, Math.max(0, Math.round(v * (p.h - 1)))); for (let oy = -2; oy <= 2; oy++) for (let ox = -2; ox <= 2; ox++) { const xx = Math.min(p.w - 1, Math.max(0, x + ox)), yy = Math.min(p.h - 1, Math.max(0, y + oy)), q = yy * p.w + xx; if (p.a[q] > 0.02) return { r: p.r[q] / p.a[q], g: p.g[q] / p.a[q], b: p.b[q] / p.a[q], a: p.a[q] }; } }
      return null;
    };
    const atten = Math.max(0.78, 0.95 - Math.abs(depth || 0) * 0.0015);
    let changed = false;
    for (let y = 0, q = 0; y < c.height; y++) for (let x = 0; x < c.width; x++, q++) {
      if (ca[q * 4 + 3] / 255 < 0.98 || img.data[q * 4 + 3] / 255 > 0.05) continue;
      const s = sample(x / Math.max(1, c.width - 1), y / Math.max(1, c.height - 1)); if (!s) continue;
      img.data[q * 4] = Math.round(s.r * 255); img.data[q * 4 + 1] = Math.round(s.g * 255); img.data[q * 4 + 2] = Math.round(s.b * 255); img.data[q * 4 + 3] = Math.max(img.data[q * 4 + 3], Math.round(s.a * atten * 255)); changed = true;
    }
    if (!changed) return blob;
    ctx.putImageData(img, 0, 0); return await new Promise((resolve) => c.toBlob(resolve, "image/webp", 0.9));
  } catch (e) { console.warn("Reconstruction push-pull ignorée", e); return blob; }
}
async function sendToHolo() {
  toast("Préparation de l'aperçu holo…", 6000);
  try {
    const { blob } = await renderPNG(2, "image/webp", 0.92, project, false);
    const pack = { flat: blob, amount: project.plxAmount ?? 1, layers: [] };
    const groups = depthGroups();
    const art = roleLayer("art");
    if (art && !art.hidden && /monolithe|god[ _-]?candle/i.test(art.name || "")) {
      pack.preset = "monolithe";
      const frame = roleLayer("frame");
      if (frame && !frame.hidden && frame.src !== "img/frames/irise.svg") {
        const sub = {...project, layers:[frame], finish:{grain:0}};
        const r = await renderPNG(1.5, "image/png", undefined, sub, false);
        pack.layers.push({blob:r.blob, roles:["frame"],depth:0});
      }
    } else if (groups.some((g) => g.depth || g.depth2 || g.bleed || g.video || g.blend || g.particles)) {
      const rendered = [];
      for (const g of groups) {
        if (g.video) {
          const l = g.layers[0];
          let blob = await idbGetE("vid:" + l.videoId);
          if (!blob) { const v = videoEls.get(l.id); if (v && v.src) { try { blob = await (await fetch(v.src)).blob(); } catch (e) {} } }
          if (!blob) { toast("⚠ Vidéo « " + (l.name || "") + " » introuvable — redépose-la dans le Card maker", 5000); continue; }
          const item = { video: blob, depth: g.depth, depth2: g.depth2, roles: g.layers.map((x) => x.role).filter(Boolean), names: g.layers.map((x) => x.name).filter(Boolean), bleed: g.bleed ? { x: BLEED.x / CARD_W, y: BLEED.y / CARD_H } : null,
            rect: { x: l.x / CARD_W, y: l.y / CARD_H, w: l.w / CARD_W, h: l.h / CARD_H }, rot: l.rot || 0, opacity: l.opacity ?? 1,
            fit: l.fit || "cover", alignX: l.alignX || "xMid", alignY: l.alignY || "YMid", loop: l.loop !== false, speed: l.speed || 1, mask: l.mask || null, blend: l.blend || "normal" };
          rendered.push({ group: g, item, blob: null });
          continue;
        }
        if (g.particles) {
          const l = g.layers[0]; pack.layers.push({ particles: true, depth: g.depth, depth2: g.depth2, count: l.count || l.particleCount || 700, opacity: l.opacity ?? 0.55, bleed: null });
          continue;
        }
        const sub = Object.assign({}, project, { layers: g.blend ? g.layers.map((x) => Object.assign({}, x, { blend: "normal" })) : g.layers, finish: { grain: 0 } });
        const r = await renderPNG(1.5, "image/webp", 0.9, sub, g.bleed);
        rendered.push({ group: g, item: { blob: r.blob, depth: g.depth, depth2: g.depth2, roles: g.layers.map((x) => x.role).filter(Boolean), names: g.layers.map((x) => x.name).filter(Boolean), bleed: g.bleed ? { x: BLEED.x / CARD_W, y: BLEED.y / CARD_H } : null, outsideOnly: g.layers.some((x) => x.outsideOnly), blend: g.blend || "normal" }, blob: r.blob });
      }
      for (let i = 0; i < rendered.length; i++) {
        const rec = rendered[i];
        if (rec.blob && !rec.group.bleed) {
          const fronts = rendered.slice(i + 1).filter((x) => x.blob && !x.group.bleed).map((x) => x.blob);
          rec.item.blob = await reconstructPlan(rec.blob, fronts, rec.group.depth);
        }
        if (rec.item.video || rec.item.blob) pack.layers.push(rec.item);
      }
    }
    await idbPut("holo", pack);
    flushSave();
    await saveNow();
    try { localStorage.removeItem("cardstudio.holo"); } catch (e) {}
    location.href = "holo.html#from-editor";
  } catch (e) { exportErr(e); toast("⚠ Aperçu holo impossible ici (ouvre le site en ligne)"); }
}
$("#expHolo").onclick = sendToHolo;

/* ================= 🎥 EXPORT VIDÉO DE LA PARALLAXE =================
   Chaque plan (groupe de calques de même profondeur) est pré-rendu une fois en image nette,
   puis composé image par image sur un canvas (décalage de parallaxe, décor, reflet) et encodé
   par MediaRecorder (MP4 H.264 si le navigateur sait, sinon WebM) à haut débit. Aucun curseur. */
function pickVideoMime() {
  const c = ["video/mp4;codecs=avc1.640034", "video/mp4;codecs=avc1.4d0034", "video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];
  return c.find((m) => window.MediaRecorder && MediaRecorder.isTypeSupported(m)) || "";
}
function cardPath(ctx, x, y, w, hh) {
  const k = w / CARD_W, ky = hh / CARD_H;
  ctx.beginPath();
  ctx.moveTo(x + 55 * k, y);
  ctx.lineTo(x + w - 55 * k, y);
  ctx.ellipse(x + w - 55 * k, y + 58 * ky, 55 * k, 58 * ky, 0, -Math.PI / 2, 0);
  ctx.lineTo(x + w, y + hh - 46 * ky);
  ctx.ellipse(x + w - 48 * k, y + hh - 46 * ky, 48 * k, 46 * ky, 0, 0, Math.PI / 2);
  ctx.lineTo(x + 48 * k, y + hh);
  ctx.ellipse(x + 48 * k, y + hh - 46 * ky, 48 * k, 46 * ky, 0, Math.PI / 2, Math.PI);
  ctx.lineTo(x, y + 58 * ky);
  ctx.ellipse(x + 55 * k, y + 58 * ky, 55 * k, 58 * ky, 0, Math.PI, Math.PI * 1.5);
  ctx.closePath();
}
async function blobToBitmap(b) { return createImageBitmap(b); }
async function exportParallaxVideo() {
  const msg = $("#expMsg");
  const mime = pickVideoMime();
  if (!mime) { msg.textContent = "⚠ Ce navigateur ne sait pas enregistrer de vidéo — utilise Chrome ou Edge."; return; }
  const bgMode = $("#vidBg").value, dur = +$("#vidDur").value, fps = +$("#vidFps").value, q = +$("#vidQ").value;
  /* taille de sortie (paire, pour l'encodeur) */
  const even = (n) => Math.round(n / 2) * 2;
  let W, H, cardW;
  if (bgMode === "card") { H = even(q * 1.39); W = even(H * 0.72); cardW = W * 0.86; }
  else { H = even(q * 1.094); W = even(H * 0.9137); cardW = W * 0.559; }
  const cardH = cardW * (CARD_H / CARD_W);
  const cx0 = (W - cardW) / 2, cy0 = bgMode === "card" ? (H - cardH) / 2 : H * 0.086;
  const scale = cardW / CARD_W;
  msg.textContent = "Préparation des plans…";
  try {
    /* 1) plans pré-rendus */
    const plans = [];
    for (const g of depthGroups()) {
      if (g.video) { plans.push({ video: g.layers[0], depth: g.depth, bleed: g.bleed, blend: g.blend }); continue; }
      const sub = Object.assign({}, project, { layers: g.blend ? g.layers.map((x) => Object.assign({}, x, { blend: "normal" })) : g.layers, finish: { grain: 0 } });
      const r = await renderPNG(Math.max(1, scale * 1.15), "image/png", undefined, sub, g.bleed);
      plans.push({ bmp: await blobToBitmap(r.blob), depth: g.depth, bleed: g.bleed, blend: g.blend });
    }
    const bgImg = bgMode === "gallery" ? await loadImg("img/scene/gallery.svg") : null;
    /* 2) canvas + enregistreur */
    const cv = document.createElement("canvas");
    cv.width = W; cv.height = H;
    const ctx = cv.getContext("2d");
    const cc = document.createElement("canvas"); /* la carte seule (avec marge pour les pop-out) */
    const mxp = BLEED.x * scale, myp = BLEED.y * scale;
    cc.width = Math.ceil(cardW + 2 * mxp); cc.height = Math.ceil(cardH + 2 * myp);
    const c2 = cc.getContext("2d");
    const amt = (project.plxAmount ?? 1) * PLX_MAX * scale;
    const drawCard = (nx, ny) => {
      c2.clearRect(0, 0, cc.width, cc.height);
      for (const P of plans) {
        const d = (P.depth || 0) / 100;
        const tx = nx * d * amt, ty = ny * d * amt;
        const sc = P.bleed ? 1 : 1 + (2 * Math.abs(d) * amt) / cardW + 0.004 * Math.abs(d);
        c2.save();
        if (!P.bleed) { cardPath(c2, mxp, myp, cardW, cardH); c2.clip(); }
        c2.globalCompositeOperation = P.blend && P.blend !== "normal" ? P.blend : "source-over";
        c2.translate(mxp + cardW / 2 + tx, myp + cardH / 2 + ty);
        c2.scale(sc, sc);
        if (P.bmp) {
          const bw = P.bleed ? cardW + 2 * mxp : cardW, bh = P.bleed ? cardH + 2 * myp : cardH;
          c2.drawImage(P.bmp, -bw / 2, -bh / 2, bw, bh);
        } else if (P.video) {
          const l = P.video, v = videoEls.get(l.id);
          if (v && v.videoWidth) {
            c2.translate(-cardW / 2 + (l.x + l.w / 2) * scale, -cardH / 2 + (l.y + l.h / 2) * scale);
            if (l.rot) c2.rotate((l.rot * Math.PI) / 180);
            c2.globalAlpha = l.opacity ?? 1;
            const lw = l.w * scale, lh = l.h * scale;
            const t = document.createElement("canvas");
            t.width = Math.max(2, Math.round(lw)); t.height = Math.max(2, Math.round(lh));
            const tc = t.getContext("2d");
            const pl = imgPlacement({ w: t.width, h: t.height, fit: l.fit || "cover", alignX: l.alignX, alignY: l.alignY }, v.videoWidth, v.videoHeight);
            tc.drawImage(v, pl.ox, pl.oy, pl.dw, pl.dh);
            if (l._mcv) { tc.globalCompositeOperation = "destination-in"; tc.drawImage(l._mcv, 0, 0, t.width, t.height); }
            else if (l._maskImg) { tc.globalCompositeOperation = "destination-in"; tc.drawImage(l._maskImg, 0, 0, t.width, t.height); }
            c2.drawImage(t, -lw / 2, -lh / 2, lw, lh);
          }
        }
        c2.restore();
      }
    };
    for (const P of plans) if (P.video && P.video.mask && !P.video._mcv) P.video._maskImg = await loadImg(P.video.mask);
    for (const P of plans) if (P.video) { const v = videoEls.get(P.video.id); if (v) { v.currentTime = 0; v.play().catch(() => {}); } }
    const refl = document.createElement("canvas");
    refl.width = cc.width; refl.height = cc.height;
    const rc = refl.getContext("2d");
    const frame = (t) => {
      const a = (t / dur) * Math.PI * 2;
      const nx = Math.sin(a), ny = Math.sin(2 * a) * 0.55; /* « 8 » : boucle parfaite */
      drawCard(nx, ny);
      ctx.save();
      if (bgImg) {
        const s2 = Math.max(W / bgImg.width, H / bgImg.height);
        ctx.drawImage(bgImg, (W - bgImg.width * s2) / 2, (H - bgImg.height * s2) / 2, bgImg.width * s2, bgImg.height * s2);
      } else {
        const g = ctx.createRadialGradient(W / 2, H * 0.45, 0, W / 2, H * 0.45, H * 0.8);
        g.addColorStop(0, "#1b2140"); g.addColorStop(1, "#06070d");
        ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      }
      const bob = bgMode === "card" ? 0 : Math.sin(a * 2) * H * 0.004; /* lévitation légère */
      if (bgMode === "gallery") {
        /* reflet au sol : carte retournée, fondue vers le bas */
        const gap = cardH * 0.042;
        rc.clearRect(0, 0, refl.width, refl.height);
        rc.globalCompositeOperation = "source-over";
        rc.save(); rc.translate(0, refl.height); rc.scale(1, -1); rc.drawImage(cc, 0, 0); rc.restore();
        rc.globalCompositeOperation = "destination-in";
        const gr = rc.createLinearGradient(0, myp, 0, myp + cardH);
        gr.addColorStop(0, "rgba(0,0,0,.7)"); gr.addColorStop(0.14, "rgba(0,0,0,.5)"); gr.addColorStop(0.38, "rgba(0,0,0,.14)"); gr.addColorStop(0.62, "rgba(0,0,0,0)");
        rc.fillStyle = gr; rc.fillRect(0, 0, refl.width, refl.height);
        ctx.drawImage(refl, cx0 - mxp, cy0 + cardH + gap - myp - bob);
        /* ombre de contact */
        const sh = ctx.createRadialGradient(W / 2, cy0 + cardH + gap * 0.6, 0, W / 2, cy0 + cardH + gap * 0.6, cardW * 0.48);
        sh.addColorStop(0, "rgba(40,50,90,.22)"); sh.addColorStop(1, "rgba(40,50,90,0)");
        ctx.fillStyle = sh; ctx.fillRect(0, cy0 + cardH - gap, W, gap * 3);
        ctx.shadowColor = "rgba(20,30,70,.4)"; ctx.shadowBlur = cardW * 0.05; ctx.shadowOffsetY = cardW * 0.02;
      } else if (bgMode === "dark") { ctx.shadowColor = "rgba(0,0,0,.6)"; ctx.shadowBlur = cardW * 0.06; ctx.shadowOffsetY = cardW * 0.025; }
      ctx.drawImage(cc, cx0 - mxp, cy0 - myp + bob);
      ctx.restore();
    };
    frame(0);
    /* 1er choix : encodage image par image → durée exacte, rendu parfait */
    const bitrate = q >= 2160 ? 45e6 : q >= 1440 ? 24e6 : 14e6;
    if (window.VEnc && (await VEnc.pick(W, H, fps, bitrate))) {
      const vids = plans.filter((P) => P.video).map((P) => videoEls.get(P.video.id)).filter(Boolean);
      vids.forEach((v) => v.pause());
      try {
        const blob = await VEnc.encode({ W, H, fps, dur, bitrate, canvas: cv, draw: async (t) => { await VEnc.seek(vids, t); frame(t); }, onProgress: (p) => (msg.textContent = `Encodage… ${Math.round(p * 100)} %`) });
        download(blob, fileBase() + "-parallaxe.mp4");
        msg.textContent = `✓ Vidéo ${W}×${H} · ${dur} s · ${fps} i/s téléchargée (MP4)`;
      } finally { vids.forEach((v) => v.play().catch(() => {})); }
      plans.forEach((P) => P.bmp && P.bmp.close && P.bmp.close());
      return;
    }
    const stream = cv.captureStream(fps);
    const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: q >= 2160 ? 45e6 : q >= 1440 ? 24e6 : 14e6 });
    const chunks = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const done = new Promise((r) => (rec.onstop = r));
    rec.start(250);
    const t0 = performance.now();
    await new Promise((res) => {
      const loop = () => {
        const t = (performance.now() - t0) / 1000;
        if (t >= dur) return res();
        frame(t);
        msg.textContent = `⏺ Enregistrement… ${Math.ceil(dur - t)} s`;
        requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
    });
    frame(dur);
    await new Promise((r) => setTimeout(r, 120));
    rec.stop();
    await done;
    stream.getTracks().forEach((tr) => tr.stop());
    const ext = mime.includes("mp4") ? "mp4" : "webm";
    download(new Blob(chunks, { type: mime.split(";")[0] }), fileBase() + "-parallaxe." + ext);
    msg.textContent = `✓ Vidéo ${W}×${H} téléchargée (${ext.toUpperCase()})` + (ext === "webm" ? " — ton navigateur n'enregistre pas en MP4 : Chrome / Edge récents le font." : "");
    plans.forEach((P) => P.bmp && P.bmp.close && P.bmp.close());
  } catch (e) { exportErr(e); }
}
$("#expVideo").onclick = exportParallaxVideo;
$("#holoBtn").onclick = sendToHolo;
$("#plxBtn").onclick = () => { setPlxPreview(true); renderInspector(); };
$("#studioModeBtn").onclick = () => { setPlxPreview(false); renderInspector(); };
$("#stampBtn").onclick = () => {
  const l = selLayers()[0];
  if (eraser.on && eraser.mode === "clone") { setEraser(false); return; }
  if (!l || l.type !== "image") { toast("🪄 Sélectionne d'abord un calque IMAGE, puis le tampon (Alt + clic = source)"); return; }
  if (l.locked) { toast("Calque verrouillé — déverrouille-le d'abord"); return; }
  setEraser(true, l, "clone");
};
$("#eraseBtn").onclick = () => {
  const l = selLayers()[0];
  if (eraser.on) { setEraser(false); return; }
  if (!l || (l.type !== "image" && l.type !== "video")) { toast("🧽 Sélectionne d'abord un calque image ou vidéo (clic sur la carte ou dans Calques), puis la gomme"); return; }
  if (l.locked) { toast("Calque verrouillé — déverrouille-le d'abord"); return; }
  setEraser(true, l, "erase");
};

/* ================= clavier ================= */
document.addEventListener("keydown", (e) => {
  const t = e.target;
  if (t.closest && t.closest("input,textarea,select,[contenteditable]")) return;
  const mod = e.ctrlKey || e.metaKey;
  const k = e.key;
  if (mod && k.toLowerCase() === "z") { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if (mod && k.toLowerCase() === "y") { e.preventDefault(); redo(); return; }
  if (mod && k.toLowerCase() === "s") { e.preventDefault(); saveProject(); return; }
  if (mod && k.toLowerCase() === "d") { e.preventDefault(); duplicate(); return; }
  if (mod && k.toLowerCase() === "l") { e.preventDefault(); toggleLock(); return; }
  if (mod && k.toLowerCase() === "c") { clipboard = JSON.stringify(selLayers()); return; }
  if (mod && k.toLowerCase() === "v" && clipboard) {
    const ls = JSON.parse(clipboard).map((l) => Object.assign(l, { id: uid(), x: l.x + 14, y: l.y + 14 }));
    project.layers.push(...ls);
    sel = ls.map((l) => l.id);
    render();
    commit();
    return;
  }
  if (mod && k.toLowerCase() === "a") { e.preventDefault(); select(project.layers.filter((l) => !l.locked && !l.hidden).map((l) => l.id)); return; }
  if (mod && k === "]") { e.preventDefault(); arrange(1); return; }
  if (mod && k === "[") { e.preventDefault(); arrange(-1); return; }
  if (k === "Delete" || k === "Backspace") { e.preventDefault(); removeSel(); return; }
  if (e.altKey && (k === "ArrowRight" || k === "ArrowLeft") && cards.length > 1) { e.preventDefault(); switchCard((activeCard + (k === "ArrowRight" ? 1 : cards.length - 1)) % cards.length); return; }
  if (!mod && !e.altKey && (k === "s" || k === "S") && !eraser.on) { setPlxPreview(false); renderInspector(); return; }
  if (!mod && !e.altKey && (k === "p" || k === "P") && !eraser.on) { setPlxPreview(true); renderInspector(); return; }
  if (k === "F2" && sel.length === 1) { e.preventDefault(); $('.tabs button[data-tab="layers"]').click(); renameLayer(sel[0]); return; }
  if (k === "Escape") { select([]); modal.hidden = true; return; }
  if (k === "Enter" && sel.length === 1) { const l = selLayers()[0]; if (["text", "attack", "hp", "badge"].includes(l.type) && !l.locked && l.look !== "emblem") { e.preventDefault(); startInlineEdit(l, l.type === "hp" ? "value" : "text"); } return; }
  if (k.startsWith("Arrow") && sel.length) {
    e.preventDefault();
    const d = e.shiftKey ? 10 : 1;
    for (const l of selLayers()) {
      if (l.locked) continue;
      if (k === "ArrowLeft") l.x -= d;
      if (k === "ArrowRight") l.x += d;
      if (k === "ArrowUp") l.y -= d;
      if (k === "ArrowDown") l.y += d;
    }
    renderCanvas();
    syncGeomFields();
    commitSoon();
    return;
  }
  if (k === "+" || k === "=") setZoom(zoom * 1.15);
  if (k === "-") setZoom(zoom / 1.15);
  if (k === "0") zoomFit();
});
$("#undoBtn").onclick = undo;
$("#redoBtn").onclick = redo;
$("#zoomIn").onclick = () => setZoom(zoom * 1.15);
$("#zoomOut").onclick = () => setZoom(zoom / 1.15);
$("#zoomFit").onclick = zoomFit;
stage.addEventListener("wheel", (e) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); setZoom(zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08)); } }, { passive: false });
window.addEventListener("resize", () => zoomFit());
/* ==========================================================================================
   ⬇ Glisser des images (PNG, JPG, WebP, SVG) sur la carte = NOUVEAUX CALQUES.
   Inséré sous le cadre (dans la carte), centré sur le point de dépôt ; format carte → plein cadre.
   Shift en lâchant = remplacer l'illustration. Glisser sur la liste Calques = inséré à cet endroit.
   ========================================================================================== */
const imgFiles = (dt) => [...((dt && dt.files) || [])].filter((f) => f.type.startsWith("image/") || f.type.startsWith("video/") || /\.(mp4|webm|mov|m4v|ogv)$/i.test(f.name));
const hasFiles = (e) => e.dataTransfer && [...e.dataTransfer.types].includes("Files");
async function layerFromFile(f, at, dropPt) {
  if (f.type.startsWith("video/") || /\.(mp4|webm|mov|m4v|ogv)$/i.test(f.name)) {
    const meta = await videoMeta(f);
    if (!meta.ok) toast("⚠ Ce navigateur ne lit pas ce format vidéo — préfère du MP4 (H.264) ou du WebM", 5000);
    const videoId = await storeVideo(f);
    const ar = meta.w / meta.h;
    let L;
    if (Math.abs(ar - CARD_W / CARD_H) < 0.08) L = { x: 0, y: 0, w: CARD_W, h: CARD_H, fit: "cover" };
    else {
      const w = ar >= 1 ? CARD_W * 0.8 : CARD_H * 0.55 * ar, hh = w / ar;
      const cx = dropPt ? dropPt.x : CARD_W / 2, cy = dropPt ? dropPt.y : CARD_H / 2;
      L = { x: r2(cx - w / 2), y: r2(cy - hh / 2), w: r2(w), h: r2(hh), fit: "cover" };
    }
    return withDefaults(Object.assign({ type: "video", name: "🎬 " + f.name.replace(/\.[^.]+$/, "").slice(0, 22), videoId, loop: true, speed: 1, paused: false }, L));
  }
  if (f.type === "image/svg+xml") {
    const doc = new DOMParser().parseFromString(await f.text(), "image/svg+xml");
    const root = doc.querySelector("svg");
    if (root) {
      root.querySelectorAll("script,foreignObject").forEach((n) => n.remove());
      [...root.querySelectorAll("*")].forEach((n) => [...n.attributes].forEach((x) => { if (/^on/i.test(x.name)) n.removeAttribute(x.name); }));
      const vb = root.getAttribute("viewBox") || `0 0 ${parseFloat(root.getAttribute("width")) || 100} ${parseFloat(root.getAttribute("height")) || 100}`;
      const [, , vw, vh] = vb.split(/[\s,]+/).map(Number);
      const w = 240, hh = (w * vh) / vw || 240;
      return withDefaults({ type: "svg", name: f.name.replace(/\.svg$/i, "").slice(0, 24), svg: root.innerHTML, vb, color: "#ffffff",
        x: r2(clamp((dropPt ? dropPt.x : CARD_W / 2) - w / 2, -w / 2, CARD_W - w / 2)), y: r2(clamp((dropPt ? dropPt.y : CARD_H / 2) - hh / 2, -hh / 2, CARD_H - hh / 2)), w, h: hh });
    }
  }
  const src = await fileToDataURL(f, 1600);
  const im = new Image();
  await new Promise((r) => { im.onload = r; im.onerror = r; im.src = src; });
  const ar = (im.width || 1) / (im.height || 1);
  let L;
  if (Math.abs(ar - CARD_W / CARD_H) < 0.08) L = { x: 0, y: 0, w: CARD_W, h: CARD_H, fit: "cover" };
  else {
    const w = ar >= 1 ? CARD_W * 0.7 : CARD_H * 0.55 * ar, hh = w / ar;
    const cx = dropPt ? dropPt.x : CARD_W / 2, cy = dropPt ? dropPt.y : CARD_H / 2;
    L = { x: r2(cx - w / 2), y: r2(cy - hh / 2), w: r2(w), h: r2(hh), fit: "contain" };
  }
  project.uploads = [{ src, name: f.name.replace(/\.[^.]+$/, "").slice(0, 14) }, ...(project.uploads || [])].slice(0, 8);
  return withDefaults(Object.assign({ type: "image", name: f.name.replace(/\.[^.]+$/, "").slice(0, 24), src, fx: { gray: 0, contrast: 1, bright: 1, sat: 1 } }, L));
}
async function addFilesAsLayers(files, at, dropPt) {
  if (!files.length) return;
  if (at == null) {
    const fr = roleLayer("frame");
    at = fr ? project.layers.indexOf(fr) : project.layers.length; /* juste sous le cadre */
  }
  const ids = [];
  for (let i = 0; i < files.length; i++) {
    const pt = dropPt ? { x: dropPt.x + i * 24, y: dropPt.y + i * 24 } : null;
    const l = await layerFromFile(files[i], at, pt);
    project.layers.splice(at + ids.length, 0, l);
    ids.push(l.id);
  }
  sel = ids.slice(-1);
  render();
  commit();
  $('.tabs button[data-tab="layers"]').click();
  toast(files.length > 1 ? `✓ ${files.length} calques ajoutés` : "✓ Calque ajouté — Shift en lâchant = remplacer l'illustration");
}
/* repère visuel pendant le glisser */
let dragDepth = 0;
const dropHint = document.createElement("div");
dropHint.className = "drop-hint";
dropHint.innerHTML = "<b>⬇ Lâche pour ajouter en calque</b><small>Images, SVG ou vidéos (MP4 / WebM) · Shift = remplacer l'illustration</small>";
stage.appendChild(dropHint);
stage.addEventListener("dragenter", (e) => { if (!hasFiles(e)) return; dragDepth++; stage.classList.add("dropping"); });
stage.addEventListener("dragleave", () => { if (--dragDepth <= 0) { dragDepth = 0; stage.classList.remove("dropping"); } });
stage.addEventListener("dragover", (e) => { if (!hasFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = "copy"; dropHint.classList.toggle("shift", e.shiftKey); });
stage.addEventListener("drop", async (e) => {
  e.preventDefault();
  dragDepth = 0;
  stage.classList.remove("dropping");
  const files = imgFiles(e.dataTransfer);
  if (!files.length) return;
  if (e.shiftKey) {
    const art = roleLayer("art");
    const src = await fileToDataURL(files[0]);
    project.uploads = [{ src, name: files[0].name.slice(0, 14) }, ...(project.uploads || [])].slice(0, 8);
    if (art) { art.hidden = false; setArt(art, src); toast("Illustration remplacée"); }
    return;
  }
  const p = cardPt(e);
  addFilesAsLayers(files, null, p.x > -100 && p.x < CARD_W + 100 && p.y > -100 && p.y < CARD_H + 100 ? p : null);
});
/* glisser des fichiers sur la liste Calques = inséré à cet endroit de la pile */
const layerUl = $("#layerList");
layerUl.addEventListener("dragover", (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  const li = e.target.closest("li[data-id]");
  layerUl.querySelectorAll("li").forEach((x) => x.classList.remove("drop-before", "drop-after"));
  if (li) { const r = li.getBoundingClientRect(); li.classList.add(e.clientY < r.top + r.height / 2 ? "drop-before" : "drop-after"); }
}, true);
layerUl.addEventListener("drop", (e) => {
  const files = imgFiles(e.dataTransfer);
  if (!files.length) return;
  e.preventDefault();
  e.stopPropagation();
  const li = e.target.closest("li[data-id]");
  let at = null;
  if (li) {
    const idx = project.layers.findIndex((x) => x.id === li.dataset.id);
    at = li.classList.contains("drop-before") ? idx + 1 : idx; /* liste affichée inversée */
  }
  layerUl.querySelectorAll("li").forEach((x) => x.classList.remove("drop-before", "drop-after"));
  addFilesAsLayers(files, at, null);
}, true);
$(".panel.left").addEventListener("dragover", (e) => hasFiles(e) && e.preventDefault());

/* anciens projets : rond ∞ séparé → fusionné dans le bloc HP */
function migrate(p) {
  /* rareté : passage aux emblèmes illustrés (une seule fois par carte) */
  if (!p.emblems) {
    p.emblems = 1;
    for (const l of p.layers) if (l.type === "badge" && !l.look && RARITIES.includes(String(l.text || "").toUpperCase())) {
      l.text = String(l.text).toUpperCase();
      Object.assign(l, { look: "emblem" }, EMBLEM_BOX(l.x + l.w / 2, l.y + l.h / 2));
    }
  }
  const hpb = p.layers.find((l) => l.type === "hp" && l.icon && l.icon !== "none");
  if (hpb) {
    const d = hpb.size * 1.17, gap = hpb.size * 0.33;
    const tok = withDefaults({ type: "token", name: "Rond d'icône", x: r2(hpb.x + hpb.w - d), y: r2(hpb.y + (hpb.h - d) / 2), w: r2(d), h: r2(d), icon: hpb.icon, iconColor: hpb.iconColor, iconRing: hpb.iconRing, iconSrc: hpb.iconSrc });
    hpb.icon = "none";
    hpb.name = "HP";
    hpb.w = r2(hpb.w - d - gap);
    hpb.y = r2(hpb.y + (hpb.h - hpb.size) / 2);
    hpb.h = hpb.size;
    p.layers.splice(p.layers.indexOf(hpb) + 1, 0, tok);
  }
  for (const l of p.layers) if (l.type === "svg" && (l.mg === "hp-inf" || l.mg === "hp-logo")) Object.assign(l, { type: "token", icon: l.mg === "hp-logo" ? "logo" : "inf", iconColor: l.mg === "hp-inf" ? l.color : undefined, name: "Rond d'icône", svg: undefined, mg: undefined });
  /* Certains exports historiques ont un PNG de mèche plus grand que la
     portion qui sort du cadre. On mémorise uniquement ce calque comme
     « extérieur seulement » ; les éclats et reflets pop-out restent entiers. */
  const artVideo = p.layers.find((l) => l.type === "video" && l.role === "art");
  for (const l of p.layers) if (l.bleed && /m[eè]che|pop.?out/i.test(l.name || "")) {
    l.outsideOnly = true;
    /* La pointe reste au-dessus du cadre, mais partage exactement le plan
       de la vidéo : elle ne peut plus se décoller pendant la parallaxe. */
    if (artVideo && Number.isFinite(artVideo.depth)) l.depth = artVideo.depth;
  }
  return p;
}
function _oldMigrate(p) {
  const hp = p.layers.find((l) => l.type === "hp");
  const ico = p.layers.find((l) => l.type === "svg" && (l.mg === "hp-inf" || l.mg === "hp-logo"));
  if (hp && !hp.icon && ico && Math.abs(ico.y + ico.h / 2 - (hp.y + hp.h / 2)) < 40) {
    hp.icon = ico.mg === "hp-logo" ? "logo" : "inf";
    hp.iconColor = ico.color;
    hp.name = "HP + icône";
    hp.w = ico.x + ico.w - hp.x;
    hp.y = ico.y;
    hp.h = ico.h;
    p.layers = p.layers.filter((l) => l !== ico);
  }
  return p;
}

/* ================= 🧿 parallaxe ================= */
const PLX_MAX = 28; /* déplacement max (px carte) à profondeur 100 × intensité 100 % */
let plxPreview = false;
function plxApply(nx, ny) {
  if (!plxPreview) { svgEl.querySelectorAll("g.plx").forEach((g) => g.removeAttribute("transform")); wrap.style.transform = ""; return; }
  const k = (project.plxAmount ?? 1) * PLX_MAX;
  svgEl.querySelectorAll("g.plx").forEach((g) => {
    const d = (+g.dataset.d || 0) / 100;
    const sc = 1 + (2 * k * Math.abs(d)) / CARD_W + 0.004 * Math.abs(d);
    const tx = nx * d * k, ty = ny * d * k;
    g.setAttribute("transform", `translate(${r2(tx + (CARD_W / 2) * (1 - sc))} ${r2(ty + (CARD_H / 2) * (1 - sc))}) scale(${sc.toFixed(4)})`);
  });
  wrap.style.transform = nx || ny ? `perspective(1400px) rotateY(${(nx * 7).toFixed(2)}deg) rotateX(${(-ny * 7).toFixed(2)}deg)` : "";
}
function setPlxPreview(on) {
  plxPreview = on;
  document.body.classList.toggle("plx-on", on);
  if (!on) plxApply(0, 0);
  $("#plxBtn")?.classList.toggle("on", on);
  $("#studioModeBtn")?.classList.toggle("on", !on);
  if (!on) plxApply(0, 0);
  if (on && !project.layers.some((l) => l.depth)) toast("Aucune profondeur réglée : « Répartir les profondeurs » ou règle-la sur chaque calque");
}
stage.addEventListener("pointermove", (e) => {
  if (!plxPreview || e.buttons) return;
  const r = svgEl.getBoundingClientRect();
  plxApply(clamp(((e.clientX - r.left) / r.width) * 2 - 1, -1.3, 1.3), clamp(((e.clientY - r.top) / r.height) * 2 - 1, -1.3, 1.3));
});
stage.addEventListener("pointerleave", () => plxPreview && plxApply(0, 0));
/* le rendu remet les plans à zéro : réappliqué au prochain mouvement */
const _renderCanvasPlx = renderCanvas;
renderCanvas = function () { _renderCanvasPlx(); if (!plxPreview) wrap.style.transform = ""; };

function plxEligible(l) { return !l.hidden && !l.locked && !l.plxLock && !["frame", "logo", "bg", "fade"].includes(l.role) && (l.type === "image" || l.type === "svg" || l.type === "rect" || l.type === "ellipse" || l.type === "video"); }
/* 3 plans : sous le cadre = de -80 (fond) jusqu'à 0 (le plus en avant reste FIXE avec le cadre) ;
   au-dessus du cadre = positif (+30 … +80, effet « sort de la carte ») */
function spreadDepths() {
  const frame = roleLayer("frame");
  const fi = frame && !frame.hidden ? project.layers.indexOf(frame) : project.layers.length;
  const ls = project.layers.filter(plxEligible);
  const back = ls.filter((l) => project.layers.indexOf(l) < fi);
  const front = ls.filter((l) => project.layers.indexOf(l) > fi);
  const n = back.length;
  back.forEach((l, i) => (l.depth = n === 1 ? 0 : Math.round(-80 + (80 * i) / (n - 1))));
  const m = front.length;
  front.forEach((l, i) => (l.depth = m === 1 ? 50 : Math.round(30 + (50 * i) / (m - 1))));
}function importParallaxLayers() {
  const i = document.createElement("input");
  i.type = "file";
  i.accept = "image/*,video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov,.m4v";
  i.multiple = true;
  i.onchange = async () => {
    let files = [...i.files];
    if (!files.length) return;
    const num = (f) => { const m = f.name.match(/(?:^|[^a-z])l\s*-?\s*(\d+)/i) || f.name.match(/(\d+)/); return m ? +m[1] : null; };
    const natural = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true });
    files.sort(natural);
    /* noms « L1…L12 » (L1 = avant, comme ta planche) → on empile de l'arrière (grand numéro) vers l'avant */
    if (files.every((f) => /(^|[^a-z])l\s*-?\s*\d+/i.test(f.name))) files.sort((a, b) => num(b) - num(a));
    toast("Import de " + files.length + " calques…", 4000);
    const art = roleLayer("art");
    let at = art ? project.layers.indexOf(art) + 1 : project.layers.findIndex((l) => l.role === "fade" || l.role === "frame");
    if (at < 0) at = project.layers.length;
    const added = [];
    for (const f of files) {
      if (f.type.startsWith("video/") || /\.(mp4|webm|mov|m4v|ogv)$/i.test(f.name)) {
        const vl = await layerFromFile(f, at + added.length);
        project.layers.splice(at + added.length, 0, vl);
        added.push(vl);
        continue;
      }
      const src = await fileToDataURL(f, 1500);
      const im = new Image();
      await new Promise((r) => { im.onload = r; im.onerror = r; im.src = src; });
      const ar = im.width / (im.height || 1);
      let L;
      if (Math.abs(ar - CARD_W / CARD_H) < 0.08) L = { x: 0, y: 0, w: CARD_W, h: CARD_H, fit: "cover" };
      else { const w = CARD_W * 0.8, hh = w / ar; L = { x: (CARD_W - w) / 2, y: Math.min(CARD_H - hh - 140, CARD_H * 0.62 - hh / 2), w, h: hh, fit: "contain" }; }
      const layer = withDefaults(Object.assign({ type: "image", name: "🧿 " + f.name.replace(/\.[^.]+$/, "").slice(0, 22), src, fx: { gray: 0, contrast: 1, bright: 1, sat: 1 } }, L));
      project.layers.splice(at + added.length, 0, layer);
      added.push(layer);
    }
    if (art) art.hidden = true;
    spreadDepths();
    sel = [];
    render();
    commit();
    setPlxPreview(true);
    toast("✓ " + added.length + " calques importés et répartis en profondeur — bouge la souris sur la carte");
  };
  i.click();
}

function popOut(l, on = true) {
  const frame = roleLayer("frame");
  project.layers = project.layers.filter((x) => x !== l);
  if (on) {
    let at = project.layers.length;
    if (frame) {
      at = project.layers.indexOf(frame) + 1;
      while (at < project.layers.length && project.layers[at].bleed) at++; /* au-dessus des autres pop-out */
    }
    project.layers.splice(at, 0, l);
    l.bleed = true;
    if (!l.depth || l.depth <= 0) l.depth = 50;
  } else {
    const i = frame ? project.layers.indexOf(frame) : project.layers.length;
    project.layers.splice(Math.max(0, i), 0, l);
    l.bleed = false;
    if (l.depth > 0) l.depth = 0;
  }
  render();
  commit();
  toast(on ? "🪄 Pop-out : devant le cadre, déborde de la carte, profondeur +" + l.depth : "Remis dans la carte (sous le cadre)");
}

/* ================= 🧽 GOMME (calques image) =================
   Efface (ou restaure depuis l'original) les pixels de l'image du calque, au pinceau.
   Pendant le trait : aperçu sur un <canvas> posé au-dessus du calque ; au relâché : image ré-encodée (webp, transparence) → Ctrl+Z possible. */
const eraser = { on: false, mode: "erase", size: 40, soft: 0.5, layerId: null, srcCard: null, offCard: null };
function eraserPanel(l) {
  const b = box("🧽 RETOUCHE", eraser.on && eraser.layerId === l.id ? (eraser.mode === "clone" ? "TAMPON · C" : "ACTIVE · E") : "E · C");
  const r = h(`<div class="btnrow"></div>`);
  const mk = (mode, label) => {
    const bt = h(`<button class="tbtn ${eraser.on && eraser.layerId === l.id && eraser.mode === mode ? "on" : ""}" style="flex:1">${label}</button>`);
    bt.onclick = () => setEraser(!(eraser.on && eraser.mode === mode && eraser.layerId === l.id), l, mode);
    r.appendChild(bt);
  };
  mk("erase", "🧽 Gommer");
  mk("restore", "🖌 Restaurer");
  if (l.type === "image") mk("clone", "🪄 Tampon");
  b.appendChild(r);
  if (eraser.on && eraser.mode === "clone" && eraser.layerId === l.id) b.appendChild(h(`<div class="warn" style="background:#14283a;border-color:#2c5a7a;color:#bfe3ff">${eraser.srcCard ? "✓ Source choisie — peins pour recopier. <b>Alt + clic</b> = nouvelle source." : "<b>Alt + clic</b> sur l'image pour choisir la zone à recopier, puis peins ailleurs."}</div>`));
  fRange(b, "Taille du pinceau", () => eraser.size, (v) => { eraser.size = v; updateBrushCursor(); }, 4, 260, 1, (v) => v + "px");
  fRange(b, "Douceur du bord", () => eraser.soft, (v) => (eraser.soft = v), 0, 1, 0.05, (v) => Math.round(v * 100) + "%");
  if (l.type === "video" && l.mask) {
    const rs = h(`<button class="bigbtn" style="background:#2a2c45;color:var(--text)">↺ Annuler toute la gomme sur la vidéo</button>`);
    rs.onclick = () => { delete l.mask; l._mcv = null; renderCanvas(); commit(); renderInspector(); };
    b.appendChild(rs);
  }
  if (l.srcOrig) {
    const rs = h(`<button class="bigbtn" style="background:#2a2c45;color:var(--text)">↺ Revenir à l'image d'origine</button>`);
    rs.onclick = () => { l.src = l.srcOrig; delete l.srcOrig; l._cv = null; render(); commit(); toast("Image d'origine restaurée"); };
    b.appendChild(rs);
  }
  b.appendChild(h(`<p class="hint">Peins sur la carte pour effacer. 🖌 Restaurer repeint depuis l'image d'origine. <kbd>[</kbd> <kbd>]</kbd> = taille, <kbd>Échap</kbd> = quitter, Ctrl+Z = annuler un trait.</p>`));
}
function setEraser(on, l, mode = "erase") {
  eraser.on = !!on && !!l;
  eraser.mode = mode;
  eraser.layerId = eraser.on ? l.id : null;
  document.body.classList.toggle("erasing", eraser.on);
  $("#eraseBtn")?.classList.toggle("on", eraser.on && eraser.mode !== "clone");
  $("#stampBtn")?.classList.toggle("on", eraser.on && eraser.mode === "clone");
  if (eraser.on && plxPreview) setPlxPreview(false);
  updateBrushCursor();
  renderInspector();
  if (mode !== "clone") { eraser.srcCard = null; eraser.offCard = null; }
  cloneMark.style.display = "none";
  if (eraser.on) toast(mode === "erase" ? "🧽 Gomme : peins sur « " + (l.name || "calque") + " »" : mode === "clone" ? "🪄 Tampon : Alt + clic pour choisir la source, puis peins" : "🖌 Restaurer : repeins les zones effacées");
}
function imgPlacement(l, iw, ih) {
  const { w, h: hh } = l;
  if (l.fit === "stretch") return { ox: 0, oy: 0, dw: w, dh: hh };
  const sc = l.fit === "contain" ? Math.min(w / iw, hh / ih) : Math.max(w / iw, hh / ih);
  const dw = iw * sc, dh = ih * sc;
  const ax = l.alignX === "xMin" ? 0 : l.alignX === "xMax" ? 1 : 0.5;
  const ay = l.alignY === "YMin" ? 0 : l.alignY === "YMax" ? 1 : 0.5;
  return { ox: (w - dw) * ax, oy: (hh - dh) * ay, dw, dh };
}
function loadImg(src) { return new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = src; }); }
async function eraseCanvases(l) {
  if (l.type === "video") {
    if (!l._mcv) {
      const sc = Math.min(2, 1600 / Math.max(l.w, l.h));
      const m = document.createElement("canvas");
      m.width = Math.max(8, Math.round(l.w * sc));
      m.height = Math.max(8, Math.round(l.h * sc));
      const ctx = m.getContext("2d");
      if (l.mask) { const im = await loadImg(l.mask); ctx.drawImage(im, 0, 0, m.width, m.height); }
      else { ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, m.width, m.height); }
      l._mcv = m;
    }
    return l._mcv;
  }
  if (!l._cv) {
    const im = await loadImg(l.src);
    const sc = Math.min(1, 2000 / Math.max(im.width, im.height));
    const cv = document.createElement("canvas");
    cv.width = Math.round(im.width * sc);
    cv.height = Math.round(im.height * sc);
    cv.getContext("2d").drawImage(im, 0, 0, cv.width, cv.height);
    l._cv = cv;
  }
  if (eraser.mode === "restore" && !l._orig) {
    const im = await loadImg(l.srcOrig || l.src);
    const o = document.createElement("canvas");
    o.width = l._cv.width;
    o.height = l._cv.height;
    o.getContext("2d").drawImage(im, 0, 0, o.width, o.height);
    l._orig = o;
  }
  return l._cv;
}
function toImgPx(l, cv, p) {
  const cx = l.x + l.w / 2, cy = l.y + l.h / 2, a = (-(l.rot || 0) * Math.PI) / 180;
  const dx = p.x - cx, dy = p.y - cy;
  const lx = dx * Math.cos(a) - dy * Math.sin(a) + l.w / 2, ly = dx * Math.sin(a) + dy * Math.cos(a) + l.h / 2;
  if (l.type === "video") return { x: (lx / l.w) * cv.width, y: (ly / l.h) * cv.height, k: cv.width / l.w };
  const pl = imgPlacement(l, cv.width, cv.height);
  return { x: ((lx - pl.ox) / pl.dw) * cv.width, y: ((ly - pl.oy) / pl.dh) * cv.height, k: cv.width / pl.dw };
}
function dab(l, cv, q, qs) {
  const ctx = cv.getContext("2d");
  const r = (eraser.size / 2) * q.k;
  ctx.save();
  if (eraser.mode === "clone") {
    /* tampon : copie un disque de la source (instantané du début du trait) avec bord doux */
    if (!qs || !l._snap) { ctx.restore(); return; }
    const d = Math.max(2, Math.ceil(r * 2));
    const t = dab._t || (dab._t = document.createElement("canvas"));
    t.width = t.height = d;
    const tc = t.getContext("2d");
    tc.clearRect(0, 0, d, d);
    tc.drawImage(l._snap, qs.x - d / 2, qs.y - d / 2, d, d, 0, 0, d, d);
    tc.globalCompositeOperation = "destination-in";
    const g = tc.createRadialGradient(d / 2, d / 2, (d / 2) * (1 - eraser.soft) * 0.999, d / 2, d / 2, d / 2);
    g.addColorStop(0, "rgba(0,0,0,1)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    tc.fillStyle = g;
    tc.fillRect(0, 0, d, d);
    ctx.drawImage(t, q.x - d / 2, q.y - d / 2);
  } else if (eraser.mode === "erase") {
    ctx.globalCompositeOperation = "destination-out";
    const g = ctx.createRadialGradient(q.x, q.y, r * (1 - eraser.soft) * 0.999, q.x, q.y, r);
    g.addColorStop(0, "rgba(0,0,0,1)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(q.x, q.y, r, 0, Math.PI * 2);
    ctx.fill();
  } else if (l.type === "video") {
    const g = ctx.createRadialGradient(q.x, q.y, r * (1 - eraser.soft) * 0.999, q.x, q.y, r);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(q.x, q.y, r, 0, Math.PI * 2);
    ctx.fill();
  } else if (l._orig) {
    ctx.beginPath();
    ctx.arc(q.x, q.y, r, 0, Math.PI * 2);
    ctx.clip();
    ctx.globalAlpha = 1 - eraser.soft * 0.6;
    ctx.drawImage(l._orig, 0, 0);
  }
  ctx.restore();
}
/* aperçu : le canvas posé exactement sur le calque (position, recadrage, rotation) */
function strokePreview(l, cv) {
  let wrapEl = overlay.querySelector(".erase-prev");
  if (!wrapEl) {
    wrapEl = document.createElement("div");
    wrapEl.className = "erase-prev";
    overlay.appendChild(wrapEl);
    wrapEl.appendChild(cv);
  }
  const pl = imgPlacement(l, cv.width, cv.height);
  Object.assign(wrapEl.style, { left: l.x * zoom + "px", top: l.y * zoom + "px", width: l.w * zoom + "px", height: l.h * zoom + "px", transform: l.rot ? `rotate(${l.rot}deg)` : "", opacity: l.opacity });
  Object.assign(cv.style, { left: pl.ox * zoom + "px", top: pl.oy * zoom + "px", width: pl.dw * zoom + "px", height: pl.dh * zoom + "px" });
  const g = svgEl.querySelector(`g[data-id="${l.id}"]`);
  if (g) g.style.visibility = "hidden";
}
const cloneMark = document.createElement("div");
cloneMark.className = "clone-mark";
overlay.appendChild(cloneMark);
const brushCur = document.createElement("div");
brushCur.className = "brush-cur";
overlay.appendChild(brushCur);
function updateBrushCursor() { brushCur.style.width = brushCur.style.height = eraser.size * zoom + "px"; brushCur.classList.toggle("restore", eraser.mode === "restore"); }
stage.addEventListener("pointermove", (e) => {
  if (!eraser.on) return;
  const p = cardPt(e);
  brushCur.style.left = p.x * zoom + "px";
  brushCur.style.top = p.y * zoom + "px";
  if (eraser.mode === "clone" && eraser.srcCard) {
    const sp = eraser.offCard ? { x: p.x + eraser.offCard.x, y: p.y + eraser.offCard.y } : eraser.srcCard;
    cloneMark.style.display = "block";
    cloneMark.style.left = sp.x * zoom + "px";
    cloneMark.style.top = sp.y * zoom + "px";
    cloneMark.style.width = cloneMark.style.height = eraser.size * zoom + "px";
  }
});
stage.addEventListener("pointerdown", async (e) => {
  if (!eraser.on || e.button !== 0) return;
  const l = byId(eraser.layerId);
  if (!l || (l.type !== "image" && l.type !== "video")) { setEraser(false); return; }
  e.preventDefault();
  e.stopPropagation();
  const isVid = l.type === "video";
  if (eraser.mode === "clone") {
    if (isVid) return;
    if (e.altKey) {
      eraser.srcCard = cardPt(e);
      eraser.offCard = null;
      cloneMark.style.display = "block";
      cloneMark.style.left = eraser.srcCard.x * zoom + "px";
      cloneMark.style.top = eraser.srcCard.y * zoom + "px";
      cloneMark.style.width = cloneMark.style.height = eraser.size * zoom + "px";
      renderInspector();
      toast("🪄 Source choisie — peins là où tu veux la recopier");
      return;
    }
    if (!eraser.srcCard) { toast("🪄 Alt + clic d'abord sur l'image pour choisir la source"); return; }
  }
  if (!isVid && !l.srcOrig) l.srcOrig = l.src;
  const cv = await eraseCanvases(l);
  let last = cardPt(e);
  if (eraser.mode === "clone") {
    if (!eraser.offCard) eraser.offCard = { x: eraser.srcCard.x - last.x, y: eraser.srcCard.y - last.y }; /* aligné : l'écart reste le même d'un trait à l'autre */
    const sn = document.createElement("canvas");
    sn.width = cv.width;
    sn.height = cv.height;
    sn.getContext("2d").drawImage(cv, 0, 0);
    l._snap = sn;
  }
  const srcOf = (pt) => (eraser.mode === "clone" ? toImgPx(l, cv, { x: pt.x + eraser.offCard.x, y: pt.y + eraser.offCard.y }) : null);
  let raf = 0;
  const live = () => { raf = 0; const slot = svgEl.querySelector(`.vslot[data-vid="${l.id}"]`); if (slot) applyVideoMask(slot, cv.toDataURL("image/png")); };
  dab(l, cv, toImgPx(l, cv, last), srcOf(last));
  if (isVid) live(); else strokePreview(l, cv);
  const mv = (ev) => {
    const p = cardPt(ev);
    const d = Math.hypot(p.x - last.x, p.y - last.y), step = Math.max(1, eraser.size / 5);
    for (let t = step; t <= d; t += step) { const pt = { x: last.x + ((p.x - last.x) * t) / d, y: last.y + ((p.y - last.y) * t) / d }; dab(l, cv, toImgPx(l, cv, pt), srcOf(pt)); }
    if (d >= step) last = p;
    if (isVid && !raf) raf = requestAnimationFrame(live);
  };
  const up = () => {
    window.removeEventListener("pointermove", mv);
    window.removeEventListener("pointerup", up);
    l._snap = null;
    if (isVid) l.mask = cv.toDataURL("image/png");
    else l.src = cv.toDataURL("image/webp", 0.95);
    overlay.querySelector(".erase-prev")?.remove();
    renderCanvas();
    commit();
    renderInspector();
  };
  window.addEventListener("pointermove", mv);
  window.addEventListener("pointerup", up);
}, true);
document.addEventListener("keydown", (e) => {
  if (e.target.closest && e.target.closest("input,textarea,select")) return;
  const l = selLayers()[0];
  if (e.key.toLowerCase() === "e" && !e.ctrlKey && !e.metaKey && l && (l.type === "image" || l.type === "video") && !l.locked) { e.preventDefault(); setEraser(!(eraser.on && eraser.layerId === l.id && eraser.mode === "erase"), l, "erase"); }
  if (e.key.toLowerCase() === "c" && !e.ctrlKey && !e.metaKey && l && l.type === "image" && !l.locked) { e.preventDefault(); e.stopPropagation(); setEraser(!(eraser.on && eraser.layerId === l.id && eraser.mode === "clone"), l, "clone"); }
  if (!eraser.on) return;
  if (e.key === "[") { eraser.size = Math.max(4, Math.round(eraser.size / 1.2)); updateBrushCursor(); renderInspector(); }
  if (e.key === "]") { eraser.size = Math.min(260, Math.round(eraser.size * 1.2)); updateBrushCursor(); renderInspector(); }
  if (e.key === "Escape") setEraser(false);
}, true);

/* ================= 🗂 PLUSIEURS CARTES (onglets) =================
   cards[i] = { id, snap (JSON du projet), hist, hIndex } ; `project` = la carte active, éditée en direct. */
let cards = [];
let activeCard = 0;
function newCardId() { return "c" + Math.random().toString(36).slice(2, 8); }
function syncActiveCard() {
  if (!cards[activeCard] || !project) return;
  cards[activeCard].snap = snapshot();
  cards[activeCard].hist = hist;
  cards[activeCard].hIndex = hIndex;
}
function loadCard(i) {
  const c = cards[i];
  const data = JSON.parse(c.snap);
  project = Object.assign({ finish: { grain: 0 }, uploads: [] }, data);
  project.layers = project.layers.map(withDefaults);
  migrate(project);
  project.cardId = c.id;
  activeCard = i;
  sel = [];
  if (c.hist && c.hist.length) { hist = c.hist; hIndex = c.hIndex; }
  else { hist = []; hIndex = -1; }
  if (plxPreview) plxApply(0, 0);
  render();
  if (!c.hist || !c.hist.length) commit();
  renderCardTabs();
}
function switchCard(i) {
  if (i === activeCard || !cards[i]) return;
  if (editing) endInlineEdit();
  if (commitTimer) { clearTimeout(commitTimer); commit(); }
  syncActiveCard();
  loadCard(i);
  scheduleSave();
}
function addCard(p, at = cards.length) {
  syncActiveCard();
  const id = newCardId();
  p.cardId = id;
  cards.splice(at, 0, { id, snap: JSON.stringify(p, (k, v) => (k.startsWith("_") ? undefined : v)), hist: null, hIndex: -1 });
  loadCard(at);
  scheduleSave();
}
function newCard() {
  const p = projectFromTemplate(TEMPLATES[0]);
  p.name = "Carte " + (cards.length + 1);
  addCard(p);
  toast("Nouvelle carte — choisis un modèle dans Styles ou importe tes calques");
}
function duplicateCard() {
  syncActiveCard();
  const p = JSON.parse(cards[activeCard].snap);
  p.name = (p.name || "Carte") + " copie";
  addCard(p, activeCard + 1);
  toast("Carte dupliquée");
}
function closeCard(i) {
  if (cards.length <= 1) { toast("Il faut garder au moins une carte"); return; }
  const name = (i === activeCard ? project.name : JSON.parse(cards[i].snap).name) || "cette carte";
  if (!confirm(`Fermer « ${name} » ? (pense à 💾 Enregistrer si tu veux la garder en fichier)`)) return;
  syncActiveCard();
  cards.splice(i, 1);
  const next = i < activeCard ? activeCard - 1 : i === activeCard ? Math.min(i, cards.length - 1) : activeCard;
  activeCard = -1;
  loadCard(next);
  scheduleSave();
}
function renderCardTabs() {
  const bar = $("#cardTabs");
  if (!bar) return;
  bar.innerHTML = "";
  cards.forEach((c, i) => {
    const name = i === activeCard ? project.name : (() => { try { return JSON.parse(c.snap).name; } catch (e) { return ""; } })();
    const t = h(`<div class="ctab ${i === activeCard ? "on" : ""}" draggable="true" title="${esc(name || "Carte")} — double-clic = renommer, glisser = réordonner"><span class="ct-n">${esc(name || "Carte " + (i + 1))}</span><button class="ct-x" title="Fermer la carte" aria-label="Fermer">×</button></div>`);
    t.addEventListener("click", (e) => { if (e.target.closest(".ct-x")) { closeCard(i); return; } switchCard(i); });
    t.addEventListener("auxclick", (e) => { if (e.button === 1) closeCard(i); });
    t.addEventListener("dblclick", (e) => {
      if (e.target.closest(".ct-x") || i !== activeCard) return;
      const n = t.querySelector(".ct-n");
      n.innerHTML = `<input value="${esc(project.name || "")}" />`;
      const inp = n.querySelector("input");
      inp.focus();
      inp.select();
      let done = false;
      const fin = (ok) => { if (done) return; done = true; if (ok) { project.name = inp.value.trim() || project.name; $("#docName").value = project.name; $("#metaName").textContent = project.name.toUpperCase(); commit(); } renderCardTabs(); };
      inp.addEventListener("keydown", (ev) => { ev.stopPropagation(); if (ev.key === "Enter") fin(true); if (ev.key === "Escape") fin(false); });
      inp.addEventListener("blur", () => fin(true));
      inp.addEventListener("click", (ev) => ev.stopPropagation());
    });
    t.addEventListener("dragstart", (e) => { e.dataTransfer.setData("text/card-tab", String(i)); });
    t.addEventListener("dragover", (e) => { if ([...e.dataTransfer.types].includes("text/card-tab")) e.preventDefault(); });
    t.addEventListener("drop", (e) => {
      const from = +e.dataTransfer.getData("text/card-tab");
      if (isNaN(from) || from === i) return;
      e.preventDefault();
      syncActiveCard();
      const activeId = cards[activeCard].id;
      const [m] = cards.splice(from, 1);
      cards.splice(i, 0, m);
      activeCard = cards.findIndex((c) => c.id === activeId);
      renderCardTabs();
      scheduleSave();
    });
    bar.appendChild(t);
  });
  const add = h(`<button class="ctab-add" title="Nouvelle carte">+</button>`);
  add.onclick = newCard;
  const dup = h(`<button class="ctab-add" title="Dupliquer la carte active (calques compris)">⧉</button>`);
  dup.onclick = duplicateCard;
  bar.append(add, dup);
  bar.querySelector(".ctab.on")?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

/* ================= démarrage ================= */
(async function init() {
  const ws = await idbGetE("workspace");
  if (ws && ws.cards && ws.cards.length) {
    cards = ws.cards.map((snap) => { let id; try { id = JSON.parse(snap).cardId; } catch (e) {} return { id: id || newCardId(), snap, hist: null, hIndex: -1 }; });
    activeCard = Math.min(ws.active || 0, cards.length - 1);
  } else {
    let saved = null;
    try { saved = JSON.parse((await idbGetE("editor")) || "null"); } catch (e) {}
    if (!saved) { try { saved = JSON.parse(localStorage.getItem(LS_KEY) || "null"); } catch (e) {} }
    const first = saved && saved.layers ? saved : projectFromTemplate(TEMPLATES[0]);
    cards = [{ id: first.cardId || newCardId(), snap: JSON.stringify(first), hist: null, hIndex: -1 }];
    activeCard = 0;
  }
  loadCard(activeCard);
  renderLibrary();
  renderStyles();
  saveDirty = false;
  $("#saveState").textContent = "✓ Enregistré sur cet appareil";
  zoomFit();
  /* état de l'interface : onglet de gauche, aperçu parallaxe, zoom */
  let ui = null;
  try { ui = JSON.parse(localStorage.getItem("cardstudio.editor.ui") || "null"); } catch (e) {}
  if (ui) {
    if (ui.tab) $(`.tabs button[data-tab="${ui.tab}"]`)?.click();
    if (ui.zoom) setZoom(ui.zoom);
    if (ui.plx) setPlxPreview(true);
  }
  /* re-mesure quand les polices web sont prêtes */
  document.fonts.ready.then(() => { renderCanvas(); renderStyles(); });
  document.fonts.addEventListener && document.fonts.addEventListener("loadingdone", () => renderCanvas());
})();
