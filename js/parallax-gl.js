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
    frustum(l, r, b, t, n, f) {
      const o = new Array(16).fill(0);
      o[0] = 2 * n / (r - l); o[5] = 2 * n / (t - b);
      o[8] = (r + l) / (r - l); o[9] = (t + b) / (t - b);
      o[10] = -(f + n) / (f - n); o[11] = -1; o[14] = -(2 * f * n) / (f - n);
      return o;
    },
  };

  // Le rotateur du studio incline toute la fenêtre. La caméra ne déplace
  // que son contenu, dans le repère du cadre. Unité = largeur de carte.
  const D = 2.6, ZOOM = 1.07;
  const place = `
    uniform mat4 uMvp;
    uniform float uZoom;
    vec4 place(vec2 card, float z) {
      vec2 xy = (card - .5) * vec2(1., -${CARD_ASPECT}) * uZoom;
      return uMvp * vec4(xy * (1. - z / 2.6), z, 1.);
    }`;
  const vertex = `#version 300 es
    layout(location=0) in vec2 aPos;
    ${place}
    uniform vec4 uMesh;
    uniform vec2 uDepth, uGrad;
    out vec2 uv;
    out float depth;
    void main() {
      uv = mix(uMesh.xy, uMesh.zw, aPos);
      depth = mix(uDepth.x, uDepth.y, smoothstep(uGrad.x,uGrad.y,uv.y));
      gl_Position = place(uv, depth);
    }`;
  const fragment = `#version 300 es
    precision highp float;
    uniform sampler2D uTex;
    uniform vec4 uRect;
    uniform vec2 uWindow, uSize;
    uniform float uTime, uWarp, uTw, uOpacity, uDof, uShock;
    uniform bool uDepthPass, uOutside;
    in vec2 uv;
    in float depth;
    out vec4 color;
    void main() {
      vec2 screen = abs(gl_FragCoord.xy - uWindow*.5) / (.5*uSize);
      if (uOutside && max(screen.x, screen.y) <= 1.) discard;
      vec2 p = uv;
      float t = uTime;
      if (uWarp > 0.) {
        // Advection lente : une dérive d'ensemble et deux courants locaux.
        vec2 flow = vec2(sin(p.y*13.+t+1.6*sin(p.x*7.-t)),
                         .6*sin(p.x*11.-t+1.4*cos(p.y*6.+t)));
        p += uWarp * (flow + vec2(1.2*sin(t+p.y*4.), .32*cos(t*2.+p.x*5.)));
      }
      if (uShock > 0.) {
        vec2 v = (p - vec2(.509, .03271))*vec2(1.,1.3896);
        float age = mod(t,3.14159265);
        float ring = (length(v) - age*1.35)/.032;
        p -= v / max(.001,length(v)) * .012 * exp(-ring*ring-age*3.) * uShock;
      }
      vec2 st = (p - uRect.xy) / uRect.zw;
      float bias = uDof * max(0.,abs(depth)-.1)*2.1;
      color = texture(uTex, clamp(st,0.,1.),bias) * uOpacity;
      if (uTw > 0.) {
        float h=fract(sin(dot(floor(uv*vec2(150.,209.)),vec2(127.1,311.7)))*43758.5453);
        color *= 1.-uTw*(.5+.5*sin(t*(3.+floor(h*7.))+h*60.));
      }
      if (uDepthPass && color.a < .5) discard;
    }`;
  const dustVertex = `#version 300 es
    ${place}
    layout(location=0) in vec4 center;
    layout(location=1) in vec4 atlas;
    layout(location=2) in vec3 seed;
    layout(location=3) in vec2 corner;
    uniform float uTime, uScale, uWidth;
    uniform bool uSprites, uOuter;
    out vec2 st;
    out float brightness;
    void main(){
      vec2 q=corner;
      float t=uTime, a=seed.y*42., b=seed.z*33.;
      vec2 drift=vec2(sin(t+a)+.5*sin(2.*t+b),cos(t+b)+.5*cos(2.*t+a));
      vec2 uv=center.xy + drift * (.004 + .006*seed.y) * vec2(1.,.72);
      if(uOuter) {
        uv.x = center.x < .5 ? -.023*seed.z : 1.+.023*seed.z;
        uv.x += drift.x*.016;
      }
      float angle=.32*sin(t+a);
      vec2 size=center.zw*vec2(1.,1.3896);
      if(uSprites) uv+=mat2(cos(angle),sin(angle),-sin(angle),cos(angle))*((q-.5)*size)*vec2(1.,.72);
      gl_Position=place(uv,seed.x*uScale);
      gl_PointSize=clamp(center.z*uWidth,1.3,9.);
      st=mix(atlas.xy,atlas.zw,q);
      brightness=.77+.23*sin(t*(2.+floor(seed.z*4.))+a);
    }`;
  const dustFragment = `#version 300 es
    precision highp float;
    uniform sampler2D uTex;
    uniform bool uSprites;
    uniform float uOpacity;
    in vec2 st;
    in float brightness;
    out vec4 color;
    void main(){
      if(uSprites) color=texture(uTex,st);
      else {
        vec2 d=gl_PointCoord-.5;
        color=vec4(.45,1.,.91,1.)*exp(-dot(d,d)*19.);
      }
      color*=brightness*uOpacity;
    }`;
  const fullscreen = `#version 300 es
    out vec2 uv;
    void main(){
      uv=vec2((gl_VertexID << 1)&2,gl_VertexID&2);
      gl_Position=vec4(uv*2.-1.,0.,1.);
    }`;
  const blur = `#version 300 es
    precision highp float;
    uniform sampler2D uTex;
    uniform vec2 uStep;
    uniform bool uExtract;
    in vec2 uv;
    out vec4 color;
    void main(){
      vec3 sum=vec3(0.);
      for(int i=-3;i<=3;i++){
        vec3 c=texture(uTex,uv+float(i)*uStep).rgb;
        float l=max(c.r,max(c.g,c.b));
        if(uExtract)c*=max(l-.8,0.)/max(l,.001);
        sum+=c*exp(-float(i*i)*.24);
      }
      color=vec4(sum*.28,1.);
    }`;
  const ecosystem = new URLSearchParams(location.search).has("orbit");
  const orbitMode = new URLSearchParams(location.search).get("orbit");
  const relay = orbitMode === "relay";
  const constellation = orbitMode === "stars";
  const design=["crown","horizon","skyline","whale","summit","gravity","veil","imprint","bull","pearls","shards"].indexOf(orbitMode);
  const crown=design>=0 ? 0 : ["crown","solstice","abyss","atlas","nova","aurora"].indexOf(orbitMode);
  const study=crown>=0 ? 2 : ["moons","crown","comets","facets","iris","crystals","mirage","infinity"].indexOf(orbitMode)+1;

  // La nébuleuse est calculée une fois. Les trois profondeurs dérivent ensuite
  // à des vitesses différentes sur une boucle fermée, sans faire scintiller le grain.
  // Cétacé à l'encre. Les deux nageoires et les lobes de la queue
  // suivent la vague du dos avec des déphasages distincts.
  function whaleAtlas(){
    const atlas=document.createElement("canvas");
    atlas.width=1440;
    atlas.height=600;
    const c=atlas.getContext("2d");
    let seed=291;
    const random=()=> (seed=seed*16807%2147483647)/2147483647;
    const flecks=Array.from({length:1450},()=>[random()*1160-580,random()*280-140,random()**4]);
    return {atlas,paint(t){
      c.setTransform(1,0,0,1,720,300);
      c.clearRect(-720,-300,1440,600);
      const tail=Math.sin(t*3)*72, fin=Math.sin(t*3-1.6)*54;
      const paint=(path,fill,stroke,width)=>{
        const shape=new Path2D(path);
        if(fill){c.fillStyle=fill;c.fill(shape);}
        c.strokeStyle=stroke;c.lineWidth=width;c.stroke(shape);
        return shape;
      };
      const ink="#031419", edge="#66efd5";
      const gradient=c.createLinearGradient(0,-118,15,118);
      ["#74e6d3","#104144","#031118","#092d32","#4dc2b8"].forEach((col,i)=>gradient.addColorStop(i/4,col));
      paint(`M-173 42 Q-180 145 -370 ${181-fin} Q-303 100 -266 21Z`,ink,"#297976",2);
      const body=paint(`M-551 -21 Q-529 -84 -327 -108 Q-186 -130 -27 -80
        Q78 -45 133 -67 Q125 -48 104 -39 Q260 ${7+tail*.42} 414 ${tail-32}
        Q435 ${tail-110} 554 ${tail-157} Q493 ${tail-90} 503 ${tail-23}
        Q535 ${tail+22} 600 ${tail+65} Q485 ${tail+53} 416 ${tail+3}
        C225 ${tail+37} 48 73 -153 103 Q-365 148 -511 37 Q-559 3 -551 -21Z`,gradient,edge,2);
      c.save();c.clip(body);
      // Fines veines sous la peau, entraînées par le mouvement de la queue.
      for(let j=0;j<28;j++){
        const depth=j*3.1;
        paint(`M-552 -17 C-404 ${-171+depth} -184 ${-122+depth} 35 ${-65+depth}
          Q246 ${tail*.5+depth*.45} 462 ${tail-36+depth*.6}`,null,"#7cebd627",.9);
      }
      for(const [x,y,a] of flecks){
        c.fillStyle="rgba(146,255,234,"+(.08+.76*a)+")";
        c.fillRect(x,y,1+a*2,1+a*2);
      }
      for(let i=0;i<17;i++){
        paint(`M-554 -17 Q-430 ${176-i*7} -103 ${117-i*5} Q175 ${48-i*4} 450 ${tail-i*2}`,null,"#5de3cf66",1.3);
      }
      paint("M-550 -18 Q-431 22 -322 -3",null,"#010b10",6);
      paint("M-550 -21 Q-431 19 -322 -6",null,edge,1.8);
      c.restore();
      paint(`M-211 17 Q-133 24 52 ${189+fin} Q-113 ${178+fin} -245 37`,gradient,edge,2);
      for(let i=0;i<6;i++)paint(`M-211 34 Q-106 ${68+i*11+fin*.45} 44 ${186+fin}`,null,"#48cbb99c",1.4);
      c.fillStyle="#aaffed";c.shadowColor=edge;c.shadowBlur=14;
      c.beginPath();c.arc(-299,1,5,0,2*Math.PI);c.fill();c.shadowBlur=0;
    }};
  }
  function deepSpace(){
    let seed=217;
    const random=()=> (seed=seed*16807%2147483647)/2147483647;
    const field=Float32Array.from({length:65536},()=>random()-.5);
    function noise(x,y){
      const i=Math.floor(x), j=Math.floor(y);
      let a=x-i,b=y-j;
      a*=a*(3-2*a); b*=b*(3-2*b);
      const n=(i+256*j)&65535;
      return (1-b)*((1-a)*field[n]+a*field[(n+1)&65535])
          + b*((1-a)*field[(n+256)&65535]+a*field[(n+257)&65535]);
    }
    function cloud(x,y){
      let sum=0, amplitude=1;
      for(let i=0;i<7;i++){
        sum+=amplitude*noise(x,y);
        const next=x*1.72-y*1.21;
        y=y*1.72+x*1.21; x=next;
        amplitude*=.61;
      }
      return sum;
    }
    const layers=[0,1,2].map(()=>{
      const c=document.createElement("canvas");
      c.width=960; c.height=1200;
      return c;
    });
    const ctx=layers[0].getContext("2d");
    const pixels=ctx.createImageData(960,1200);
    for(let y=0;y<1200;y++){
      for(let x=0;x<960;x++){
        const u=x/960,v=y/960,i=4*(x+y*960);
        const w=cloud(4*u+7,4*v);
        const filaments=cloud(13*u+1.6*w,15*v+w);
        const bend=.16*w+.055*filaments;
        const lower=v-1.29+.48*u+bend;
        const upper=v-.32+.41*u-bend;
        const band=Math.min(Math.abs(lower),Math.abs(upper));
        const fog=Math.exp(-band*12)*(1+filaments)*(1+filaments);
        const vein=Math.exp(-band*86)*(.8+w);
        const density=(fog*.52+vein*.95)*(.65+.65*random());
        pixels.data[i]=1+9*density;
        pixels.data[i+1]=4+40*density;
        pixels.data[i+2]=8+37*density;
        pixels.data[i+3]=255;
      }
    }
    ctx.putImageData(pixels,0,0);
    layers.forEach((layer,z)=>{
      const c=layer.getContext("2d");
      for(let i=0;i<[5400,960,128][z];i++){
        const x=random()*960,y=random()*1200;
        const r=(.24+.85*random()**3)*[.8,1.3,1.85][z];
        if(r>1.3){
          const halo=c.createRadialGradient(x,y,0,x,y,7*r);
          halo.addColorStop(0,"rgba(92,255,225,.32)");
          halo.addColorStop(1,"rgba(13,204,182,0)");
          c.fillStyle=halo;c.fillRect(x-7*r,y-7*r,14*r,14*r);
        }
        c.fillStyle="rgba(193,255,244,"+(.15+random()*.72)+")";
        c.beginPath();c.arc(x,y,r,0,2*Math.PI);c.fill();
      }
    });
    // Limbes de la planète. Le relief est échantillonné sur une sphère
    // pour comprimer les nuages à l'horizon.
    const planet=document.createElement("canvas");
    planet.width=620; planet.height=410;
    const surface=planet.getContext("2d");
    const image=surface.createImageData(620,410);
    for(let y=0;y<410;y++){
      for(let x=0;x<620;x++){
        const nx=(x-596)/472, ny=(y-554)/472;
        const edge=Math.hypot(nx,ny)-1;
        if(edge>.16)continue;
        const nz=Math.sqrt(Math.max(0,1-nx*nx-ny*ny));
        const sun=Math.exp(-((nx+.69)**2)*13);
        const fog=Math.exp(-Math.abs(edge)*37);
        const rim=Math.exp(-((edge*255)**2));
        const rock=cloud(nx*16+nz*4,ny*18+nz*10);
        const detail=cloud(nx*38+rock*2,ny*46+nz*20);
        const vapor=Math.max(0,.35+rock+detail*.36);
        const light=(.15+.85*sun)*(rim*.67+fog*.32+
          (edge<0 ? vapor*Math.exp(edge*10)*.51 : 0));
        const i=4*(x+y*620);
        image.data[i]=1+light*69;
        image.data[i+1]=4+light*215;
        image.data[i+2]=7+light*195;
        image.data[i+3]=255*(edge<0?1:Math.min(1,fog*3));
      }
    }
    surface.putImageData(image,0,0);
    return (target,t)=>{
      layers.forEach((layer,z)=>{
        const d=[.008,.02,.036][z];
        target.drawImage(layer,-.05+d*Math.sin(t+z),-.0625+d*Math.cos(t+z),1.1,1.375);
      });
      target.save();
      target.globalCompositeOperation="source-over";
      const px=.455+.014*Math.sin(t), py=.859+.009*Math.cos(t);
      target.drawImage(planet,px,py,.62,.41);
      // L'étoile de droite découvre un bref lever de lumière sur l'horizon.
      const seconds=t*28/(2*Math.PI);
      const dawn=Math.exp(-(((seconds-23.4)/1.32)**2));
      if(dawn>.001){
        const a=-2.51+.032*(seconds-23.4);
        target.translate(px+.596+.472*Math.cos(a),py+.554+.472*Math.sin(a));
        target.rotate(a+Math.PI/2);
        target.globalCompositeOperation="lighter";
        const light=target.createRadialGradient(0,0,0,0,0,.06);
        light.addColorStop(0,"rgba(122,255,225,"+.78*dawn+")");
        light.addColorStop(.21,"rgba(28,253,210,"+.32*dawn+")");
        light.addColorStop(1,"rgba(4,194,163,0)");
        target.scale(1.55,.47);
        target.fillStyle=light;
        target.fillRect(-.06,-.06,.12,.12);
      }
      target.restore();
    };
  }

  // Ciel continu, partagé par la scène et l'export. Coordonnées en largeur de scène.
  function makeCrownSky(){
    const canvas=document.createElement("canvas");
    canvas.width=864;
    canvas.height=1080;
    const ctx=canvas.getContext("2d");
    ctx.scale(864,864);
    ctx.globalCompositeOperation="lighter";
    const colors=["35,246,191","255,168,75","20,158,253","84,226,222","166,76,255"];
    const tint=colors[crown] || colors[0];
    const space=crown===0 ? deepSpace() : null;
    function glow(x,y,r,alpha,rgb=tint){
      const gradient=ctx.createRadialGradient(x,y,0,x,y,r);
      gradient.addColorStop(0,"rgba("+rgb+","+alpha+")");
      gradient.addColorStop(1,"rgba("+rgb+",0)");
      ctx.fillStyle=gradient;
      ctx.fillRect(x-r,y-r,2*r,2*r);
    }
    // Trajectoires en arrière-plan, loin de l'axe de la mèche.
    const meteors=[
      {start:1.0, duration:1.45, x:.96, y:.019, dx:-.39, dy:.158},
      {start:10.4, duration:1.15, x:.29, y:.39, dx:-.28, dy:.23},
      {start:21.3, duration:1.6, x:1.03, y:.54, dx:-.29, dy:.19}
    ];
    function night(seconds){
      for(const m of meteors){
        const u=(seconds-m.start)/m.duration;
        if(u<=0 || u>=1) continue;
        const x=m.x+m.dx*u, y=m.y+m.dy*u;
        const light=Math.sin(Math.PI*u)**2;
        const tail=Math.min(.36,u)*(1-.44*u);
        const tx=x-tail*m.dx, ty=y-tail*m.dy;
        const streak=ctx.createLinearGradient(tx,ty,x,y);
        streak.addColorStop(0,"rgba(35,246,191,0)");
        streak.addColorStop(.72,"rgba(70,237,204,"+light*.32+")");
        streak.addColorStop(1,"rgba(151,255,230,"+light*.86+")");
        ctx.strokeStyle=streak;
        ctx.lineWidth=.00135;
        ctx.beginPath();ctx.moveTo(tx,ty);ctx.lineTo(x,y);ctx.stroke();
        glow(x,y,.012,light*.22);
        glow(x,y,.0036,light*.92,"153,255,231");
      }
    }
    let last=-1;
    function render(t){
      const tick=Math.floor(t*840/(2*Math.PI));
      if(last===tick)return canvas;
      last=tick;
      t=tick*2*Math.PI/840;
      ctx.clearRect(0,0,1,1.25);
      if(crown===0){
        space(ctx,t);
        night(tick/30);
        return canvas;
      }
      ctx.save();
      if(crown===5){
        // Voiles d'aurore superposés, dessinés de la crête vers le ciel.
        for(let band=0;band<2;band++){
          for(let j=0;j<90;j++){
            const s=j/90;
            ctx.beginPath();
            for(let k=0;k<=100;k++){
              const x=k/100;
              const y=.18+.54*band+.095*Math.sin(6*x+t+band)+.04*Math.sin(15*x-2*t+s)
                -.24*s+.047*Math.sin(9*x+2*t+s*2);
              ctx.lineTo(x+.09*s,y);
            }
            ctx.strokeStyle="rgba("+tint+","+(.036*(1-s)**3*(1-.5*band))+")";
            ctx.lineWidth=.009;
            ctx.stroke();
          }
        }
      }else if(crown===1){
        glow(.1+.08*Math.sin(t),.25,.48,.21);
        glow(.93,.85,.39,.09);
      }else if(crown===2){
        glow(.53,.02,.72,.24);
        for(let k=0;k<32;k++){
          const x=k/30+.09*Math.sin(t+k);
          const beam=ctx.createLinearGradient(0,0,0,.84);
          beam.addColorStop(0,"rgba("+tint+",.065)");
          beam.addColorStop(1,"rgba("+tint+",0)");
          ctx.fillStyle=beam;
          ctx.beginPath();
          ctx.moveTo(x,0);
          ctx.lineTo(x+.011,0);
          ctx.lineTo(1.6*x-.2,.84);
          ctx.lineTo(1.6*x-.31,.84);
          ctx.fill();
        }
      }else if(crown===3){
        ctx.translate(.5,.315);
        ctx.rotate(.13*Math.sin(t));
        ctx.strokeStyle="rgba("+tint+",.21)";
        ctx.lineWidth=.0008;
        for(const r of [.417,.428,.563]){
          ctx.beginPath();ctx.arc(0,0,r,0,2*Math.PI);ctx.stroke();
        }
        for(let j=0;j<120;j++){
          ctx.rotate(Math.PI/60);
          ctx.beginPath();ctx.moveTo(.43,0);ctx.lineTo(j%5?.436:.453,0);ctx.stroke();
          if(j%10===0)glow(.417,0,.005,.85);
        }
      }else{
        for(let k=0;k<12;k++){
          const a=k*2.4+.34*Math.cos(2*t+k);
          glow(.5+.48*Math.cos(a),.45+.47*Math.sin(a),.33,.094,k%3?tint:"41,108,236");
        }
      }
      ctx.restore();
      for(let j=0;j<52;j++){
        const x=(j*.61803)%1+.019*Math.cos(t+j);
        const y=(j*.399)%1+.028*Math.sin(2*t+j);
        const alpha=.27+.18*Math.cos(3*t+j);
        if(crown===2){
          ctx.lineWidth=.0009;
          ctx.strokeStyle="rgba("+tint+","+alpha+")";
          ctx.beginPath();ctx.arc(x,y,.002+.006*(j%5)/4,0,Math.PI*2);ctx.stroke();
        }else{
          glow(x,y,.0035,alpha);
          if(j%7===0)glow(x,y,.017,alpha*.3);
        }
      }
      return canvas;
    }
    return {canvas,render};
  }
  const eclipse = ecosystem || new URLSearchParams(location.search).has("eclipse");
  // L'ordre correspond aux canaux du masque GLSL. Chaque gravure garde sa place.
  const marks = [
    "hyperlend.webp","kinetiq.png","felix-vaults.webp","unit.webp","borsa.png","xyz.webp",
    "project-x.webp","hyperbeat-earn.webp","hypurrfi.webp","ventuals.webp","based.png","morpho-blue.webp",
    "intel.svg","metamask-wallet.webp","trust-wallet-wallet.webp","phantom-wallet.webp","rabby-wallet.webp","rysk.webp",
    "papertrade.png","outcome.png"
  ];
  const procession=[19,18,3,4,12,1,13,5,0,2,14,7,9,16,6,11,15,17,10,8];
  // Chaque emplacement termine son propre cycle, même avec un nombre impair de projets.
  function slotCount(slot,total){
    return Math.ceil((procession.length-slot)/total);
  }
  function slotMark(slot,total,step){
    const count=slotCount(slot,total);
    return procession[slot+total*((step%count+count)%count)];
  }
  // Répartir les signes sur la partie visible de l'ellipse. Le retour se fait
  // derrière l'astre, avec un peu plus de vitesse aux extrémités comprimées.
  function placeMarks(out,visibility,t) {
    procession.forEach((id,i)=>{
      visibility[id]=1;
      if(relay){
        // Deux arcs opposés. Les entrées sont décalées d'un demi-cran.
        const side=i%2 ? -1 : 1;
        const period=slotCount(i%2,2);
        const age=((t/(2*Math.PI)*period+(i-2)*.5+.25+period/2)%period)-period/2;
        const fade=Math.max(0,Math.min(1,(1.27-Math.abs(age))/.54));
        visibility[id]=fade*fade*(3-2*fade);
        const angle=age*.92;
        out[2*id]=side*Math.cos(angle);
        out[2*id+1]=side*Math.sin(angle);
        return;
      }
      const phase=t+2*Math.PI*(i-2.5)/procession.length;
      const x=Math.atan2(Math.sin(phase),Math.cos(phase));
      const angle=Math.max(-Math.PI,Math.min(Math.PI,1.86*x-.18*Math.sin(2*x)));
      out[2*id]=Math.sin(angle);
      out[2*id+1]=Math.cos(angle);
    });
  }
  // Chaque étoile conserve sa position pendant le passage d'un signe au suivant.
  function placeStars(nodes,t,x,y){
    const anchors=[[-.39,-.126],[-.231,-.015],[-.365,.143],
                   [.255,-.195],[.395,-.057],[.26,.105]];
    anchors.forEach(([px,py],i)=>{
      const step=t*slotCount(i,6)/(2*Math.PI)+(i*5%6)/6+.14;
      const age=step-Math.floor(step);
      const fade=Math.min(1,Math.min(age,1-age)*7);
      const drift=t+i*2.39;
      nodes[4*i]=px+.018*Math.sin(drift)+x*.018;
      nodes[4*i+1]=py+.014*Math.cos(drift)+y*.012;
      nodes[4*i+2]=slotMark(i,6,Math.floor(step));
      nodes[4*i+3]=fade*fade*(3-2*fade);
    });
  }
  // Les six emplacements se partagent les signes. Les transitions sont
  // décalées pour garder un point de lecture stable pendant chaque relais.
  function placeStudy(nodes,t) {
    const count=study===4 ? 6 : [2,3,8].includes(study) ? 4 : 2;
    for(let i=0;i<count;i++){
      const side=i%2 ? 1 : -1;
      const row=Math.floor(i/2);
      const total=study===4 ? 6 : 2;
      const clock=t*slotCount(i%total,total)/(2*Math.PI);
      let step=clock+.28+(side>0?.47:0);
      if(study===2 && (design===2 || design===10)) step=clock*.5+.28+(side>0?.47:0)+row*.5;
      if(study===4) step=clock+.26+i/6;
      const age=step-Math.floor(step);
      let index=Math.floor(step);
      let x=side,y=age;
      if(study===1){
        // Deux lunes opposées oscillent sur les extrémités de l'anneau.
        const a=.68*Math.sin(2*t+.45);
        x=side*Math.cos(a);
        y=side*Math.sin(a);
      }else if(study===2 || study===3 || study===8){
        // Deux voisins par côté. Le premier prend le relais du second.
        if(study===2 && (design===2 || design===10)) index=2*index+row;
        else index-=row;
        y=(age+row)*.5;
      }else if(study===4){
        y=(row-1)*.434+.031*Math.sin(2*t+row+side);
      }
      const k=i*4;
      nodes[k]=x;
      nodes[k+1]=y;
      nodes[k+2]=slotMark(i%total,total,index);
      nodes[k+3]=age;
    }
  }
  async function loadMarks(gl) {
    const sheet=document.createElement("canvas");
    sheet.width=1024;
    sheet.height=1280;
    const ctx=sheet.getContext("2d");
    await Promise.all(marks.map(async (name,i)=>{
      const url="img/monolithe/orbit/"+name;
      const source=name.endsWith(".svg") ? new Image() : await imageSource(url);
      if(source instanceof HTMLImageElement && !source.src){
        source.src=url;
        await source.decode();
      }
      ctx.drawImage(source,(i%4)*256,Math.floor(i/4)*256,256,256);
      source.close?.();
    }));
    return texture(gl,sheet);
  }
  const composite = `#version 300 es
    precision highp float;
    const bool orbital = ${eclipse ? "true" : "false"};
    uniform bool uNetwork;
    uniform sampler2D uMarks;
    uniform vec2 uCenters[${marks.length}];
    uniform float uVisibility[${marks.length}];
    uniform vec4 uStars[6];
    const int study = ${study};
    const int crown = ${crown};
    const int design = ${design};
    const float orbitRadius = .396;
    const bool stellar = ${constellation ? "true" : "false"};
    const bool relay = ${relay ? "true" : "false"};
    uniform sampler2D uScene, uBloom, uSubject;
    uniform vec2 uSpan, uTilt;
    uniform float uTime, uPixel;
    uniform bool uMono, uFrame, uAnimate;
    in vec2 uv;
    out vec4 color;
    float box(vec2 p) {
      vec2 q=abs(p)-vec2(.433,.62778);
      return length(max(q,0.))+min(max(q.x,q.y),0.)-.067;
    }
    float line(float d,float w){return 1.-smoothstep(w,w+uPixel,abs(d));}
    float gauss(float x){return exp(-x*x);}
    vec3 mint=vec3(.27,1.,.86);
    // Relief continu sur la face éclairée de l'astre. La rotation porte
    // sur les coordonnées de la sphère, sans couture au passage du méridien.
    float terrainHash(vec2 q){
      vec3 h=fract(q.xyx*vec3(.1031,.1030,.0973));
      h+=dot(h,h.yzx+33.33);
      return fract((h.x+h.y)*h.z);
    }
    float terrain(vec2 q){
      vec2 i=floor(q), f=fract(q);
      f=f*f*(3.-2.*f);
      return mix(mix(terrainHash(i),terrainHash(i+vec2(1,0)),f.x),
                 mix(terrainHash(i+vec2(0,1)),terrainHash(i+1.),f.x),f.y);
    }
    vec3 lunarSurface(vec2 q,float t){
      vec3 n=vec3(q,sqrt(max(0.,1.-dot(q,q))));
      float spin=.29*sin(t)+uTilt.x*.12;
      vec2 uv=vec2(dot(n.xz,vec2(cos(spin),sin(spin))),n.y);
      vec2 field=uv*5.+vec2(n.z*2.,n.z*.7);
      float rock=0.;
      float weight=.54;
      for(int k=0;k<5;k++){
        rock+=weight*terrain(field);
        field=mat2(1.7,1.14,-1.14,1.7)*field+4.3;
        weight*=.53;
      }
      vec3 sun=normalize(vec3(-.72+.24*sin(t),-.54,-.74));
      float light=max(0.,dot(n,sun)+.15+.31*(rock-.5));
      float crescent=light*(.085+.75*rock*rock);
      // Franges éclairées et points isolés sur la ligne de nuit.
      float coast=gauss((rock-.54)/.038);
      float lights=pow(terrainHash(floor(uv*94.)),6.)*coast;
      float terminator=gauss((dot(n,sun)+.15)/.24);
      float rim=pow(1.-n.z,3.)*max(0.,dot(n.xy,sun.xy));
      return vec3(.08,.81,.72)*(crescent+.24*rim+.04*rock)
             +mint*terminator*(.42*lights+.051*coast);
    }
    // Les coordonnées suivent le calque du monolithe à profondeur zéro.
    vec3 crystalLight(vec2 st,float t){
      vec2 face=vec2((st.x-.063)/.817,st.y-(.135-.012*st.x));
      float u=face.x, v=face.y;
      float sweep=.5+.68*sin(t*2.)+uTilt.x*.27;
      float reflection=u+v*1.72-sweep;
      float glass=gauss(reflection/.135)*.09+gauss((reflection+.17)/.014)*.065;
      float side=smoothstep(.99,1.02,u);
      float bevel=gauss((u-.008)/.012)+.8*gauss((u-.994)/.009)+gauss(v/.003);
      float glint=gauss((v-.26-.3*sin(t*2.+u*2.))/.06);
      float energy=glass*(1.-side)+side*(.056+.17*glint)+bevel*(.18+.43*glint);
      float bounds=smoothstep(-.012,.006,u)*(1.-smoothstep(1.064,1.092,u))
                  *smoothstep(-.004,.003,v)*(1.-smoothstep(.41,.70,v));
      return vec3(.33,1.,.88)*energy*bounds;
    }
    // On ne conserve que le relief du signe, sans le fond de l'icône.
    float engraving(int id, vec2 v) {
      const float scale[20]=float[20](.45,.65,.59,.46,.54,.48,.44,.49,.42,.49,.69,.52,.73,.51,.47,.52,.46,.56,.45,.36);
      vec2 cell=vec2(id%4,id/4);
      vec2 st=v*scale[id]+.5;
      if(id==2) st.y+=.05;
      if(id==18){
        // Isoler le mot et le tiret de Papertrade du papier tramé fourni.
        st.x+=.014;
        if(st.x<.11 || st.x>.925 || st.y<.425 || st.y>.59) return 0.;
        float ink=textureLod(uMarks,(cell+st)/vec2(4.,5.),1.).g;
        return 1.-smoothstep(.26,.71,ink);
      }
      if(any(greaterThan(abs(st-.5),vec2(.495)))) return 0.;
      vec4 c=textureLod(uMarks,(cell+st)/vec2(4.,5.),1.4);
      if(id==12) return c.a;
      if(id==13) return (.24*c.a+.53*c.r+.23*c.g)*smoothstep(.06,.32,c.r);
      if(id==14) return smoothstep(.2,.8,c.b-c.r)*(.65+.38*c.g);
      if(id==15 || id==16) return smoothstep(.62,.95,c.r);
      if(id==1 || id==10) return c.a;
      if(id==3) return smoothstep(.10,.57,c.b)*(.55+.45*c.g);
      if(id==4 || id==11) return smoothstep(.18,.92,c.r);
      if(id==5) return smoothstep(.22,.86,c.r);
      if(id==8) return smoothstep(.07,.28,c.r-c.g);
      return 1.-smoothstep(.10,.76,c.g);
    }
    void starMap(vec2 p,float t,vec2 origin,float a,float opening){
      int start=p.x<0.?0:3;
      float x=start==0?-.395:.395;
      vec2 ring=vec2(x,opening*sqrt(.586*.586-x*x));
      vec2 previous=origin+mat2(cos(a),-sin(a),sin(a),cos(a))*ring;
      for(int k=0;k<3;k++){
        vec4 node=uStars[start+k];
        vec2 segment=node.xy-previous;
        vec2 delta=p-node.xy;
        float u=clamp(dot(p-previous,segment)/dot(segment,segment),0.,1.);
        float distanceToLine=length(p-previous-u*segment);
        float spark=gauss((u+float(k)-mod(t*1.90986+(start==0?0.:1.5),4.)+.5)/.14);
        float thread=line(distanceToLine,.00055)*(.42+.47*spark);
        thread*=smoothstep(.049,.067,length(delta))*smoothstep(k==0?0.:.049,.067,length(p-previous));
        color+=vec4(mint,1.)*thread;
        // Repères stellaires entre les gravures, sur le tracé du fil.
        vec2 pin=p-previous-segment*(k==0?.08:.5);
        float star=gauss(length(pin)/.004)+.17*gauss(length(pin)/.014);
        star+=.35*(gauss(pin.x/.0013)*gauss(pin.y/.018)+gauss(pin.y/.0013)*gauss(pin.x/.011));
        color+=vec4(.61,1.,.94,1.)*star*(.68+.32*spark);
        previous=node.xy;
        if(dot(delta,delta)>.007) continue;
        float presence=node.w;
        vec2 v=delta/(.024+.036*presence);
        float r=length(v);
        float ink=engraving(int(node.z+.5),v)*presence;
        float core=gauss(length(delta)/.008)*(1.-presence);
        float haze=gauss(length(delta)/.043);
        float facets=gauss((v.x+.57*v.y-.83*sin(t*2.+float(k)))/.28);
        float dust=fract(sin(dot(floor(delta*820.),vec2(23.5,65.8)))*471.);
        float light=ink*(.78+.22*facets+.14*dust)+core;
        color.rgb*=1.-.65*haze;
        color+=vec4(mix(mint,vec3(.86,1.,.96),.36+facets*.42),1.)*(light+.105*haze);
        color+=vec4(mint,1.)*gauss((r-.91)/.024)*max(0.,cos(atan(v.y,v.x)*3.+t*2.))*.28*presence;
      }
    }
    // Études intérieures. Tout le mouvement reste dans la zone de l'illustration.
    void innerMarks(vec2 p,vec2 sky,float t){
      if(abs(p.x)>.47) return;
      float side=p.x<0.?-1.:1.;
      vec4 node=uStars[side<0.?0:1];
      float age=node.w;
      float phase=t*2.+side;
      float fade=smoothstep(0.,.16,min(age,1.-age));
      vec3 silver=vec3(.69,1.,.94);
      if(study==5){
        // Deux cadrans dans le disque, la mèche sert d'axe de symétrie.
        float radial=length(sky);
        if(radial>.216 || abs(p.x-.0093)<.016) return;
        float theta=atan(sky.y,sky.x);
        float ticks=pow(.5+.5*cos(84.*theta-3.*t),8.);
        float dial=line(radial-.193,.0004)*.23+line(radial-.182,.005)*ticks*.32;
        vec2 v=(sky-vec2(side*.109,-.031+.022*side*sin(t*2.)))/.078;
        float r=length(v);
        float shutter=smoothstep(r-.18,r+.1,fade*1.22);
        float ink=engraving(int(node.z+.5),v)*shutter*fade;
        float crescent=gauss((r-.92)/.026)*(.22+.21*cos(atan(v.y,v.x)*2.-phase));
        float exposed=smoothstep(.112,.13,abs(p.x-.0093))+1.-smoothstep(-.344,-.323,p.y);
        color.rgb+=min(exposed,1.)*(mint*(dial+crescent+.12*gauss(r))+silver*ink*.94);
      }else if(study==6){
        // Verre sphérique. Les reflets suivent la normale, la gravure reste droite.
        vec2 v=(p-vec2(side*(.281+.023*cos(phase)),.012+.069*sin(phase))-uTilt*.025)/.091;
        float r=length(v);
        if(r>1.45) return;
        vec3 normal=vec3(v,sqrt(max(0.,1.-r*r)));
        vec3 lamp=normalize(vec3(-.43*side+.22*sin(phase),-.69,.51));
        float shine=pow(clamp(dot(normal,lamp),0.,1.),56.);
        float rim=pow(1.-normal.z,2.);
        float glint=gauss((r-.88)/.045)*max(0.,dot(v,-lamp.xy));
        vec3 glass=vec3(.004,.033,.047)+mint*(.36*rim+.37*glint+.08*max(v.y,0.));
        glass+=silver*(shine*.9+engraving(int(node.z+.5),v*1.08)*fade*.9);
        color.rgb=mix(color.rgb,glass,1.-smoothstep(.98,1.01,r));
        color.rgb+=mint*(.46*gauss((r-1.)/.018)+.09*gauss((r-1.)/.2));
      }else if(study==7){
        // Projection depuis la brume. Un balayage local révèle la gravure.
        vec2 v=p-vec2(side*.282,.224+.018*sin(phase))-uTilt*.014;
        if(abs(v.x)>.16 || abs(v.y)>.39) return;
        float h=-v.y;
        float ring=length(v*vec2(1.,4.));
        float base=gauss((ring-.075)/.005)+.55*gauss((ring-.098)/.0025);
        float cone=.016+.41*max(0.,h);
        float rays=.56+.44*cos(31.*atan(v.x,max(h,.001))+phase);
        float shaft=gauss(v.x/cone)*smoothstep(-.01,.02,h)*(1.-smoothstep(.17,.34,h));
        vec2 uv=(v+vec2(0.,.223+.022*cos(phase)))/.092;
        float mask=smoothstep(uv.y-.18,uv.y+.18,fade*2.1-1.05);
        float scan=.84+.16*cos(v.y*970.+t*10.);
        float ink=engraving(int(node.z+.5),uv)*mask*scan;
        float lens=length(uv);
        float circle=gauss((lens-1.)/.021)*(.4+.19*sin(phase+uv.y*4.));
        color.rgb*=.55+.45*smoothstep(.94,1.,lens);
        color.rgb+=mint*(circle+.56*base+.18*shaft*rays+.4*gauss(length(v)/.023))+silver*ink;
      }else{
        // Les deux boucles passent derrière le monolithe au point de croisement.
        vec2 local=p-vec2(.009,-.058)-uTilt*.013;
        if(abs(local.y)>.24 || abs(local.x)<.115) return;
        float x=local.x/.361;
        float y=.235*x*sqrt(max(0.,1.-x*x));
        float distanceToCurve=abs(abs(local.y)-abs(y));
        float visibility=smoothstep(.115,.19,abs(local.x))*(1.-smoothstep(.98,1.,abs(x)));
        color.rgb+=mint*visibility*(.31*gauss(distanceToCurve/.002)+.085*gauss(distanceToCurve/.012));
        for(int i=0;i<4;i++){
          vec4 n=uStars[i];
          float a=n.y*3.14159265;
          vec2 pos=n.x*vec2(.361*sin(a),.1175*sin(2.*a));
          vec2 v=(local-pos)/.06;
          float r=length(v);
          if(r>1.55) continue;
          float amount=smoothstep(.175,.269,abs(pos.x));
          float ink=engraving(int(n.z+.5),v);
          float rim=gauss((r-.94)/.036)*(.35+.26*cos(atan(v.y,v.x)-phase));
          vec3 gem=vec3(.003,.032,.04)+silver*ink*.9;
          color.rgb=mix(color.rgb,gem,amount*(1.-smoothstep(.89,.98,r)));
          color.rgb+=mint*amount*(rim+.09*gauss((r-1.)/.15));
        }
      }
    }
    // Les étoiles et leurs gravures partagent les mêmes points d'ancrage.
    vec2 starAnchor(int i,float t){
      vec2 stars[7]=vec2[7](vec2(-.43,-.23),vec2(-.32,-.46),
        vec2(-.18,-.38),vec2(-.061,-.566),vec2(.165,-.47),
        vec2(.337,-.266),vec2(.435,-.39));
      float phase=float(i)*1.79;
      return stars[i]+.024*vec2(sin(2.*t+phase),cos(t+phase))+uTilt*.025;
    }
    void constellationLines(vec2 p,float t){
      for(int i=0;i<6;i++){
        vec2 origin=starAnchor(i,t);
        vec2 path=starAnchor(i+1,t)-origin;
        vec2 offset=p-origin;
        float u=clamp(dot(offset,path)/dot(path,path),0.,1.);
        float d=length(offset-u*path);
        float wave=gauss((float(i)+u-8.*fract(t/3.14159265)+1.)/.26);
        color.rgb+=mint*(.26+.54*wave)*(.77*line(d,.00082)+.12*gauss(d/.008));
      }
      for(int i=0;i<7;i++){
        vec2 v=p-starAnchor(i,t);
        float rays=gauss(v.x/.0015)*gauss(v.y/.036)+gauss(v.y/.0015)*gauss(v.x/.021);
        color.rgb+=mint*(gauss(length(v)/.005)+.16*gauss(length(v)/.026)+.6*rays);
      }
    }
    uniform sampler2D uWhale;
    // Un seul espace de projection pour les deux côtés du cadre.
    void landscape(vec2 p,float t){
      float fade=1.-smoothstep(.675,.81,abs(p.x));
      vec2 q=p-uTilt*.024;
      if(design==3){
        q-=vec2(.085*sin(t),-.385+.042*cos(2.*t));
        float a=.16+.073*sin(2.*t);
        vec2 st=mat2(cos(a),-sin(a),sin(a),cos(a))*q/vec2(1.44,.60)+.5;
        if(abs(st.y-.5)<.5){
          vec4 whale=texture(uWhale,st);
          color=whale*fade+color*(1.-whale.a*fade);
        }
      }else if(design==4){
        // Trois crêtes gravées. Chaque chaîne glisse à sa propre vitesse.
        vec2 sun=q-vec2(-.212,-.425+.04*sin(t));
        float r=length(sun)-.145;
        float crescent=smoothstep(.138,.142,length(sun-vec2(.045,-.026)));
        color+=vec4(mint,1.)*crescent*(.094*gauss(r/.033)+.68*(1.-smoothstep(-.003,0.,r)));
        for(int i=0;i<3;i++){
          float z=float(i);
          float x=p.x+(.013+.029*z)*sin(t+.6*z)+uTilt.x*(.017+.03*z);
          float n=terrain(vec2(x*7.,z*8.))+.34*terrain(vec2(x*23.,z))+.12*terrain(vec2(x*71.,z));
          float h=p.y+.132+.34*abs(x)-z*.118-.27*n+.14+uTilt.y*.021*z;
          float snow=terrain(vec2(x*89.+h*31.,h*54.));
          float light=(.27+.68*snow)*exp(-abs(h)*22.);
          float etch=pow(.5+.5*cos(h*212.+snow*3.),5.);
          float opacity=fade*smoothstep(-.002,.002,h)*(1.-smoothstep(.03,.24,p.y));
          vec3 rock=vec3(.003,.022,.028)+mint*light*(.15+.28*etch+.24*snow);
          color=mix(color,vec4(rock,1.),opacity);
          color+=vec4(mint,1.)*fade*(1.-smoothstep(.055,.21,p.y))*(.37*line(h,.001)+.074*gauss(h/.023));
        }
      }else if(design==5){
        // Disque d'accrétion. Les images déviées au-dessus et sous l'ombre
        // se rejoignent dans le disque vu de profil.
        q-=vec2(.108*sin(t),-.332+.04*cos(2.*t));
        float a=.30+.061*sin(t);
        q=mat2(cos(a),sin(a),-sin(a),cos(a))*q;
        float r=length(q);
        float horizon=.201;
        float bend=sqrt(max(0.,.0625-q.x*q.x));
        float lane=q.y+.017*sin(6.*q.x+t);
        float sheet=min(abs(lane),min(abs(lane+bend),abs(lane-.86*bend)));
        float spin=atan(q.y,q.x);
        float grain=terrain(vec2(r*41.-3.*sin(4.*spin-t*4.),sheet*172.));
        float bands=.48+.34*sin(sheet*415.+grain*3.)+.18*sin(sheet*1120.);
        float light=gauss(sheet/.042)*(.26+.74*bands)*(.38+.65*grain);
        light+=.34*gauss(sheet/.006)+.09*gauss(sheet/.095);
        light*=fade*(1.-smoothstep(.21,.82,abs(q.x)))*(.61+.26*cos(spin-t*2.));
        float front=smoothstep(-.008,.01,lane);
        float hole=1.-smoothstep(horizon-.002,horizon,r);
        color=mix(color,vec4(.001,.006,.011,1.),hole);
        light*=1.-hole*(1.-front);
        light+=.24*gauss((r-horizon)/.004)+.15*gauss((r-horizon)/.021);
        color+=vec4(mint,1.)*light;
      }
    }
    // Même courbe pour le rideau lumineux et les médaillons suspendus.
    float curtain(float x,float t){
      return -.327+.087*sin(7.*x+2.*t)+.048*sin(13.*x-t)+.014*sin(25.*x+t);
    }
    float chartHigh(float i,float t){
      return -.16-.017*i-.046*sin(i*1.41+t)-.047*sin(i*.62+2.*t);
    }
    vec2 shardCenter(float i,float t){
      float side=mod(i,2.)<.5?-1.:1.;
      float row=floor(i*.5);
      return vec2(side*(.229+.16*row+.042*sin(t*2.+i)),
                  -.442+.34*row+.063*cos(t*2.+2.*i)+.06*side)+uTilt*(.026+.023*row);
    }
    void newScenes(vec2 p,float t){
      vec2 q=p-uTilt*.029;
      float edge=1.-smoothstep(.51,.76,abs(p.x));
      if(design==6){
        float x=q.x+.084*q.y;
        float y=q.y-curtain(x,t);
        float folds=terrain(vec2(86.*x+sin(t*3.+x*14.),cos(t)+5.));
        float mist=terrain(vec2(x*19.+sin(t),2.*q.y+cos(t)));
        float beam=exp(-abs(y)*5.8)*(.22+.78*folds)*(.23+.77*mist);
        float hem=.22*gauss(y/.009)+.47*gauss(y/.053);
        float fade=smoothstep(-.92,-.61,p.y)*(1.-smoothstep(-.01,.094,y));
        color+=vec4(.115,.97,.78,1.)*edge*fade*(beam+.36*hem);
      }else if(design==7){
        // Sablier organique en encre, avec de fines lignes de niveau.
        vec2 v=(q-vec2(0.,-.405+.019*sin(t*2.)))/vec2(.445,.174);
        float x=abs(v.x);
        float profile=.31+.704*smoothstep(.04,.67,x);
        float d=length(vec2(max(0.,x-.63)*2.68,v.y/profile))-1.;
        float flow=terrain(v*vec2(6.,4.)+vec2(sin(t),cos(t)));
        float ripple=pow(.5+.5*cos(57.*d+6.*flow-4.*t),6.);
        float skin=(1.-smoothstep(-.04,.01,d))*(.04+flow*.14+ripple*.14);
        float rim=.55*gauss(d/.014)+.13*gauss(d/.086);
        color+=vec4(mint,1.)*(skin+rim)*(.73+.24*sin(v.x*4.+t*2.));
      }else if(design==8){
        // La bougie centrale remplace les colonnes du milieu.
        float i=floor(q.x/.041+.5);
        if(abs(i)<3. || abs(i)>16.)return;
        float x=q.x-i*.041;
        float high=chartHigh(i,t);
        float len=.044+.11*terrainHash(vec2(i,4.));
        float y=q.y-high-len*.5;
        float body=max(abs(x)-.012,abs(y)-len*.5);
        float wick=abs(y)-len*.5-.036;
        float hollow=step(.62,terrainHash(vec2(i,13.)));
        float ink=(1.-smoothstep(.0,.002,body))*(1.-.91*hollow)+.42*line(body,.0006);
        ink+=line(x,.0006)*step(wick,0.)*step(0.,body);
        float sweep=gauss((i-19.*sin(t))*.29);
        color+=vec4(mint,1.)*edge*ink*(.32+.42*sweep+.076*cos(i));
      }else if(design==9){
        // Microbulles qui dérivent à des vitesses différentes.
        for(int j=0;j<20;j++){
          float i=float(j);
          float h=fract(i*.618+t*float(1+j%3)/6.2831853);
          float x=(.152+.358*terrainHash(vec2(i,41.))+.047*sin(i+t*2.+h*6.))*sign(sin(i+1.));
          vec2 b=q-vec2(x,.36-h*1.04);
          float size=.004+.023*terrainHash(vec2(i,15.));
          float d=length(b)-size;
          float rim=.26*line(d,.0007)+.62*gauss(length(b+size*vec2(.56,.59))/.0029);
          color+=vec4(mint,1.)*rim*sin(h*3.14159);
        }
      }else if(design==10){
        for(int j=0;j<14;j++){
          float i=float(j);
          vec2 origin=shardCenter(mod(i,4.),t);
          float size=j<4?1.:.13+.21*terrainHash(vec2(i,8.));
          if(j>=4)origin+=vec2(.19*cos(i*4.+t),.22*sin(i*1.5+2.*t));
          vec2 v=(p-origin)/size;
          if(dot(v,v)>.076)continue;
          float a=.53*sin(i*3.7+2.*t)+.51*sign(origin.x);
          v=mat2(cos(a),sin(a),-sin(a),cos(a))*v;
          float d=max(max(abs(v.x+.18*v.y)-.099,abs(v.y)-.179),
                      max(abs(v.x-.61*v.y)-.122,abs(v.x+.49*v.y)-.142));
          float facets=step(.0,v.x+.25*v.y)*.055+step(.0,v.x-.66*v.y)*.047;
          float spec=gauss((v.x+.27*v.y-.15*sin(i+t*3.))/.031);
          float rim=line(d,.0007/size)*(.36+.35*sin(i+t+11.*v.y));
          vec3 mineral=vec3(.001,.014,.024)+mint*(facets+.16*spec+.15*gauss(d/.011));
          color=mix(color,vec4(mineral,1.),1.-smoothstep(-.001,.001,d));
          color+=vec4(mint,1.)*rim;
        }
      }
    }
    void studyMarks(vec2 p,vec2 sky,float a,float opening,float t){
      for(int i=0;i<6;i++){
        if(i>=(study==1?2:study==4?6:4))break;
        vec4 node=uStars[i];
        float side=sign(node.x), age=node.w, progress=node.y;
        float fade=smoothstep(0.,.16,min(age,1.-age));
        float radius=.063;
        vec2 delta;
        if(study==1){
          vec2 pos=node.xy*vec2(.586,.586*opening);
          delta=sky-mat2(cos(a),-sin(a),sin(a),cos(a))*pos;
          radius=.081;
        }else if(study==2){
          if(design>=6){
            float h=progress;
            fade=smoothstep(.02,.23,min(h,1.-h));
            radius=.059;
            if(design==6){
              float x=side*(.138+.438*h);
              float y=curtain(x,t);
              delta=p-uTilt*.029-vec2(x-.084*y,y);
            }else if(design==7){
              float x=side*(.145+.416*h);
              delta=p-uTilt*.029-vec2(x,-.073+.064*sin(7.*x+2.*t));
            }else if(design==8){
              float x=side*(.17+.38*h);
              float y=mix(chartHigh(x/.041,t),-.19-.4*x,.61);
              delta=p-uTilt*.029-vec2(x,y-.162);
            }else if(design==9){
              float x=side*(.251+.205*h+.067*sin(8.*h+side+t*2.));
              delta=p-uTilt*.037-vec2(x,.327-.984*h);
              radius=.042+.042*sin(h*3.14159);
            }else{
              delta=p-shardCenter(float(i),t);
              fade=smoothstep(.0,.19,min(age,1.-age));
              radius=.064;
            }
          }else if(design>=3){
            float h=progress;
            fade=smoothstep(.02,.23,min(h,1.-h));
            if(design==3){
              float x=side*(.21+.32*h);
              delta=p-vec2(x,-.027-.158*h+.028*sin(3.*t+side+h*5.))-uTilt*.035;
            }else if(design==4){
              float x=side*(.176+.396*h);
              delta=p-vec2(x,-.152+.12*sin(h*3.14159)+.033*sin(t*2.+side))-uTilt*.043;
            }else{
              float x=side*(.296+.334*h);
              float a=.30+.061*sin(t);
              vec2 pos=vec2(x,-.017*sin(6.*x+t));
              delta=p-uTilt*.024-vec2(.108*sin(t),-.332+.04*cos(2.*t))
                    -mat2(cos(a),-sin(a),sin(a),cos(a))*pos;
            }
            radius=.056;
          }else if(design==1){
            // Les lunes rasent la courbure de la planète.
            float x=side*(.285+.111*cos(progress*3.14159265)+.016*sin(t*2.+side));
            float y=-sqrt(.94*.94-x*x);
            delta=sky-vec2(x,y);
            fade=smoothstep(.02,.23,min(progress,1.-progress));
            radius=.056;
          }else if(design==2){
            int anchor=i==0?1:i==1?5:i==2?2:4;
            delta=p-starAnchor(anchor,t);
            // Apparition en étoile puis ouverture en médaillon.
            float phase=age;
            fade=smoothstep(.015,.22,min(phase,1.-phase));
            radius=.059*(.42+.58*fade);
          }else{
            float arc=(progress-.5)*2.36;
            vec2 pos=orbitRadius*side*vec2(cos(arc),opening*sin(arc));
            delta=sky-mat2(cos(a),-sin(a),sin(a),cos(a))*pos;
            fade=smoothstep(.015,.205,min(progress,1.-progress));
            radius=.051+.008*side*sin(arc);
          }
        }else if(study==3){
          float h=progress;
          float x=.31+.089*sin(h*5.+side*.78);
          float y=.35-.61*h;
          delta=p-vec2(side*x,y)-uTilt*.015;
          fade=smoothstep(.035,.31,min(h,1.-h));
          float behind=delta.y;
          if(behind>0. && behind<.22){
            float path=h-behind/.61;
            float tail=delta.x+side*(x-.31-.089*sin(path*5.+side*.78));
            float grain=fract(sin(dot(floor(p*720.),vec2(71.1,43.2)))*311.);
            float light=gauss(tail/.002)+gauss(tail/.013)*grain*.48;
            color+=vec4(mint,1.)*light*fade*.53*smoothstep(.035,.065,behind)*(1.-smoothstep(.06,.22,behind));
          }
        }else{
          delta=p-vec2(.491*side,node.y);
          radius=.058;
        }
        if(dot(delta,delta)>.018) continue;
        vec2 v=delta/radius;
        float r=length(v);
        float mark=engraving(int(node.z+.5),v);
        vec3 ice=mix(mint,vec3(.85,1.,.96),.42+.27*cos(3.*t+float(i)));
        if(study==1){
          // Un croissant traverse la lune pendant que la gravure change.
          float shadow=length(v-vec2(side*2.23*smoothstep(0.,.21,min(age,1.-age)),.04));
          float lit=smoothstep(.95,1.27,shadow);
          float rim=gauss((r-.98)/.018)*(.21+.7*max(0.,-side*v.x));
          vec3 rock=vec3(.002,.021,.027)+mint*.13*pow(min(1.,r),5.);
          rock+=ice*(mark*.93*lit*fade+.17*gauss((shadow-1.11)/.064));
          color=mix(color,vec4(rock,1.),1.-smoothstep(.98,1.02,r));
          color+=vec4(ice,1.)*(rim+.09*gauss((r-1.)/.21));
        }else if(study==4){
          float turn=smoothstep(.0,.09,min(age,1.-age));
          vec3 glass=vec3(.002,.024,.029)+mint*.08*gauss((r-.84)/.085);
          glass+=ice*mark*turn*.84+mint*.25*gauss(r/.35)*(1.-turn);
          color=mix(color,vec4(glass,1.),1.-smoothstep(.98,1.02,r));
          color+=vec4(mint,1.)*(.46*line(length(delta)-radius,.0007)+.14*line(length(delta)-radius*1.1,.0004));
        }else if(study==2){
          float cut=1.-smoothstep(.97,1.02,r);
          float sweep=.5+.5*cos(atan(v.y,v.x)*2.-t*2.-side);
          vec3 enamel=vec3(.002,.026,.031)+mint*(.06*gauss((r-.83)/.11)+.87*mark);
          if(design==9){
            float reflection=gauss(length(v+vec2(.47,.59))/.114);
            float film=pow(.5+.5*cos(atan(v.y,v.x)+2.16+.42*sin(t*3.)),5.);
            enamel=mix(color.rgb*.56,enamel,.27)+mint*(.66*mark+.27*gauss((r-.88)/.11)*film);
            enamel+=ice*(.92*reflection+.32*gauss((r-.79)/.048)*film);
            sweep+=1.15*film;
          }
          // Conserver l'opacité de l'émail même au-delà du masque de carte.
          color=mix(color,vec4(enamel,1.),fade*cut);
          color+=vec4(mint,1.)*fade*gauss((r-.99)/.037)*(.23+.34*sweep);
        }else{
          float haze=gauss(r/.9)*fade;
          color.rgb*=1.-.86*haze;
          color+=vec4(ice,1.)*(.93*mark*fade+.09*haze);
        }
      }
    }
    void satellites(vec2 q,float opening,float a,float orbit,float t,float limb){
      for(int id=0;id<${marks.length};id++){
        if(uVisibility[id]<=0.) continue;
        vec2 center=uCenters[id];
        float front=center.y;
        vec2 delta=(q-orbit*center)*vec2(1.,opening);
        if(dot(delta,delta)>.008) continue;
        float size=uVisibility[id]*(front<0.?smoothstep(-uPixel,uPixel,limb):1.);
        if(size==0.) continue;
        float angle=atan(front,center.x);
        vec2 local=mat2(cos(a),-sin(a),sin(a),cos(a))*delta;
        float flash=pow(.5+.5*cos(angle-t*2.-.54),45.);
        float radius=.039+.018*smoothstep(-.55,.88,front);
        if(relay) radius=(.057+.006*front)*(.53+.47*size);
        vec2 v=local/radius;
        float r=length(v);
        float edge=1.-smoothstep(1.-uPixel/radius,1.+uPixel/radius,r);
        float mark=engraving(id,v);
        float bevel=engraving(id,v+vec2(.028,.033))-mark;
        float gleam=gauss((v.x+.52*v.y-1.12*sin(t*3.+angle))/.24);
        float cut=pow(.5+.5*cos(atan(v.y,v.x)*2.+angle+t*2.),5.);
        vec3 ice=mix(mint,vec3(.93,1.,.94),.25+gleam*.5+flash*.23);
        vec3 glass=vec3(.002,.021,.028)+mint*(.035*gleam+.14*pow(min(r,1.),6.)*cut);
        float grain=fract(sin(dot(floor(local*980.),vec2(37.1,81.7)))*731.);
        glass+=ice*(mark*(.73+.10*front+.32*gleam+.32*flash+.19*grain)+max(bevel,0.)*.68);
        glass+=mint*gauss((r-.91)/.042)*(.11+.32*cut);
        color=mix(color,vec4(glass,1.),size*edge);
        float rim=line(length(local)-radius,.00055)*(.13+.84*cut);
        rim+=line(length(local)-radius*1.13,.0003)*cut*.64;
        rim+=gauss((r-1.08)/.14)*step(.94,grain)*cut;
        color+=vec4(ice,1.)*size*(rim+gauss((r-1.)/.21)*(.09+flash*.3));
      }
    }
    void main() {
      // Intersection du rayon avec z=0 dans la projection hors axe.
      vec2 p=(uv-.5)*vec2(1.,-1.)*uSpan;
      float d=box(p);
      float cover=1.-smoothstep(-uPixel*.6,uPixel*.6,d);
      color=texture(uScene,uv);
      color.rgb+=texture(uBloom,uv).rgb*.55;
      color*=cover;
      if(!uMono)return;

      float t=uAnimate?uTime:1.;
      float pulse=uNetwork?.5:.5+.5*cos(t*4.);
      float age=mod(t,3.14159265);
      float hit=uAnimate && !uNetwork ? exp(-age*6.)+exp((age-3.14159265)*20.):0.;
      float tilt=dot(uTilt,vec2(.47,.22));
      float sheen=gauss((p.x+.38*p.y-tilt)*6.);
      if(!uNetwork) color.rgb+=cover*(vec3(.014,.028,.034)*sheen);
      vec2 breach=p-vec2(.009306,-.69478);
      // L'astre recule derrière la mèche. L'anneau passe devant le cadre.
      vec2 sky=p-vec2(.009306,uNetwork?-.403:-.359)-uTilt*vec2(.035,.022);
      float subjectMask=0.;
      if(design==1) sky.y-=.868+.035*cos(t);
      if(uNetwork && study==5) sky+=uTilt*vec2(.024,.012);
      float radius=design==1?.84:.228+.006*hit;
      if(orbital && cover>0.){
        if(uAnimate && !uNetwork){
          float wave=gauss((p.y-.95+age*2.15-.42*p.x*p.x)/.108);
          color.rgb+=color.rgb*vec3(.21,.56,.52)*wave;
        }
        float r=length(sky)-radius;
        float angle=atan(sky.y,sky.x);
        float light=pow(.5+.5*cos(angle+1.97+.54*sin(t*2.)),4.);
        float rays=.76+.13*sin(angle*47.+t*2.)+.11*sin(angle*89.-t*3.);
        float halo=exp(-abs(r)*19.)*rays*(.19+light*.64+hit*.33);
        float rim=line(r,.0009)*(.28+light)+gauss(r/.006)*(.12+light*.48);
        vec3 corona=mix(mint,vec3(.94,1.,.84),light*.82);
        if(study==2){
          // Une éclipse à l'encre menthe. Aucun rayon blanc ni flash.
          corona=vec3(.075,.91,.76);
          rim=line(r,.00075)*(.36+.31*light)+gauss(r/.004)*.095;
          halo=exp(-abs(r)*54.)*(.08+.13*light);
          float drift=angle+.42*sin(t);
          if(crown==5){
            float curtain=p.y+.48+.075*sin(8.*p.x+t)+.041*sin(17.*p.x-2.*t);
            color.rgb+=mint*(.14*gauss(curtain/.067)+.10*gauss((curtain+.046)/.018));
          }else if(crown==1){
            corona=vec3(1.,.61,.21);
            float crescent=length(sky+vec2(.026,.015)*sin(t+.8))-.216;
            rim+=.61*smoothstep(.0,.012,crescent)*(1.-smoothstep(-.001,.003,r));
            halo*=1.6;
          }else if(crown==2){
            corona=vec3(.02,.62,1.);
            float beam=.5+.5*cos(p.x*45.+p.y*12.+sin(p.x*26.+t*2.)*3.+t);
            color.rgb+=corona*(.035+.08*beam*beam)*smoothstep(.19,.62,-p.y);
          }else if(crown==3){
            rim+=.32*line(r+.028,.0006)+.19*line(r+.042,.0005);
            rim+=.46*line(r+.018,.006)*pow(.5+.5*cos(64.*angle-2.*t),9.);
            rim+=.54*line(r+.043,.012)*pow(.5+.5*cos(8.*angle+t),130.);
          }else if(crown==4){
            corona=mix(vec3(.63,.24,1.),mint,.5+.5*sin(drift*2.));
            float arm=sin(3.*angle+34.*r-2.*t+.3*sin(7.*angle+t));
            rim+=.38*gauss(arm/.31)*gauss((r+.043)/.088);
            halo+=.11*gauss((r-.036)/.068);
          }
        }
        vec3 planet=color.rgb*smoothstep(-uPixel,uPixel,r)
                   +vec3(.002,.016,.023)*step(r,0.)
                   +corona*(rim+halo*smoothstep(-.018,.002,r));
        if(crown==0 && r<0. && design<2) planet+=lunarSurface(sky/radius,t);
        if(design==1){
          // Atmosphère oblique, qui se dissipe avant les nuages.
          float sunrise=gauss((sky.x+.21*cos(t))/.112);
          float air=gauss(r/.023)+.34*gauss(r/.072);
          planet+=mint*(.12+.46*sunrise)*air;
          planet=mix(planet,color.rgb,smoothstep(-.32,-.074,p.y));
        }
        if(design>=2)planet=color.rgb;
        float wick=(1.-smoothstep(.012,.015,abs(breach.x)))*step(-.32,p.y);
        vec2 st=(p/vec2(1.07,1.48683)+.5-vec2(.39564,.21875))/vec2(.22848,.53590);
        float body=texture(uSubject,clamp(st,0.,1.)).a*step(0.,st.y)*step(0.,min(st.x,1.-st.x));
        subjectMask=smoothstep(.02,.86,max(wick,body));
        color.rgb=mix(color.rgb,planet,cover*(1.-subjectMask));
        if(crown==0 && body>.01)color.rgb+=body*crystalLight(st,t);
      }
      if(uFrame && uNetwork){
        // Filet satiné stable, sans balayage ni halo extérieur.
        float bevel=smoothstep(-.013,-.009,d)*cover;
        color.rgb=mix(color.rgb,vec3(.008,.045,.049),bevel);
        color.rgb+=cover*mint*(.23*line(d+.004,.0009)+.09*line(d+.011,.00045));
      } else if(uFrame && abs(d)<.055){
        // Biseau d'obsidienne, deux filets polis et des graduations gravées.
        float edge=1.-smoothstep(.013,.016,-d);
        float arc=atan(abs(p.x),-p.y);
        float spec=pow(.5+.5*cos(arc*5.7+tilt*7.+p.x*3.),5.);
        float sweep=uAnimate?gauss((arc-age*5.85)*7.)*smoothstep(0.,.04,age):0.;
        // Tranche teintée visible du côté opposé au mouvement.
        float side=box(p-uTilt*vec2(.005,-.004));
        float wall=(1.-cover)*(1.-smoothstep(0.,uPixel,side));
        vec3 metal=mix(vec3(.12,.84,1.),vec3(.34,1.,.71),.5+.5*sin(arc*2.+tilt*5.));
        color+=wall*vec4(metal*(.13+.34*spec+.35*line(side,.0006)),1.);
        float light=.25+.18*pulse+.65*spec+sweep;
        color.rgb=mix(color.rgb,vec3(.005,.028,.034)+metal*(.035+spec*.18),edge*cover);
        float rails=.6*line(d+.002,.001)+line(d+.011,.0012)+.18*line(d+.017,.0004);
        float mark=abs(abs(p.y)-.356);
        float tick=line(mark-.011,.002)*line(d+.006,.003);
        tick+=line(abs(p.y)-.356,.0017)*line(d+.006,.003);
        float slash=p.x-.29*sign(p.y)+.78*(d+.006);
        float studs=(line(abs(slash)-.006,.002)+line(slash,.001))*line(d+.006,.0035);
        studs+=gauss((p.x+.30*sign(p.y))/.003)*line(d+.006,.002);
        color.rgb+=cover*(metal*light*rails+(.53+.45*sin(t*3.+arc*4.))*mint*(tick+studs));
        float glow=gauss((d+.010+tilt*.003)/.013)*(.04+.12*spec+.32*sweep);
        color+=vec4(metal,1.)*glow;
      }
      vec4 beforeOrbit=color;
      if(design==2)constellationLines(p,t);
      if(design>=3 && design<=5 && uNetwork) landscape(p,t);
      if(design>=6 && uNetwork) newScenes(p,t);
      if(orbital && (abs(sky.y)<.4 || (stellar && p.y<.24) || study>0)){
        float a=.27+.08*sin(t)+.09*uTilt.x;
        if(uNetwork) a=.225+.018*sin(t)+.03*uTilt.x;
        vec2 q=mat2(cos(a),sin(a),-sin(a),cos(a))*sky;
        float opening=.19+.052*cos(t)+.04*uTilt.y;
        if(uNetwork) opening=.255+.008*cos(t)+.008*uTilt.y;
        if(study==2) opening=.36+.015*cos(t)+.012*uTilt.y;
        q.y/=opening;
        float r=length(q);
        float theta=atan(q.y,q.x);
        float orbit=study==2?orbitRadius:.586+(uNetwork?0.:.012*hit);
        float dr=r-orbit;
        float nearSide=smoothstep(-.09,.09,q.y);
        float visibility=mix(smoothstep(radius,radius+.01,length(sky))*.55,1.,nearSide);
        float dust=fract(sin(dot(floor(p*860.),vec2(41.3,17.1)))*4153.);
        float bands=.52+.26*sin(dr*352.+sin(theta*3.-t*4.))+.22*cos(dr*710.);
        float disk=gauss((dr+.036)/.054)*bands*(.16+.58*dust);
        float rails=gauss(dr/.005)+.38*gauss((dr+.086)/.003)+.21*gauss((dr-.027)/.0025);
        float glint=pow(.5+.5*cos(theta-t*2.-.54),65.);
        float power=(disk+rails+gauss(dr/.022)*.15)*(.51+glint+hit*.35);
        vec2 moon=(q-orbit*vec2(cos(t*2.+.54),sin(t*2.+.54)))*vec2(1.,opening);
        power+=gauss(length(moon)/.009)+.46*gauss(length(moon)/.035);
        if(study==2){
          float shimmer=.5+.5*cos(3.*theta-2.*t);
          float strand=.4*disk+.35*rails+.035*gauss(dr/.018);
          vec3 tone=vec3(.08,.88,.79);
          if(crown==1) tone=vec3(1.,.65,.27);
          if(crown==2) tone=vec3(.12,.7,1.);
          if(crown==4) tone=mix(vec3(.71,.34,1.),mint,shimmer);
          if(design<1)color+=vec4(tone,1.)*visibility*strand*(.6+.4*shimmer);
        }else{
          color+=vec4(mix(mint,vec3(1.,.96,.79),glint),1.)*visibility*power*(uNetwork?.53:1.);
        }
        if(uNetwork && study>=5) innerMarks(p,sky,t);
        else if(uNetwork && study>0) studyMarks(p,sky,a,opening,t);
        else if(uNetwork && stellar) starMap(p,t,p-sky,a,opening);
        else if(uNetwork) satellites(q,opening,a,orbit,t,length(sky)-radius);
      }
      // Occlusion commune aux rails, aux particules et aux médaillons.
      if(study==2) color=mix(color,beforeOrbit,subjectMask);
      if(crown==0 && p.y>.04 && p.y<.72){
        // Éclairage rasant des volutes depuis le cœur de la candle.
        vec2 rayToCloud=p-vec2(.009,.405);
        float azimuth=atan(rayToCloud.x,-rayToCloud.y);
        float streaks=terrain(vec2(azimuth*14.+sin(t),2.+.55*cos(t)));
        float shafts=pow(streaks,3.)*smoothstep(.05,.24,abs(azimuth));
        shafts*=smoothstep(.05,.19,p.y)*(1.-smoothstep(.33,.415,p.y));
        color.rgb+=mint*cover*shafts*(.10+.26*min(color.g,.55));
        // Réponse locale de la brume au passage des trois étoiles filantes.
        float seconds=t*4.4563384;
        float left=gauss((seconds-11.24)/.54);
        float right=gauss((seconds-22.34)/.68);
        float light=gauss((seconds-2.16)/.59)*gauss((p.x-.16)/.22)
          +left*gauss((p.x+.35)/.2)+right*gauss((p.x-.35)/.2);
        float mist=gauss((p.y-.37+.36*abs(p.x))/.17);
        color.rgb+=mint*cover*mist*light*min(.21,color.g*.56);

        // Poussières proches, en suspension devant le bord des nuages.
        vec2 grid=p*vec2(8.,10.);
        vec2 cell=floor(grid);
        float seed=fract(sin(dot(cell,vec2(53.71,17.92)))*1309.);
        vec2 drift=.25*vec2(sin(t+seed*62.),cos(2.*t+seed*17.));
        vec2 local=(fract(grid)-.5-drift-uTilt*.12)/vec2(8.,10.);
        float sparkle=pow(.5+.5*cos(t*3.+seed*41.),6.);
        float soft=gauss(length(local)/.011)*.09;
        float point=gauss(length(local)/(.0015+.002*seed));
        float ray=gauss(local.x/.001)*gauss(local.y/.016)+gauss(local.y/.001)*gauss(local.x/.01);
        float alpha=(soft+point*.65+ray*sparkle*.23)*(.19+.81*sparkle);
        alpha*=smoothstep(.05,.2,p.y)*(1.-smoothstep(.57,.71,p.y))*step(.42,seed);
        color+=vec4(.49,1.,.91,1.)*alpha;
      }
      // La mèche prolonge exactement la bande de matière du sujet à z=0.
      vec2 art=p/vec2(1.07,1.48683)+.5;
      float x=breach.x, y=breach.y;
      if(abs(x)<.016 && art.y<.234 && y>-.19){
        float band=1.-abs(fract(art.y*16.)*2.-1.);
        float v=mix(1135.,1320.,band)/4736.;
        vec4 wick=texture(uSubject,(vec2(art.x,v)-vec2(.39564,.21875))/vec2(.22848,.53590));
        wick.rgb+=mint*wick.a*(1.-smoothstep(-.19,.25,y))*.72;
        color=wick+color*(1.-wick.a);
      }
      if(y<.08){
        float beam=gauss(x/.0024)*.83+gauss(x/.015)*.16;
        float flare=gauss(y/.0025)*exp(-abs(x)*12.)+gauss(x/.022)*gauss(y/.018)*.55;
        float tip=y+.19;
        float power=flare*(.64+.26*pulse+hit)+beam*(1.-smoothstep(.0,.117,-tip))*step(tip,.003);
        if(uFrame && !uNetwork && abs(x)<.095 && y>-.01){
          float crack=abs(x)*(.21+.08*sign(x))+.0025*sin(290.*x)+.002*sin(94.*x);
          power+=(line(y-crack,.0006)+line(y+crack*.7-.01,.0004))*exp(-abs(x)*31.)*(.46+hit);
        }
        color+=vec4(.55,1.,.91,1.)*power*(uNetwork && y>-.05?.38:1.);
      }
      if(crown==0 && abs(x)<.04 && y>-.19 && y<.39){
        // Une étincelle remonte la mèche et s'éteint à son extrémité.
        float phase=fract(3.*t/6.2831853+.21);
        float spark=gauss((y-.37+.57*phase)/.059)*sin(phase*3.14159265);
        color+=vec4(.26,1.,.86,1.)*spark*(.26*gauss(x/.017)+.43*gauss(x/.003));
      }
    }`;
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
    for (let y = 0; y < rows; y++) { const a = y * 2, b = a + 2; idx.push(a, b, a + 1, a + 1, b, b + 1); }
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
    const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(idx), gl.STATIC_DRAW);
    return { vao, vb, ib, count: idx.length };
  }

  async function imageSource(blob) {
    if (typeof ImageBitmap !== "undefined" && blob instanceof ImageBitmap) return blob;
    if (typeof blob === "string") blob = await fetch(new URL(blob, location.href)).then((r) => { if (!r.ok) throw Error(`Asset ${r.status}`); return r.blob(); });
    if (window.createImageBitmap) return createImageBitmap(blob, {premultiplyAlpha:"premultiply"});
    return new Promise((resolve, reject) => { const im = new Image(); im.onload = () => resolve(im); im.onerror = reject; im.src = URL.createObjectURL(blob); });
  }

  const MONOLITHE_PLANES = [
    ["01_fond.webp", [0, 0, 1, 1], -50, -40, .5068, 1],
    ["02_nebuleuse.webp", [0, 0, 1, 0.58383], -42, -42, 0, 1, 1],
    ["03_etoiles_loin.webp", [0, 0, 1, 0.48057], -36, -36, 0, 1, 0.8],
    ["04_etoiles_proches.webp", [0.01061, 0, 1, 0.48079], -25, -25, 0, 1, 0.9],
    ["05_halo.webp", [0.20047, 0.09037, 0.81958, 0.72255], -3, -3, 0, 1, 0.85],
    ["06_monolithe.webp", [0.39564, 0.21875, 0.62412, 0.75465], 0, 0, 0, 1, 1],
    ["07_lueur_symbole.webp", [0.37117, 0.34333, 0.65419, 0.52238], 0, 0, 0, 1, 1, "screen"],
    ["08_brume.webp", [0.21226, 0.5209, 0.8066, 0.91892], 6, 16, 0.549, 0.7812, 0.92],
    ["09_nuages.webp", [0, 0.51605, 1, 1], 26, 58, 0.5173, .95],
  ];
  function makePresetLayers(name, source) {
    if (name !== "monolithe") return source.map(l => ({...l}));
    const frame = source.find(l => l.preset === "monolithe-frame" || l.roles?.includes("frame"));
    const planes = MONOLITHE_PLANES.map(([file, rect, depth, depth2, start, end], i) => ({
      url: "img/monolithe/" + file, preset: name, depth, depth2,
      rect: {x: rect[0], y: rect[1], w: rect[2]-rect[0], h: rect[3]-rect[1]},
      grad: [start,end], warp: [0,.001,0,0,.0012,0,0,.012,.011][i],
      tw: [0,0,.60,.45][i], pulse: i === 6, subject: i === 5,
      blend: i === 6 ? "plus-lighter" : "normal", dof: ![2,3,5,6].includes(i)
    }));
    planes.push({particles:true, preset:"monolithe-particles", opacity:1});
    if (frame) planes.push({...frame, depth:0,depth2:0,preset:"monolithe-frame"});
    return planes;
  }

  function texture(gl, source, mip = true) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D,k,gl.CLAMP_TO_EDGE);
    if(source) {
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,source);
      if(mip) gl.generateMipmap(gl.TEXTURE_2D);
      source.close?.();
    }
    return tex;
  }

  // Les attributs des particules restent sur le GPU pendant toute la boucle.
  function dustBuffer(gl, data, sprites, opacity, outer=false) {
    const vao=gl.createVertexArray();
    gl.bindVertexArray(vao);
    const buffer=gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(data.flat()),gl.STATIC_DRAW);
    for(const [index,size,offset] of [[0,4,0],[1,4,4],[2,3,8]]){
      gl.enableVertexAttribArray(index);
      gl.vertexAttribPointer(index,size,gl.FLOAT,false,44,offset*4);
      gl.vertexAttribDivisor(index,sprites?1:0);
    }
    if(sprites){
      gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([0,0,1,0,0,1,1,1]),gl.STATIC_DRAW);
      gl.enableVertexAttribArray(3);
      gl.vertexAttribPointer(3,2,gl.FLOAT,false,0,0);
    }
    return {vao,count:data.length,sprites,opacity,outer};
  }

  async function makeRenderer(canvas, layers, amount, videos) {
    const gl=canvas.getContext("webgl2",{alpha:true,antialias:false,premultipliedAlpha:true});
    if(!gl) return null;
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);
    const mono=layers.some(l=>l.subject);
    const custom=layers.find(l=>l.preset==="monolithe-frame");
    const padX=Math.max(mono && eclipse ? (design>=3 ? .32 : ecosystem ? .26 : .21) : .07,...layers.map(l=>l.bleed?.x||0));
    const padY = Math.max(mono ? .225 : .07, ...layers.map(l => l.bleed?.y || 0));
    const sx=1+2*padX, sy=1+2*padY;
    const pass=(v,f)=>{
      const p=program(gl,v,f), u=uniformMap(gl,p);
      return ()=>{gl.useProgram(p);return u;};
    };
    const plan=pass(vertex,fragment), dust=pass(dustVertex,dustFragment);
    const filter=pass(fullscreen,blur), finish=pass(fullscreen,composite);
    const vao=gl.createVertexArray(), mesh=makeMesh(gl);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0,2,gl.FLOAT,false,0,0);
    const tex2D=gl.TEXTURE_2D;
    const bind=(unit,tex)=>{gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(tex2D,tex);};
    let vi=0;
    const planes=await Promise.all(layers.filter(l=>!l.particles && (l.url||l.blob||l.video)).map(async l=>{
      const video=l.video?videos[vi++]:null;
      const src=video||await imageSource(l.blob||l.url);
      if(video && video.readyState<2)await new Promise((ok,fail)=>{
        video.addEventListener("loadeddata",ok,{once:true});
        video.addEventListener("error",fail,{once:true});
      });
      return {l,video,tex:texture(gl,src,!video)};
    }));
    const subject=planes.find(p=>p.l.subject);
    const centers=new Float32Array(marks.length*2);
    const visibility=new Float32Array(marks.length), nodes=new Float32Array(24);
    const symbols=mono && ecosystem ? await loadMarks(gl).catch(e=>{
      console.warn("Gravures indisponibles, retour à Éclipse",e);
      return null;
    }) : null;
    const whale=mono && design===3 ? whaleAtlas() : null;
    const whaleTex=whale ? texture(gl,null,false) : null;
    const dusts=[];
    let seed=127;
    const random=()=> (seed=seed*16807%2147483647)/2147483647;
    let atlas=null;
    if(mono){
      const [rows,img]=await Promise.all([fetch("img/monolithe/particules.json").then(r=>r.json()), imageSource("img/monolithe/particules_atlas.webp")]);
      atlas=texture(gl,img);
      gl.texParameteri(tex2D,gl.TEXTURE_MAX_LEVEL,2);
      rows.forEach(p=>p[8]-=.5);
      dusts.push(dustBuffer(gl,rows,true,1));
      dusts.push(dustBuffer(gl,rows.filter((p,i)=>i%20===0),true,.8,true));
    }
    for(const l of layers.filter(l=>l.particles)){
      const rows=Array.from({length:mono?650:l.count||700},()=>{
        const x=random(),y=random(),a=random(),b=random();
        const depth=mono?a*1.1-.48:((l.depth||0)*(1-a)+(l.depth2??l.depth??0)*a)/100;
        return [x,y,.002+.005*b,0,0,0,0,0,depth,a,b];
      });
      dusts.push(dustBuffer(gl, rows, false, mono ? .38 : l.opacity ?? .55));
    }

    const depth=gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER,depth);
    function target(withDepth){
      const tex=texture(gl,null,false), fbo=gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,tex2D,tex,0);
      if(withDepth)gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,depth);
      return {tex,fbo};
    }
    const scene=target(true), horizontal=target(false), bloom=target(false);
    function size(rt,w,h){
      bind(0,rt.tex);
      gl.texImage2D(tex2D,0,gl.RGBA8,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
    }
    let width=0,height=0;
    function draw(w,h,x,y,t,animated=true){
      const W=Math.round(w*sx),H=Math.round(h*sy),bw=Math.max(1,W>>2),bh=Math.max(1,H>>2);
      if(width!==W||height!==H){
        canvas.width=width=W;canvas.height=height=H;
        gl.bindRenderbuffer(gl.RENDERBUFFER,depth);
        gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT24,W,H);
        size(scene,W,H);size(horizontal,bw,bh);size(bloom,bw,bh);
      }
      const cx=x*.31,cy=-y*.235,hw=sx*.5,hh=sy*CARD_ASPECT*.5,n=.05;
      const proj=m4.frustum((-hw-cx)*n/D,(hw-cx)*n/D,(-hh-cy)*n/D,(hh-cy)*n/D,n,30);
      const mvp=m4.mul(proj,m4.translate(-cx,-cy,-D));
      const scale=DEPTH_SCALE*amount, zoom=mono?ZOOM:1;
      function common(u){
        gl.uniformMatrix4fv(u.uMvp,false,mvp);
        gl.uniform1f(u.uZoom,zoom);
        gl.uniform1f(u.uTime,t);
        gl.uniform1i(u.uTex,0);
      }
      function layer({l,tex,video},depthOnly=false){
        const u=plan();
        common(u);
        gl.bindVertexArray(mesh.vao);
        const b=video?null:l.bleed;
        const r=b?{x:-b.x,y:-b.y,w:1+2*b.x,h:1+2*b.y}:l.rect||{x:0,y:0,w:1,h:1};
        const d=l.depth||0, d2=l.depth2??d;
        const pad = !l.bleed && !video && (d || d2) ? .18 : 0;
        gl.uniform4f(u.uMesh,r.x-(r.x<=0?pad:0),r.y-(r.y<=0?pad:0),
          r.x+r.w+(r.x+r.w>=1?pad:0),r.y+r.h+(r.y+r.h>=1?pad:0));
        gl.uniform4f(u.uRect,r.x,r.y,r.w,r.h);
        gl.uniform2f(u.uWindow,W,H); gl.uniform2f(u.uSize,w,h);
        gl.uniform2f(u.uGrad,...(l.grad||[0,1]));
        gl.uniform2f(u.uDepth,Math.max(-1,Math.min(1,d*scale/100)),Math.max(-1,Math.min(1,d2*scale/100)));
        gl.uniform1f(u.uZoom,l.preset==="monolithe-frame"?1:zoom);
        gl.uniform1f(u.uDof,l.dof===false?0:1);
        gl.uniform1f(u.uWarp,l.warp||0);
        gl.uniform1f(u.uTw,l.tw||0);
        gl.uniform1f(u.uShock,mono && !ecosystem && animated && d<-10?1:0);
        // Écosystème conserve le niveau lumineux du symbole sur toute la boucle.
        const symbolLight=ecosystem ? .16 : .09 + .07 * Math.cos(4*t);
        gl.uniform1f(u.uOpacity,l.pulse ? symbolLight : l.opacity ?? 1);
        gl.uniform1i(u.uOutside,!!l.outsideOnly);
        gl.uniform1i(u.uDepthPass,depthOnly);
        bind(0,tex);
        if(video && !depthOnly && video.readyState>=2)gl.texImage2D(tex2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,video);
        gl.blendFunc(gl.ONE,l.blend==="plus-lighter"?gl.ONE:l.blend==="screen"?gl.ONE_MINUS_SRC_COLOR:gl.ONE_MINUS_SRC_ALPHA);
        gl.drawElements(gl.TRIANGLES,mesh.count,gl.UNSIGNED_INT,0);
      }
      function drawDust(outer){
        if(!dusts.length)return;
        const u=dust();
        common(u);
        gl.uniform1f(u.uScale,scale);
        gl.uniform1f(u.uWidth,w);
        gl.uniform1i(u.uOuter,outer);
        bind(0,atlas||planes[0]?.tex||null);
        for(const p of dusts){
          if(p.outer!==outer)continue;
          gl.bindVertexArray(p.vao);
          gl.uniform1i(u.uSprites,p.sprites);
          gl.uniform1f(u.uOpacity,p.opacity);
          gl.blendFunc(gl.ONE,p.sprites?gl.ONE_MINUS_SRC_ALPHA:gl.ONE);
          if(p.sprites)gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,p.count);
          else gl.drawArrays(gl.POINTS,0,p.count);
        }
      }
      // Couleur dans l'ordre de la pile. La profondeur ne sert qu'à masquer la poussière.
      gl.bindFramebuffer(gl.FRAMEBUFFER,scene.fbo);
      gl.viewport(0,0,W,H);
      gl.depthMask(true);
      gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.BLEND);
      for(const p of planes)if(!p.l.bleed)layer(p);
      if(dusts.length){
        gl.enable(gl.DEPTH_TEST);
        gl.colorMask(false,false,false,false);
        for(const p of planes)if(!p.l.bleed&&!p.l.pulse)layer(p,true);
        gl.colorMask(true,true,true,true);
        gl.depthMask(false);
        drawDust(false);
        gl.disable(gl.DEPTH_TEST);
      }
      gl.disable(gl.BLEND);
      gl.bindVertexArray(vao);
      gl.viewport(0,0,bw,bh);
      const f=filter();
      gl.uniform1i(f.uTex,0);
      for(const [src,dest] of [[scene,horizontal],[horizontal,bloom]]){
        gl.bindFramebuffer(gl.FRAMEBUFFER,dest.fbo);
        bind(0,src.tex);
        gl.uniform1i(f.uExtract,src===scene);
        gl.uniform2f(f.uStep,src===scene?1/bw:0,src===scene?0:1/bh);
        gl.drawArrays(gl.TRIANGLES,0,3);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER,null);
      gl.viewport(0,0,W,H);
      const u=finish();
      bind(0,scene.tex);bind(1,bloom.tex);bind(2,subject?.tex||scene.tex);
      bind(3,symbols||scene.tex);
      gl.uniform1i(u.uMarks,3);
      if(whale){
        whale.paint(animated?t:1);
        bind(4,whaleTex);
        gl.texImage2D(tex2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,whale.atlas);
        gl.uniform1i(u.uWhale,4);
      }
      gl.uniform1i(u.uNetwork,!!symbols);
      if(symbols && study){
        placeStudy(nodes,animated?t:0);
        gl.uniform4fv(u.uStars,nodes);
      }else if(symbols && constellation){
        placeStars(nodes,animated?t:0,x,y);
        gl.uniform4fv(u.uStars,nodes);
      }else if(symbols){
        placeMarks(centers,visibility,animated?t:0);
        gl.uniform2fv(u.uCenters,centers);
        gl.uniform1fv(u.uVisibility,visibility);
      }
      gl.uniform1i(u.uScene,0);gl.uniform1i(u.uBloom,1);gl.uniform1i(u.uSubject,2);
      gl.uniform2f(u.uSpan,sx,sy*CARD_ASPECT);
      gl.uniform2f(u.uTilt,x,y);
      gl.uniform1f(u.uPixel,1/w);
      gl.uniform1f(u.uTime,t);
      gl.uniform1i(u.uMono,mono);
      gl.uniform1i(u.uFrame,!custom);
      gl.uniform1i(u.uAnimate,animated);
      gl.drawArrays(gl.TRIANGLES,0,3);
      gl.enable(gl.BLEND);
      for(const p of planes)if(p.l.bleed)layer(p);
      drawDust(true);
      return canvas;
    }
    const sky=mono && study===2 ? makeCrownSky() : null;
    return {draw,mono,padX,padY,gl,sky};
  }

  let mounted=null;
  function unmount(){
    if(!mounted)return;
    cancelAnimationFrame(mounted.raf);
    mounted.canvas.remove();
    mounted.sky?.remove();
    mounted=null;
  }
  async function mount(layers,amount){
    unmount();
    if(reduced()||!layers.length)return false;
    const front=document.getElementById("front"),card=document.getElementById("card");
    const canvas=document.createElement("canvas");
    canvas.className="card__gl-stack";
    canvas.setAttribute("aria-hidden","true");
    const state=mounted={canvas,raf:0};
    try {
      const renderer=await makeRenderer(canvas,layers,amount,Array.from(front.querySelectorAll(".plx-video")));
      if(mounted!==state||!renderer)return false;
      const {padX,padY,draw,gl,sky}=renderer;
      if(sky){
        state.sky=sky.canvas;
        state.sky.className="crown-sky";
        state.sky.setAttribute("aria-hidden","true");
        document.getElementById("stage").prepend(state.sky);
      }
      Object.assign(canvas.style,{left:-padX*100+"%",top:-padY*100+"%",width:(1+2*padX)*100+"%",height:(1+2*padY)*100+"%"});
      const start=performance.now();
      let since=start,frames=0,resolution=Math.min(2,devicePixelRatio||1);
      const frame=now=>{
        if(mounted!==state)return;
        if(reduced()||gl.isContextLost()){
          unmount();card.classList.remove("plx-gl");return;
        }
        const still=card.classList.contains("plx-still");
        const axis=k=>still?0:Math.min(1,Math.max(-1,+card.style.getPropertyValue("--par-"+k)));
        const t=(now-start)*Math.PI/(ecosystem?14000:7000);
        if(sky) sky.render(still || !document.getElementById("animateFrame")?.checked ? 0 : t);
        draw(Math.max(1,front.clientWidth*resolution),Math.max(1,front.clientHeight*resolution),axis("x"),axis("y"),t,document.getElementById("animateFrame")?.checked!==false);
        frames++;
        if(!document.hidden && now-since>1500){
          if(frames*1000/(now-since)<40)resolution=Math.max(.85,resolution*.8);
          since=now;frames=0;
        }
        const mirror=document.querySelector(".stage.scene .card-reflection .card__gl-stack");
        if(mirror){
          if(mirror.width!==canvas.width||mirror.height!==canvas.height){
            mirror.width=canvas.width;mirror.height=canvas.height;
          }
          const ctx=mirror.getContext("2d");
          ctx.globalCompositeOperation="copy";
          ctx.drawImage(canvas,0,0);
        }
        state.raf=requestAnimationFrame(frame);
      };
      frame(start);
      const error=gl.getError();
      if(error)throw Error("Erreur de dessin WebGL "+error);
      front.appendChild(canvas);
      return true;
    } catch(e){
      if(state===mounted)unmount();
      console.warn("Repli CSS de la parallaxe",e);
      return false;
    }
  }
  window.CardParallaxGL={mount,unmount,makePresetLayers,makeRenderer};
})();
