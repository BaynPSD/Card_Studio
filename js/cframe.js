/* ==========================================================================================
   🖼 CADRE OUTCOME PERSONNALISABLE (vectoriel)
   Même silhouette que le cadre Outcome (onglet du haut + plaque du nom + onglet du numéro),
   mais chaque partie a sa couleur : bord, onglets, plaque du nom — style métal satiné ou
   plat « carte classique ». Coordonnées de la carte : 747 × 1038.
   ========================================================================================== */
const CF_PRESETS = {
  argent:   { label: "Argent satiné", style: "metal", border: "#c3c9d6", tab: "#16213f", foot: "#16213f", plate: "light", plateColor: "#f3f5f9", line: "#ffffff", nameColor: "#16213f" },
  jaune:    { label: "Classique jaune", style: "flat", border: "#f2c744", tab: "#1d2230", foot: "#1d2230", plate: "light", plateColor: "#fff8dc", line: "#fff3b0", nameColor: "#1d2230" },
  blanc:    { label: "Classique blanc", style: "flat", border: "#f3f2ee", tab: "#232a3b", foot: "#232a3b", plate: "color", plateColor: "#232a3b", line: "#ffffff", nameColor: "#ffffff" },
  noir:     { label: "Noir mat", style: "flat", border: "#17191f", tab: "#2c313f", foot: "#2c313f", plate: "glass", plateColor: "#ffffff", line: "#3d4354", nameColor: "#ffffff" },
  nuit:     { label: "Nuit & or", style: "flat", border: "#121a3d", tab: "#c9a14a", foot: "#c9a14a", plate: "color", plateColor: "#f6e7b8", line: "#e8c878", nameColor: "#121a3d" },
  rouge:    { label: "Rouge vif", style: "flat", border: "#c4313b", tab: "#1d1f26", foot: "#1d1f26", plate: "light", plateColor: "#fff4ef", line: "#ff8a8a", nameColor: "#1d1f26" },
  vert:     { label: "Vert forêt", style: "flat", border: "#2f6b4a", tab: "#14241c", foot: "#14241c", plate: "light", plateColor: "#eef7ef", line: "#9fd8b2", nameColor: "#14241c" },
  violet:   { label: "Violet", style: "flat", border: "#6e4bb8", tab: "#1c1533", foot: "#1c1533", plate: "glass", plateColor: "#ffffff", line: "#c9b4ff", nameColor: "#ffffff" },
  holo:     { label: "Nacre irisée", style: "pearl", border: "#e9e4f7", tab: "#24204a", foot: "#24204a", plate: "glass", plateColor: "#ffffff", line: "#ffffff", nameColor: "#ffffff" },
  sansplaque: { label: "Argent · onglet plein", style: "metal", border: "#c3c9d6", tab: "#16213f", foot: "#16213f", plate: "none", plateColor: "#ffffff", line: "#ffffff", nameColor: "#ffffff" },
};
function cfHex(h) { h = String(h || "#000").replace("#", ""); if (h.length === 3) h = h.split("").map((c) => c + c).join(""); const n = parseInt(h.slice(0, 6), 16) || 0; return [n >> 16, (n >> 8) & 255, n & 255]; }
function cfMix(a, b, t) { const A = cfHex(a), B = cfHex(b); return "#" + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, "0")).join(""); }
function cfLum(h) { const [r, g, b] = cfHex(h); return (0.299 * r + 0.587 * g + 0.114 * b) / 255; }

const CF = {
  outer: "M55 0H692A55 58 0 0 1 747 58V992A48 46 0 0 1 699 1038H48A48 46 0 0 1 0 992V58A55 58 0 0 1 55 0Z",
  /* fenêtre (illustration) : encoche du haut à gauche, encoche du numéro en bas */
  win: "M40 97H318C345 97 352 47 388 47H705A24 24 0 0 1 729 71V992A22 22 0 0 1 707 1014H540C514 1014 512 1003 488 1003H234C206 1003 204 978 178 978H40A22 22 0 0 1 18 956V119A22 22 0 0 1 40 97Z",
  tab: "M18 18H206C194 18 186 24 178 33L128 97H18Z",
  plate: "M142 97L190 41C197 33 204 29 216 29H362C376 29 384 36 390 47C352 47 345 97 318 97Z",
  tabFull: "M18 18H362C376 18 386 34 390 47C352 47 345 97 318 97H18Z",
  foot: "M18 978H178C204 978 206 1003 234 1003C240 1003 242 1010 242 1020H18Z",
};

