# 🎴 Holo Card Studio

Outil 100 % local (HTML/CSS/JS vanilla, aucune dépendance) pour uploader ton
PNG de carte et lui appliquer les **effets holographiques 3D** des deux projets
de simeydotme, embarqués via [fyk0620/ribi-holo](https://github.com/fyk0620/ribi-holo) :

- **pokemon-cards-css** (Épée & Bouclier) : holo, reverse, cosmos, amazing, radiant, V, V full art,
  VMAX, VSTAR, trainer full art, rainbow, rainbow alt, secret rare (or), shiny rare/V/VMAX,
  trainer gallery…
- **pokemon-cards-151** (Écarlate & Violet) : double rare (ex), ultra rare (full art ex),
  illustration rare, special illustration rare, **hyper rare (or)**, **poké ball / master ball holo**…

Bouge la souris (ou le doigt / le gyroscope) sur la carte pour le rendu 3D.

## 🎴 Éditeur de cartes

**Card maker** (page d'accueil, `index.html`) — éditeur façon poster studio : modèles Outcome, calques, micrographics d'attaques / énergie / rareté, export PNG / SVG, aperçu holo. En ligne : <https://baynpsd.github.io/Card_Studio/>

**Carte holo** (`holo.html`) — visionneuse 3D : upload d'une carte, 30+ effets holo (SWSH + Écarlate & Violet).

## 💻 En local (sans internet pour le site)

1. Télécharge le repo (bouton vert **Code → Download ZIP**, puis dézippe) ou `git clone`.
2. **Windows** : double-clic sur `lancer-local.bat` → le navigateur s'ouvre sur `http://localhost:8080`. Ferme la fenêtre noire pour arrêter.
   **Mac / Linux** : double-clic sur `lancer-local.command` (ou `python3 -m http.server 8080`).
3. Ne pas ouvrir `index.html` directement par double-clic : le navigateur bloque alors l'export PNG/SVG.

## Lancer

- **Double-clic sur `index.html`** (fonctionne en `file://`), ou
- `python3 -m http.server` puis ouvrir <http://localhost:8000>
- **En ligne** : déployé automatiquement sur GitHub Pages →
  <https://baynpsd.github.io/Card_Studio/>

## Utilisation

1. **Images** : 4 slots (carte / masque / foil / dos), clic ou glisser-déposer —
   la carte par défaut est `img/card.webp` (neutre, comme ribi-holo), et le
   masque par défaut couvre **toute la carte** (`img/card_mask.webp`), donc
   l'effet s'applique sur toute la carte. Le **dos** (`img/card_back.webp`)
   apparaît à mi-rotation quand tu cliques la carte (spin 360° + zoom).
   Glisse aussi une image directement sur la carte.
2. **Choisir un effet** dans la liste (groupée SWSH / Écarlate-Violet).
3. **Réglages** : rotation max, intensité de l'éclat, taille, couleur de lueur,
   thème clair/sombre/système.
4. **Démo auto** (activée par défaut) / **Réinitialiser** / **Télécharger le
   rendu (PNG)** (export approximatif via html2canvas, nécessite internet ;
   sinon capture d'écran).

## Structure

```
index.html            page (UI en français)
css/cards.css         structure 3D + les deux moteurs d'effets (151 scopé sous .card.e151)
css/ui.css            habillage de l'interface (thème clair + sombre)
js/app.js             tilt 3D (springs), slots carte/masque/foil, masque auto, presets, export
img/foils/            vraies textures holo (ribi-holo, GPL-3.0)
img/card*.webp        carte/masque/foil/dos par défaut (ribi-holo)
licenses/             licences GPL-3.0 des projets d'origine
```

## Crédits & licences

- Effets CSS et logique d'interaction : [simeydotme/pokemon-cards-css](https://github.com/simeydotme/pokemon-cards-css)
  et [simeydotme/pokemon-cards-151](https://github.com/simeydotme/pokemon-cards-151) (GPL-3.0),
  embarqués via [fyk0620/ribi-holo](https://github.com/fyk0620/ribi-holo) (GPL-3.0).
- Textures (`img/foils/`, `img/card*.webp`) : ribi-holo. Voir `licenses/`.


## 🎥 Vidéo de l'effet (enregistrement sans curseur)
- **Card maker → Exporter → « 🎥 Vidéo de l'effet parallaxe »** : décor (galerie blanche + reflet, fond sombre, ou carte seule), durée 4–12 s, 1080p / 1440p / 4K, 30 ou 60 i/s. La carte suit un mouvement en « 8 » qui boucle parfaitement ; les calques vidéo restent animés. Rendu image par image, donc jamais de souris. Fichier MP4 (H.264) sur Chrome/Edge, sinon WebM.
- **Carte holo → « 🎥 Enregistrer une vidéo »** : la scène est recalculée directement (js/holo-rec.js, WebGL) : décor + carte inclinée en 3D avec reflets holo, parallaxe, calques vidéo et reflet au sol. Pas de fenêtre de partage, pas de curseur, seul l'emplacement de la scène est filmé. Mouvement huit / balayage / cercle, 1080p–4K.
- La vidéo exportée peut être redéposée dans le Card maker comme calque vidéo.

## 🏅 Raretés illustrées
- 9 emblèmes détourés (C, U, R, RR, SR, SAR, UR, HR, SSR) dans img/rarity/. Le calque « Rareté » est en style « Emblème illustré » par défaut : choix par vignettes dans l’inspecteur. Le style « Classique (texte + lauriers) » reste disponible. Les cartes existantes passent automatiquement aux emblèmes.
- Plaques gravées (C, U, R, RR, SR, SAR) : style « Plaque gravée ». Emblèmes et plaques ont des curseurs Teinte / Saturation / Luminosité (gardés à l’export).
- Vidéos encodées image par image (WebCodecs H.264 + mp4-muxer, js/vencode.js) : durée exacte, aucune saccade ; repli MediaRecorder. Plus de tache de lumière qui suit le curseur dans la vidéo holo.

## 🖼 Cadres épurés
- 6 cadres vectoriels légers (img/frames/*.svg) : Argent fin, Verre nacré, Nuit & or, Irisé pastel, Argent à coins, Double filet.
- 6 modèles « Épuré · … » (illustration pleine carte, voiles légers) dans Styles ; Bibliothèque → Cadres pour changer le cadre de n’importe quelle carte en un clic.