function cframeMarkup(l, idp, defs) {
  const k = idp + "-cf-" + l.id, P = l;
  const B = P.border || "#c3c9d6", T = P.tab || "#16213f", F = P.foot || T, L = P.line || "#ffffff";
  const st = P.style || "metal";
  /* peinture du bord */
  let bord;
  if (st === "metal") {
    defs.push(`<linearGradient id="${k}-b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${cfMix(B, "#ffffff", 0.65)}"/><stop offset=".22" stop-color="${B}"/><stop offset=".42" stop-color="${cfMix(B, "#ffffff", 0.45)}"/><stop offset=".6" stop-color="${cfMix(B, "#000000", 0.12)}"/><stop offset=".8" stop-color="${cfMix(B, "#ffffff", 0.4)}"/><stop offset="1" stop-color="${B}"/></linearGradient>`);
    bord = `url(#${k}-b)`;
  } else if (st === "pearl") {
    defs.push(`<linearGradient id="${k}-b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffe3f3"/><stop offset=".25" stop-color="#e3dcff"/><stop offset=".5" stop-color="#d8f1ff"/><stop offset=".75" stop-color="#e2fbef"/><stop offset="1" stop-color="#fff1d6"/></linearGradient>`);
    bord = `url(#${k}-b)`;
  } else {
    defs.push(`<linearGradient id="${k}-b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${cfMix(B, "#ffffff", 0.08)}"/><stop offset="1" stop-color="${cfMix(B, "#000000", 0.08)}"/></linearGradient>`);
    bord = `url(#${k}-b)`;
  }
  defs.push(`<clipPath id="${k}-o"><path d="${CF.outer}"/></clipPath>`);
  defs.push(`<linearGradient id="${k}-t" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${cfMix(T, "#ffffff", 0.06)}"/><stop offset="1" stop-color="${cfMix(T, "#000000", 0.15)}"/></linearGradient>`);
  defs.push(`<linearGradient id="${k}-f" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${cfMix(F, "#ffffff", 0.06)}"/><stop offset="1" stop-color="${cfMix(F, "#000000", 0.15)}"/></linearGradient>`);
  let plate = "";
  const pc = P.plateColor || "#f3f5f9";
  if (P.plate === "light" || P.plate === "color") {
    defs.push(`<linearGradient id="${k}-p" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${cfMix(pc, "#ffffff", P.plate === "light" ? 0.5 : 0.12)}"/><stop offset="1" stop-color="${cfMix(pc, "#000000", P.plate === "light" ? 0.04 : 0.1)}"/></linearGradient>`);
    plate = `<path d="${CF.plate}" fill="url(#${k}-p)"/><path d="${CF.plate}" fill="none" stroke="${cfMix(pc, "#000000", 0.35)}" stroke-opacity=".45" stroke-width="1.2"/>`;
  } else if (P.plate === "glass") {
    plate = `<path d="${CF.plate}" fill="${pc}" fill-opacity=".16"/><path d="${CF.plate}" fill="none" stroke="#ffffff" stroke-opacity=".55" stroke-width="1.4"/>`;
  }
  const flat = st !== "metal";
  const edge = flat ? `<path d="${CF.win}" fill="none" stroke="${L}" stroke-opacity=".9" stroke-width="2.4"/>`
    : `<path d="${CF.win}" fill="none" stroke="#ffffff" stroke-opacity=".75" stroke-width="2"/><path d="${CF.win}" fill="none" stroke="#2a3350" stroke-opacity=".35" stroke-width="1" transform="translate(0 1.5)"/>`;
  const sheen = st === "metal" ? `<path d="${CF.outer}" fill="none" stroke="#ffffff" stroke-opacity=".6" stroke-width="2"/>` : `<path d="${CF.outer}" fill="none" stroke="${cfMix(B, "#000000", 0.35)}" stroke-opacity=".5" stroke-width="2"/>`;
  return `<g clip-path="url(#${k}-o)">`
    + `<path fill-rule="evenodd" fill="${bord}" d="${CF.outer} ${CF.win}"/>`
    + `<path d="${P.plate === "none" ? CF.tabFull : CF.tab}" fill="url(#${k}-t)"/>`
    + `<path d="${CF.foot}" fill="url(#${k}-f)"/>`
    + plate + edge + sheen + `</g>`;
}
