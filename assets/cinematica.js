/* =====================================================================
   cinematica.js — "Kill-cam" cinematográfica para Batalla de Misiles
   ---------------------------------------------------------------------
   Requiere three.js r128 cargado antes como global THREE
   (ya está en assets/three.min.js). Sin dependencias ni build.

   Uso:
     await Cinematica.play({
       shooter: 0,                 // equipo que dispara: 0 azul, 1 rojo
       shooterShip: "Halcón",      // nombre del caza que dispara
       victimShip: "Víbora",       // nombre del caza derribado
       shooterName: "Jugador 1",   // piloto que dispara
       victimName: "Jugador 2",    // piloto derribado
       final: false,               // true si es el último caza rival
       onLaunch: () => {},         // se llama al encender el misil (sonido)
       onImpact: () => {}          // se llama en el impacto (sonido)
     });

   - Se puede saltar tocando la pantalla, con Escape, Enter o Espacio.
   - Devuelve una promesa que se resuelve al terminar o al saltarla.
   - Si no hay WebGL o el usuario pidió "reducir movimiento",
     play() se resuelve al instante sin mostrar nada.
   - Cinematica.preload() arma la escena por adelantado (opcional).
   - Cinematica.enabled / Cinematica.setEnabled(bool) (se guarda en
     localStorage con la clave "bm-cine").
   - Todo lo aleatorio es solo visual: no toca el estado del juego,
     así que es seguro en el modo en red.
   ===================================================================== */
(() => {
"use strict";

const T = window.THREE;
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} }
};
const api = {
  supported: false,
  enabled: store.get("bm-cine") !== "0",
  playing: false,
  setEnabled(on) { api.enabled = !!on; store.set("bm-cine", on ? "1" : "0"); },
  preload() {},
  play() { return Promise.resolve(false); }
};
window.Cinematica = api;
if (!T) return;

const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

// ---------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const rand = (a, b) => a + Math.random() * (b - a);
const lin = hex => new T.Color(hex).convertSRGBToLinear();
function mulberry(seed) {
  return () => {
    seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function noise2(seed) {
  const r = mulberry(seed), P = new Uint8Array(512), V = new Float32Array(256);
  for (let i = 0; i < 256; i++) { P[i] = i; V[i] = r(); }
  for (let i = 255; i > 0; i--) { const j = (r() * (i + 1)) | 0; const tmp = P[i]; P[i] = P[j]; P[j] = tmp; }
  for (let i = 0; i < 256; i++) P[i + 256] = P[i];
  const v = (x, y) => V[P[P[x & 255] + (y & 255)]];
  const n = (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), w = yf * yf * (3 - 2 * yf);
    return lerp(lerp(v(xi, yi), v(xi + 1, yi), u), lerp(v(xi, yi + 1), v(xi + 1, yi + 1), u), w);
  };
  return {
    fbm(x, y, o = 5) { let s = 0, a = .5, f = 1, nn = 0; for (let i = 0; i < o; i++) { s += n(x * f, y * f) * a; nn += a; a *= .5; f *= 2.03; } return s / nn; },
    ridge(x, y, o = 5) { let s = 0, a = .5, f = 1, nn = 0; for (let i = 0; i < o; i++) { const k = 1 - Math.abs(n(x * f, y * f) * 2 - 1); s += k * k * a; nn += a; a *= .5; f *= 2.1; } return s / nn; }
  };
}
function canvasTex(size, draw, srgb = true) {
  const c = document.createElement("canvas"); c.width = c.height = size;
  draw(c.getContext("2d"), size);
  const t = new T.CanvasTexture(c);
  if (srgb) t.encoding = T.sRGBEncoding;
  return t;
}

// ---------------------------------------------------------------------
// Estilos y DOM de la cinemática
// ---------------------------------------------------------------------
const CSS = `
.cine{position:fixed;inset:0;z-index:70;background:#000;display:grid;place-items:center;opacity:0;transition:opacity .3s ease;touch-action:none;user-select:none;-webkit-user-select:none;cursor:pointer}
.cine.on{opacity:1}
.cine[hidden]{display:none!important}
.cine-view{position:relative;overflow:hidden;background:#000}
.cine-view canvas{position:absolute;inset:0;width:100%;height:100%;display:block}
.cine-view::after{content:"";position:absolute;inset:0;pointer-events:none;background:radial-gradient(ellipse at center,rgba(0,0,0,0) 55%,rgba(0,0,0,.55) 100%)}
.cine-bar{position:absolute;left:0;right:0;height:0;background:#000;z-index:3;transition:height .5s cubic-bezier(.2,.8,.2,1)}
.cine-bar.t{top:0}.cine-bar.b{bottom:0}
.cine.on .cine-bar{height:6%}
.cine-flash{position:absolute;inset:0;background:#fff4dc;opacity:0;pointer-events:none;z-index:2}
.cine-tag{position:absolute;left:4%;top:9%;z-index:4;font:700 clamp(10px,2.6vw,14px)/1 "Rajdhani","Segoe UI",system-ui,sans-serif;letter-spacing:.22em;text-transform:uppercase;color:#eaf1ff;text-shadow:0 1px 3px rgba(0,0,0,.9);opacity:0;transition:opacity .25s}
.cine-tag.on{opacity:.9}
.cine-tag i{display:inline-block;width:.6em;height:.6em;border-radius:50%;background:#ff3b30;margin-right:.6em;vertical-align:.05em;animation:cineblink 1s infinite}
@keyframes cineblink{50%{opacity:.2}}
.cine-cap{position:absolute;left:0;right:0;bottom:11%;z-index:4;text-align:center;pointer-events:none;padding:0 4%}
.cine-title{font:400 clamp(28px,8.5vw,60px)/1 "Russo One","Arial Black",Impact,system-ui,sans-serif;font-style:italic;text-transform:uppercase;letter-spacing:.02em;color:#fff;opacity:0;transform:scale(1.5);filter:blur(6px);transition:opacity .25s,transform .45s cubic-bezier(.2,1.4,.4,1),filter .35s;text-shadow:0 0 18px var(--glow),0 0 42px var(--glow),0 3px 0 rgba(0,0,0,.6)}
.cine-title.on{opacity:1;transform:scale(1);filter:none}
.cine-sub{margin-top:.5em;font:700 clamp(12px,3.4vw,19px)/1.25 "Rajdhani","Segoe UI",system-ui,sans-serif;letter-spacing:.18em;text-transform:uppercase;color:#eaf1ff;text-shadow:0 1px 4px rgba(0,0,0,.95);opacity:0;transform:translateY(10px);transition:opacity .35s,transform .35s}
.cine-sub.on{opacity:1;transform:none}
.cine-sub b{color:var(--hi)}
.cine-skip{position:absolute;right:4%;bottom:8.5%;z-index:4;font:700 clamp(10px,2.4vw,13px)/1 "Rajdhani","Segoe UI",system-ui,sans-serif;letter-spacing:.2em;text-transform:uppercase;color:rgba(234,241,255,.6);text-shadow:0 1px 3px #000}
`;
let dom = null;
function buildDom() {
  if (dom) return dom;
  const st = document.createElement("style"); st.textContent = CSS; document.head.appendChild(st);
  const root = document.createElement("div"); root.className = "cine"; root.hidden = true;
  root.setAttribute("role", "dialog"); root.setAttribute("aria-label", "Cinemática de derribo");
  root.innerHTML = `<div class="cine-view"><canvas class="cine-gl"></canvas><canvas class="cine-hud"></canvas>
    <div class="cine-flash"></div><div class="cine-bar t"></div><div class="cine-bar b"></div>
    <div class="cine-tag"></div><div class="cine-cap"><div class="cine-title"></div><div class="cine-sub"></div></div>
    <div class="cine-skip">Toca para saltar ▸▸</div></div>`;
  document.body.appendChild(root);
  const q = s => root.querySelector(s);
  dom = { root, view: q(".cine-view"), gl: q(".cine-gl"), hud: q(".cine-hud"), flash: q(".cine-flash"), tag: q(".cine-tag"), title: q(".cine-title"), sub: q(".cine-sub") };
  dom.hctx = dom.hud.getContext("2d");
  return dom;
}

// ---------------------------------------------------------------------
// Partículas (humo, fuego, chispas) — un único draw call por sistema
// ---------------------------------------------------------------------
const P_VS = `
attribute float size; attribute float alpha; attribute vec3 color;
uniform float scale; uniform float fogDensity;
varying float vA; varying vec3 vC; varying float vFog;
void main(){
  vA = alpha; vC = color;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float d = max(0.1, -mv.z);
  gl_PointSize = alpha <= 0.0 ? 0.0 : clamp(size * scale / d, 1.0, 1024.0);
  vFog = 1.0 - exp(-fogDensity * fogDensity * d * d);
  gl_Position = projectionMatrix * mv;
}`;
const P_FS = `
uniform sampler2D map; uniform vec3 fogColor; uniform float additive;
varying float vA; varying vec3 vC; varying float vFog;
void main(){
  vec4 t = texture2D(map, gl_PointCoord);
  vec3 c = vC * t.rgb; float a = t.a * vA;
  if (additive > 0.5) a *= (1.0 - vFog); else c = mix(c, fogColor, vFog);
  if (a < 0.004) discard;
  gl_FragColor = vec4(c, a);
  #include <tonemapping_fragment>
  #include <encodings_fragment>
}`;
class Particles {
  constructor(max, tex, additive) {
    this.max = max; this.head = 0;
    const f = n => new Float32Array(n);
    Object.assign(this, { p: f(max * 3), v: f(max * 3), life: f(max), max0: f(max), s0: f(max), s1: f(max), c0: f(max * 3), c1: f(max * 3), a0: f(max), drag: f(max), grav: f(max), fade: f(max), size: f(max), alpha: f(max), col: f(max * 3) });
    const g = new T.BufferGeometry();
    const attr = (a, n) => new T.BufferAttribute(a, n).setUsage(T.DynamicDrawUsage);
    g.setAttribute("position", attr(this.p, 3)); g.setAttribute("size", attr(this.size, 1));
    g.setAttribute("alpha", attr(this.alpha, 1)); g.setAttribute("color", attr(this.col, 3));
    this.geo = g;
    this.mat = new T.ShaderMaterial({
      uniforms: { map: { value: tex }, scale: { value: 800 }, fogColor: { value: new T.Color() }, fogDensity: { value: 0 }, additive: { value: additive ? 1 : 0 } },
      vertexShader: P_VS, fragmentShader: P_FS, transparent: true, depthWrite: false,
      blending: additive ? T.AdditiveBlending : T.NormalBlending
    });
    this.points = new T.Points(g, this.mat); this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 3 : 2;
  }
  clear() { this.life.fill(0); this.alpha.fill(0); this.geo.attributes.alpha.needsUpdate = true; }
  spawn(o) {
    const i = this.head; this.head = (this.head + 1) % this.max;
    const i3 = i * 3;
    this.p[i3] = o.x; this.p[i3 + 1] = o.y; this.p[i3 + 2] = o.z;
    this.v[i3] = o.vx || 0; this.v[i3 + 1] = o.vy || 0; this.v[i3 + 2] = o.vz || 0;
    this.life[i] = this.max0[i] = o.life;
    this.s0[i] = o.s0; this.s1[i] = o.s1 != null ? o.s1 : o.s0;
    const c0 = o.c0, c1 = o.c1 || o.c0, k0 = o.k0 || 1, k1 = o.k1 != null ? o.k1 : k0;
    this.c0[i3] = c0.r * k0; this.c0[i3 + 1] = c0.g * k0; this.c0[i3 + 2] = c0.b * k0;
    this.c1[i3] = c1.r * k1; this.c1[i3 + 1] = c1.g * k1; this.c1[i3 + 2] = c1.b * k1;
    this.a0[i] = o.a != null ? o.a : 1; this.drag[i] = o.drag || 0; this.grav[i] = o.grav || 0; this.fade[i] = o.fadeIn || .06;
  }
  update(dt) {
    const { p, v, life, max0, s0, s1, c0, c1, a0, drag, grav, fade, size, alpha, col } = this;
    for (let i = 0; i < this.max; i++) {
      if (life[i] <= 0) { alpha[i] = 0; continue; }
      life[i] -= dt;
      if (life[i] <= 0) { alpha[i] = 0; continue; }
      const i3 = i * 3, t = 1 - life[i] / max0[i], dk = Math.max(0, 1 - drag[i] * dt);
      v[i3] *= dk; v[i3 + 1] = v[i3 + 1] * dk - grav[i] * dt; v[i3 + 2] *= dk;
      p[i3] += v[i3] * dt; p[i3 + 1] += v[i3 + 1] * dt; p[i3 + 2] += v[i3 + 2] * dt;
      size[i] = lerp(s0[i], s1[i], 1 - (1 - t) * (1 - t));
      alpha[i] = a0[i] * Math.min(1, t / fade[i]) * Math.pow(1 - t, 1.3);
      col[i3] = lerp(c0[i3], c1[i3], t); col[i3 + 1] = lerp(c0[i3 + 1], c1[i3 + 1], t); col[i3 + 2] = lerp(c0[i3 + 2], c1[i3 + 2], t);
    }
    const a = this.geo.attributes;
    a.position.needsUpdate = a.size.needsUpdate = a.alpha.needsUpdate = a.color.needsUpdate = true;
  }
}

// ---------------------------------------------------------------------
// Escena persistente (se crea una sola vez): cielo, terreno, nubes, luces
// ---------------------------------------------------------------------
const SUN_DIR = new T.Vector3(.78, .13, -.62).normalize();
const FOG_HEX = 0xd49a82, FOG_DENSITY = .00021;
const SKY_VS = `varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const SKY_FS = `
uniform vec3 top, mid, hor, gnd, sunCol, sunDir; varying vec3 vDir;
void main(){
  vec3 d = normalize(vDir); float h = d.y;
  vec3 c = mix(hor, mid, smoothstep(0.0, 0.16, h));
  c = mix(c, top, smoothstep(0.1, 0.7, h));
  c = mix(c, gnd, smoothstep(0.0, -0.2, h));
  float s = max(dot(d, normalize(sunDir)), 0.0);
  c += sunCol * (pow(s, 6.0) * 0.35 + pow(s, 48.0) * 0.9 + pow(s, 1200.0) * 14.0);
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <encodings_fragment>
}`;

let W3 = null; // mundo 3D persistente
function buildWorld() {
  if (W3) return W3;
  const d = buildDom();
  const renderer = new T.WebGLRenderer({ canvas: d.gl, antialias: true, powerPreference: "high-performance" });
  if (!renderer.getContext()) throw new Error("sin WebGL");
  renderer.setPixelRatio(Math.min(1.5, devicePixelRatio || 1));
  renderer.outputEncoding = T.sRGBEncoding;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = .95;

  const scene = new T.Scene();
  scene.fog = new T.FogExp2(lin(FOG_HEX), FOG_DENSITY);
  const camera = new T.PerspectiveCamera(50, 1, 1, 40000);

  // Cielo de atardecer con sol
  const skyMat = new T.ShaderMaterial({
    uniforms: {
      top: { value: lin(0x232a58) }, mid: { value: lin(0x9a6488) }, hor: { value: lin(0xffb98a) },
      gnd: { value: lin(FOG_HEX) }, sunCol: { value: lin(0xffe2b0) }, sunDir: { value: SUN_DIR }
    },
    vertexShader: SKY_VS, fragmentShader: SKY_FS, side: T.BackSide, depthWrite: false, fog: false
  });
  const sky = new T.Mesh(new T.SphereGeometry(30000, 48, 24), skyMat);
  sky.renderOrder = -1; scene.add(sky);

  // Reflejos para el metal de los aviones
  try {
    const env = new T.Scene(); env.add(new T.Mesh(new T.SphereGeometry(100, 32, 16), skyMat));
    scene.environment = new T.PMREMGenerator(renderer).fromScene(env, .02).texture;
  } catch (e) {}

  // Luces
  const sun = new T.DirectionalLight(lin(0xffcf98), 2.4); sun.position.copy(SUN_DIR).multiplyScalar(1000); scene.add(sun, sun.target);
  scene.add(new T.HemisphereLight(lin(0x9aa6d8), lin(0x8a4a2e), .75));

  // Terreno: cañones y mesetas de desierto, con colores por altura y pendiente
  const N = noise2(7), SIZE = 26000, SEG = 230;
  const tg = new T.PlaneGeometry(SIZE, SIZE, SEG, SEG); tg.rotateX(-Math.PI / 2);
  const pos = tg.attributes.position;
  const hts = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + 900, z = pos.getZ(i);
    let h = N.ridge(x / 3000, z / 3000, 5) * 820 + N.fbm(x / 650 + 9, z / 650 - 3, 4) * 180 - 120;
    const step = 70, k = h / step, f = k - Math.floor(k);
    h = lerp(h, (Math.floor(k) + smooth(.55, .95, f)) * step, .6); // escalones de meseta
    hts[i] = h; pos.setY(i, h);
  }
  tg.computeVertexNormals();
  const nor = tg.attributes.normal, cols = new Float32Array(pos.count * 3);
  const cLow = lin(0x4a2418), cMid = lin(0x9c5434), cHigh = lin(0xd08a58), cRock = lin(0x5a2a1e), cSand = lin(0xc7956a);
  const tmp = new T.Color(), rv = mulberry(3);
  for (let i = 0; i < pos.count; i++) {
    const h = hts[i], t = clamp(h / 760, 0, 1), slope = 1 - nor.getY(i);
    tmp.copy(cLow).lerp(cMid, smooth(0, .45, t)).lerp(cHigh, smooth(.45, 1, t));
    tmp.lerp(cSand, smooth(.82, .98, nor.getY(i)) * .35 * (1 - t));
    tmp.lerp(cRock, clamp(slope * 1.8, 0, .65));
    tmp.multiplyScalar(.86 + .14 * Math.sin(h * .21) + rv() * .08); // estratos
    cols.set([tmp.r, tmp.g, tmp.b], i * 3);
  }
  tg.setAttribute("color", new T.BufferAttribute(cols, 3));
  const terrain = new T.Mesh(tg, new T.MeshLambertMaterial({ vertexColors: true }));
  terrain.position.x = 900; scene.add(terrain);

  // Nubes estiradas en el horizonte
  const cloudTex = canvasTex(256, (g, s) => {
    const r = mulberry(21);
    for (let i = 0; i < 40; i++) {
      const x = s * (.15 + r() * .7), y = s * (.4 + r() * .2), rad = s * (.06 + r() * .14);
      const gr = g.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, `rgba(255,255,255,${.18 + r() * .2})`); gr.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = gr; g.fillRect(0, 0, s, s);
    }
  });
  const rc = mulberry(31);
  for (let i = 0; i < 22; i++) {
    const ang = rand(-1.4, 1.4) + Math.atan2(SUN_DIR.z, SUN_DIR.x) * .3, dist = 9000 + rc() * 9000;
    const sp = new T.Sprite(new T.SpriteMaterial({ map: cloudTex, color: lin(rc() < .5 ? 0xffb08a : 0xd88aa0), transparent: true, opacity: .55 + rc() * .3, fog: false, depthWrite: false }));
    sp.position.set(900 + Math.cos(ang) * dist, 1700 + rc() * 2600, Math.sin(ang) * dist);
    sp.scale.set(4000 + rc() * 5000, 600 + rc() * 700, 1);
    scene.add(sp);
  }

  // Texturas compartidas
  const softTex = canvasTex(64, (g, s) => {
    const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(.3, "rgba(255,255,255,.6)"); gr.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = gr; g.fillRect(0, 0, s, s);
  }, false);
  const smokeTex = canvasTex(128, (g, s) => {
    const r = mulberry(5);
    for (let i = 0; i < 28; i++) {
      const x = s / 2 + (r() - .5) * s * .4, y = s / 2 + (r() - .5) * s * .4, rad = s * (.12 + r() * .2);
      const gr = g.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, `rgba(255,255,255,${.2 + r() * .22})`); gr.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = gr; g.fillRect(0, 0, s, s);
    }
  }, false);
  const skinTex = canvasTex(512, (g, s) => {
    g.fillStyle = "#9da3ab"; g.fillRect(0, 0, s, s);
    const r = mulberry(11);
    for (let i = 0; i < 70; i++) { // camuflaje gris de dos tonos
      g.fillStyle = r() < .5 ? "rgba(120,126,136,.55)" : "rgba(176,182,190,.45)";
      g.beginPath(); const x = r() * s, y = r() * s; g.ellipse(x, y, 20 + r() * 70, 12 + r() * 40, r() * 3, 0, Math.PI * 2); g.fill();
    }
    for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(40,40,46,${r() * .08})`; g.fillRect(r() * s, r() * s, 2 + r() * 10, 1 + r() * 3); }
    g.strokeStyle = "rgba(48,52,60,.5)"; g.lineWidth = 1.2; // líneas de paneles
    for (let i = 0; i < 26; i++) {
      g.beginPath(); const x = r() * s, y = r() * s, w = 30 + r() * 120, h = 20 + r() * 80;
      g.rect(x, y, w, h); g.stroke();
      g.fillStyle = "rgba(40,40,46,.35)";
      for (let k = 0; k < w; k += 9) g.fillRect(x + k, y - 1, 1.4, 1.4);
    }
  });
  skinTex.wrapS = skinTex.wrapT = T.RepeatWrapping;
  skinTex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());

  // Sistemas de partículas
  const smoke = new Particles(2600, smokeTex, false);
  const fire = new Particles(1400, softTex, true);
  scene.add(smoke.points, fire.points);

  W3 = { renderer, scene, camera, sky, terrain, smoke, fire, softTex, smokeTex, skinTex, mats: {} };
  return W3;
}

// ---------------------------------------------------------------------
// Modelos: caza furtivo (separable en piezas) y misil
// ---------------------------------------------------------------------
const TEAM = [
  { hex: 0x3cb2ff, css: "#2fb4ff", hi: "#8fe0ff", glow: "rgba(47,180,255,.85)" },
  { hex: 0xff4a2a, css: "#ff4b2b", hi: "#ffa24a", glow: "rgba(255,75,43,.85)" }
];
function teamMats(p) {
  if (W3.mats[p]) return W3.mats[p];
  const add = (hex, op = 1) => new T.MeshBasicMaterial({ color: lin(hex), transparent: true, opacity: op, blending: T.AdditiveBlending, depthWrite: false, fog: false });
  const m = {
    skin: new T.MeshStandardMaterial({ color: lin(0xb8bec6), map: W3.skinTex, metalness: .45, roughness: .5, flatShading: true, envMapIntensity: 1.1 }),
    skin2: new T.MeshStandardMaterial({ color: lin(0x8c929c), map: W3.skinTex, metalness: .45, roughness: .55, flatShading: true }),
    dark: new T.MeshStandardMaterial({ color: lin(0x1c1f25), metalness: .6, roughness: .6 }),
    glass: new T.MeshStandardMaterial({ color: lin(0x6a5220), metalness: 1, roughness: .06, envMapIntensity: 1.6 }),
    team: new T.MeshStandardMaterial({ color: lin(TEAM[p].hex), emissive: lin(TEAM[p].hex), emissiveIntensity: .35, metalness: .3, roughness: .45 }),
    nav: new T.MeshBasicMaterial({ color: lin(TEAM[p].hex) }),
    burn: add(0xff8a3a, .8), core: add(0xfff1cc, .95), ember: add(0xffb060, 1)
  };
  return (W3.mats[p] = m);
}
const missileMats = () => W3.mats.missile || (W3.mats.missile = {
  white: new T.MeshStandardMaterial({ color: lin(0xeceef0), metalness: .25, roughness: .35 }),
  grey: new T.MeshStandardMaterial({ color: lin(0x6d737c), metalness: .5, roughness: .4 }),
  band: new T.MeshStandardMaterial({ color: lin(0xd4a017), metalness: .4, roughness: .4 })
});

function shape(pts) { const sh = new T.Shape(); sh.moveTo(pts[0][0], pts[0][1]); for (const [x, y] of pts.slice(1)) sh.lineTo(x, y); return sh; }
function plate(pts, depth, mat, bevel = .01) { return new T.Mesh(new T.ExtrudeGeometry(shape(pts), { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * .8, bevelSegments: 1 }), mat); }
const neg = pts => pts.map(([x, y]) => [x, -y]);

function buildJet(p) {
  const M = teamMats(p);
  const root = new T.Group();          // se orienta con lookAt (+Z = adelante)
  const body = new T.Group();          // modelo: nariz +X, arriba +Y, ala derecha +Z
  body.rotation.y = -Math.PI / 2; body.scale.setScalar(9); root.add(body);
  const parts = {};
  for (const n of ["front", "rear", "wingL", "wingR", "finL", "finR"]) { const g = new T.Group(); body.add(g); parts[n] = g; }

  const lathe = prof => {
    const g = new T.LatheGeometry(prof.map(([r, y]) => new T.Vector2(r, y)), 6); g.rotateY(Math.PI / 6);
    const m = new T.Mesh(g, M.skin); m.rotation.z = -Math.PI / 2; m.scale.set(.55, 1, 1.32); return m;
  };
  // fuselaje facetado, en dos mitades para poder partirlo
  parts.front.add(lathe([[0, 1.12], [.035, 1.03], [.085, .86], [.125, .62], [.15, .32], [.16, .02], [.16, -.03]]));
  parts.rear.add(lathe([[.16, .0], [.16, -.5], [.15, -.74], [.13, -.88], [.001, -.88]]));
  const spine = new T.Mesh(new T.BoxGeometry(.9, .06, .14), M.skin2); spine.position.set(-.2, .075, 0); parts.rear.add(spine);
  // cabina dorada
  const canopy = new T.Mesh(new T.SphereGeometry(1, 24, 12), M.glass); canopy.scale.set(.31, .085, .085); canopy.position.set(.56, .085, 0); parts.front.add(canopy);
  const frame = new T.Mesh(new T.BoxGeometry(.012, .07, .16), M.skin2); frame.position.set(.47, .1, 0); parts.front.add(frame);
  // tomas de aire
  for (const z of [-.19, .19]) {
    const intake = plate([[.32, 0], [.32, .11], [-.25, .1], [-.25, 0]], .07, M.skin2, .006);
    intake.position.set(0, -.065, z - .035); parts.front.add(intake);
    const mouth = new T.Mesh(new T.BoxGeometry(.015, .09, .06), M.dark); mouth.position.set(.325, -.015, z); parts.front.add(mouth);
  }
  // alas en diamante + marca de escuadrón
  const wingPts = [[.34, .14], [-.36, .86], [-.5, .86], [-.54, .46], [-.63, .14]];
  for (const [side, pts, grp] of [[1, wingPts, parts.wingR], [-1, neg(wingPts), parts.wingL]]) {
    const w = plate(pts, .022, M.skin); w.rotation.x = Math.PI / 2; w.position.y = .01; grp.add(w);
    const mark = plate(side > 0 ? [[-.3, .66], [-.4, .8], [-.46, .8], [-.37, .66]] : neg([[-.3, .66], [-.4, .8], [-.46, .8], [-.37, .66]]), .004, M.team, .002);
    mark.rotation.x = Math.PI / 2; mark.position.y = .016; grp.add(mark);
    const nav = new T.Mesh(new T.SphereGeometry(.024, 8, 6), M.nav); nav.position.set(-.44, .012, .86 * side); grp.add(nav);
  }
  // estabilizadores horizontales
  const stabPts = [[-.64, .12], [-.9, .5], [-1.03, .5], [-.99, .12]];
  for (const pts of [stabPts, neg(stabPts)]) { const s = plate(pts, .02, M.skin); s.rotation.x = Math.PI / 2; s.position.y = -.005; parts.rear.add(s); }
  // derivas gemelas inclinadas, con franja del equipo
  for (const [z, grp] of [[-.15, parts.finL], [.15, parts.finR]]) {
    const fin = plate([[-.44, 0], [-.78, .46], [-.93, .46], [-.9, 0]], .02, M.skin2);
    fin.position.set(0, .07, z - .01); fin.rotation.x = z > 0 ? .47 : -.47; grp.add(fin);
    const band = plate([[-.765, .4], [-.79, .46], [-.93, .46], [-.925, .4]], .024, M.team, .004);
    band.position.copy(fin.position); band.rotation.copy(fin.rotation); band.position.z -= .002; grp.add(band);
  }
  // toberas y postcombustión
  const flames = [];
  for (const z of [-.075, .075]) {
    const noz = new T.Mesh(new T.BoxGeometry(.16, .085, .11), M.dark); noz.position.set(-.95, 0, z); parts.rear.add(noz);
    const disc = new T.Mesh(new T.CircleGeometry(.04, 12), M.ember); disc.rotation.y = -Math.PI / 2; disc.position.set(-1.032, 0, z); parts.rear.add(disc);
    const burn = new T.Mesh(new T.ConeGeometry(.05, .6, 10, 1, true), M.burn); burn.rotation.z = Math.PI / 2; burn.position.set(-1.33, 0, z);
    const core = new T.Mesh(new T.ConeGeometry(.028, .3, 8, 1, true), M.core); core.rotation.z = Math.PI / 2; core.position.set(-1.18, 0, z);
    parts.rear.add(burn, core); flames.push(burn, core);
  }
  // bodega de armas
  const door = new T.Mesh(new T.BoxGeometry(.4, .012, .1), M.skin2); door.position.set(.02, -.085, .05); parts.front.add(door);
  return { p, root, body, parts, flames, door, roll: 0 };
}

function buildMissile() {
  const M = missileMats(), mats = teamMats(0);
  const root = new T.Group(), body = new T.Group();
  body.rotation.y = -Math.PI / 2; body.scale.setScalar(3.8); root.add(body);
  const spin = new T.Group(); body.add(spin);
  const tube = new T.Mesh(new T.CylinderGeometry(.055, .055, .85, 14), M.white); tube.rotation.z = Math.PI / 2; spin.add(tube);
  const nose = new T.Mesh(new T.ConeGeometry(.055, .2, 14), M.grey); nose.rotation.z = -Math.PI / 2; nose.position.x = .52; spin.add(nose);
  const band = new T.Mesh(new T.CylinderGeometry(.057, .057, .05, 14), M.band); band.rotation.z = Math.PI / 2; band.position.x = .3; spin.add(band);
  for (let i = 0; i < 4; i++) {
    const fin = new T.Mesh(new T.BoxGeometry(.14, .13, .01), M.grey); fin.position.set(-.36, .08, 0);
    const piv = new T.Group(); piv.rotation.x = i * Math.PI / 2; piv.add(fin); spin.add(piv);
    const cfin = new T.Mesh(new T.BoxGeometry(.08, .07, .008), M.grey); cfin.position.set(.18, .07, 0);
    const piv2 = new T.Group(); piv2.rotation.x = i * Math.PI / 2 + Math.PI / 4; piv2.add(cfin); spin.add(piv2);
  }
  const burn = new T.Mesh(new T.ConeGeometry(.06, .7, 10, 1, true), mats.burn); burn.rotation.z = Math.PI / 2; burn.position.x = -.78;
  const core = new T.Mesh(new T.ConeGeometry(.035, .3, 8, 1, true), mats.core); core.rotation.z = Math.PI / 2; core.position.x = -.58;
  body.add(burn, core);
  const glow = new T.Sprite(new T.SpriteMaterial({ map: W3.softTex, color: lin(0xffc070), blending: T.AdditiveBlending, transparent: true, depthWrite: false, fog: false }));
  glow.position.x = -.5; glow.scale.setScalar(.7); body.add(glow);
  return { root, spin, burn, core, glow, lit: false };
}

function disposeTree(obj) {
  obj.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.isSprite && o.material && !o.userData.keep) o.material.dispose(); });
}

// ---------------------------------------------------------------------
// Guion: trayectorias (en segundos de tiempo cinematográfico)
// ---------------------------------------------------------------------
const SPD = 230, ALT = 1260, SEP = 420;
const T_DROP = .7, T_IGN = .95, T_IMP = 3.35, T_FLARE = 2.15, END = 7.0;
const SHOTS = [1.7, 3.05, 3.95]; // cortes: A→B→C→D

function victimPath(t, o) {
  const ev = smooth(1.7, 2.6, t), te = t - 1.7;
  return o.set(SPD * t, ALT + 10 * Math.sin(t * 1.1) + ev * 16 * Math.sin(te * 2.4), 24 * Math.sin(t * .7) + ev * 42 * Math.sin(te * 1.7));
}
function attackerPath(t, o) {
  o.set(SPD * t - SEP, ALT + 24 + 6 * Math.sin(t * .9 + 1), -32 + 10 * Math.sin(t * .6));
  const k = Math.max(0, t - T_IMP);
  o.y += 26 * k * k; o.z += 34 * k * k; o.x -= 9 * k * k;
  return o;
}
const _a = new T.Vector3(), _b = new T.Vector3(), _c = new T.Vector3(), _f = new T.Vector3(), _r = new T.Vector3(), _u = new T.Vector3(0, 1, 0), _acc = new T.Vector3();
function velOf(fn, t, out, h = .02) { fn(t + h, _a); fn(t - h, _b); return out.subVectors(_a, _b).divideScalar(2 * h); }
// Orienta un objeto según su trayectoria, con alabeo natural en los giros
function poseOnPath(obj, fn, t, extraRoll = 0, h = .03) {
  fn(t, _c); fn(t + h, _a); fn(t - h, _b);
  _f.subVectors(_a, _b).normalize();
  _acc.copy(_a).add(_b).addScaledVector(_c, -2).divideScalar(h * h);
  _r.crossVectors(_f, _u).normalize();
  const bank = clamp(Math.atan2(_acc.dot(_r), 9.8 + _acc.y), -1.35, 1.35);
  obj.position.copy(_c);
  _a.copy(_c).add(_f); obj.lookAt(_a);
  obj.rotateZ(bank + extraRoll);
  return obj;
}
// Misil: cae de la bodega, enciende y vuela en curva hasta el blanco
const Q0 = new T.Vector3(), Q1 = new T.Vector3(), Q2 = new T.Vector3(), Q3 = new T.Vector3();
function prepMissile() {
  attackerPath(T_IGN, Q0); Q0.y -= 4.2;
  velOf(attackerPath, T_IGN, _f).normalize();
  Q1.copy(Q0).addScaledVector(_f, 210); Q1.y += 22;
}
function missilePath(t, o) {
  if (t <= T_IGN) {
    attackerPath(t, o); const k = Math.max(0, t - T_DROP);
    o.y -= 2.2 + 32 * k * k; return o;
  }
  const u = clamp((t - T_IGN) / (T_IMP - T_IGN), 0, 1), w = 1 - u;
  victimPath(t, Q3); Q2.copy(Q3); Q2.x -= 300; Q2.y -= 24; Q2.z += 30;
  return o.set(0, 0, 0).addScaledVector(Q0, w * w * w).addScaledVector(Q1, 3 * w * w * u).addScaledVector(Q2, 3 * w * u * u).addScaledVector(Q3, u * u * u);
}
// cámara lenta alrededor del impacto
function timeScale(ct) {
  if (ct < T_IMP - .25 || ct > T_IMP + .6) return 1;
  if (ct < T_IMP - .08) return lerp(1, .2, smooth(T_IMP - .25, T_IMP - .08, ct));
  if (ct < T_IMP + .15) return .2;
  return lerp(.2, 1, smooth(T_IMP + .15, T_IMP + .6, ct));
}

// ---------------------------------------------------------------------
// Reproducción
// ---------------------------------------------------------------------
let run = null;
const V = () => new T.Vector3();

function layout() {
  const d = dom, w = innerWidth, h = innerHeight;
  const asp = clamp(w / h, .66, 2.35);
  let vw = w, vh = w / asp; if (vh > h) { vh = h; vw = h * asp; }
  vw = Math.round(vw); vh = Math.round(vh);
  d.view.style.width = vw + "px"; d.view.style.height = vh + "px";
  W3.renderer.setSize(vw, vh, false);
  const dpr = Math.min(2, devicePixelRatio || 1);
  d.hud.width = vw * dpr; d.hud.height = vh * dpr; d.hctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  W3.camera.aspect = vw / vh;
  if (run) { run.vw = vw; run.vh = vh; }
}
// FOV horizontal fijo para que el encuadre funcione en vertical y apaisado
function setHFov(cam, hfovDeg) {
  const v = 2 * Math.atan(Math.tan(hfovDeg * Math.PI / 360) / cam.aspect) * 180 / Math.PI;
  cam.fov = Math.min(80, v); cam.updateProjectionMatrix();
}

function play(opts = {}) {
  if (!api.supported || !api.enabled || reduced || run) return Promise.resolve(false);
  try { buildWorld(); } catch (e) { console.warn("Cinemática no disponible:", e); api.supported = false; return Promise.resolve(false); }
  const d = dom, w = W3;
  const sp = opts.shooter ? 1 : 0, vp = 1 - sp;
  w.smoke.clear(); w.fire.clear();

  const att = buildJet(sp), vic = buildJet(vp), mis = buildMissile();
  w.scene.add(att.root, vic.root, mis.root);
  mis.root.visible = false;
  const boomLight = new T.PointLight(lin(0xff9a4a), 0, 900, 1.6); w.scene.add(boomLight);
  prepMissile();

  // Textos
  const team = TEAM[sp];
  d.root.style.setProperty("--glow", team.glow); d.root.style.setProperty("--hi", team.hi);
  d.title.textContent = opts.final ? "¡Escuadrón eliminado!" : "¡Derribado!";
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  d.sub.innerHTML = `<b>${esc(opts.shooterShip || "Caza")}</b> derribó a ${esc(opts.victimShip || "rival")}` + (opts.shooterName ? `<br>Piloto: ${esc(opts.shooterName)}` : "");
  d.title.classList.remove("on"); d.sub.classList.remove("on"); d.tag.classList.remove("on");
  d.flash.style.opacity = 0;

  const r = run = {
    ct: 0, last: 0, vw: 1, vh: 1, opts, att, vic, mis, boomLight, done: false, ending: false,
    wreck: [], chunks: [], flares: [], fx: [], shake: 0, missPrev: V(), events: new Set(), shot: -1,
    camPos: V(), camLook: V(), focus: V(), tmp: V(), tmp2: V(), vicVel: V()
  };
  api.playing = true;
  d.root.hidden = false; layout();
  requestAnimationFrame(() => d.root.classList.add("on"));

  return new Promise(resolve => {
    r.resolve = resolve;
    const skip = e => { if (e && e.type === "keydown" && !["Escape", "Enter", " "].includes(e.key)) return; if (e) e.preventDefault(); finish(); };
    r.skip = skip;
    d.root.addEventListener("pointerdown", skip);
    addEventListener("keydown", skip, true);
    addEventListener("resize", layout);
    r.safety = setTimeout(finish, opts.maxMs || 25000);
    r.raf = requestAnimationFrame(now => { r.last = now; r.raf = requestAnimationFrame(loop); });
  });
}

function finish() {
  const r = run; if (!r || r.ending) return;
  r.ending = true;
  dom.root.classList.remove("on");
  setTimeout(() => {
    cancelAnimationFrame(r.raf); clearTimeout(r.safety);
    dom.root.removeEventListener("pointerdown", r.skip);
    removeEventListener("keydown", r.skip, true); removeEventListener("resize", layout);
    dom.root.hidden = true;
    const s = W3.scene;
    for (const o of [r.att.root, r.vic.root, r.mis.root, r.boomLight, ...r.wreck.map(x => x.obj), ...r.chunks.map(x => x.obj), ...r.fx.map(x => x.obj)]) { s.remove(o); disposeTree(o); }
    W3.smoke.clear(); W3.fire.clear();
    run = null; api.playing = false;
    r.resolve(true);
  }, 320);
}

function once(r, key, ct, at, fn) { if (ct >= at && !r.events.has(key)) { r.events.add(key); fn(); } }

function loop(now) {
  const r = run; if (!r || r.ending) return;
  r.raf = requestAnimationFrame(loop);
  const dtReal = Math.min(.05, Math.max(0, (now - r.last) / 1000)); r.last = now;
  const dt = dtReal * timeScale(r.ct);
  r.ct += dt;
  step(r, r.ct, dt);
  render(r, r.ct, dtReal);
  if (r.ct >= END) finish();
}

// ---------------------------------------------------------------------
// Simulación por cuadro
// ---------------------------------------------------------------------
const C = {
  smoke: lin(0xe6dcd2), smokeEnd: lin(0xa89c94), dark: lin(0x2a2420), darkEnd: lin(0x5e5650),
  fire: lin(0xffa040), fireHot: lin(0xfff0c8), red: lin(0xff5a1a), spark: lin(0xffd08a), flare: lin(0xfff6e0)
};
function step(r, ct, dt) {
  const w = W3, { att, vic, mis } = r;
  // Atacante
  poseOnPath(att.root, attackerPath, ct, -.08);
  flicker(att, 1.1);
  // bodega: se abre antes de soltar el misil
  const bay = smooth(T_DROP - .35, T_DROP - .1, ct) * (1 - smooth(T_DROP + .5, T_DROP + .9, ct));
  att.door.rotation.x = bay * 1.3; att.door.position.y = -.085 - bay * .03;

  // Víctima (antes del impacto)
  if (ct < T_IMP) {
    poseOnPath(vic.root, victimPath, ct, .12 * Math.sin(ct * 1.7));
    flicker(vic, 1 + smooth(1.7, 2.2, ct) * .5);
    // estelas de vapor en las puntas de ala durante la maniobra evasiva
    if (ct > 1.8) for (const s of [-1, 1]) {
      vic.body.localToWorld(r.tmp.set(-.46, .01, .86 * s));
      w.smoke.spawn({ x: r.tmp.x, y: r.tmp.y, z: r.tmp.z, life: .5, s0: .5, s1: 2.2, c0: C.smoke, a: .22 });
    }
  }
  once(r, "flare", ct, T_FLARE, () => launchFlares(r));
  updateFlares(r, dt);

  // Misil
  once(r, "drop", ct, T_DROP, () => { r.mis.root.visible = true; missilePath(ct, r.missPrev); });
  once(r, "ign", ct, T_IGN, () => { mis.lit = true; r.opts.onLaunch && r.opts.onLaunch(); launchPuff(r); });
  if (mis.root.visible && ct < T_IMP) {
    const p = missilePath(ct, r.tmp);
    missilePath(ct + .01, r.tmp2);
    mis.root.position.copy(p); mis.root.lookAt(r.tmp2);
    mis.spin.rotation.x = ct * 9;
    const k = mis.lit ? .85 + Math.random() * .35 : 0;
    mis.burn.visible = mis.core.visible = mis.glow.visible = mis.lit;
    mis.burn.scale.y = k; mis.core.scale.y = k; mis.glow.scale.setScalar(.55 + Math.random() * .3);
    if (mis.lit) {
      // estela de humo continua: una bocanada cada ~2 m
      const dist = r.missPrev.distanceTo(p), n = Math.min(60, Math.ceil(dist / 2));
      for (let i = 0; i < n; i++) {
        const t = (i + Math.random()) / n;
        r.tmp2.lerpVectors(r.missPrev, p, t);
        w.smoke.spawn({ x: r.tmp2.x + rand(-.3, .3), y: r.tmp2.y + rand(-.3, .3), z: r.tmp2.z + rand(-.3, .3), vx: rand(-1.5, 1.5), vy: rand(-.5, 2), vz: rand(-1.5, 1.5), life: rand(2.6, 3.6), s0: 1.3, s1: rand(8, 12), c0: C.smoke, c1: C.smokeEnd, a: .55, drag: .4, fadeIn: .02 });
      }
      w.fire.spawn({ x: p.x, y: p.y, z: p.z, life: .06, s0: 1.4, s1: .6, c0: C.fireHot, k0: 1.2, c1: C.fire, a: .7 });
    }
    r.missPrev.copy(p);
  }

  // Impacto
  once(r, "impact", ct, T_IMP, () => explode(r));
  if (ct >= T_IMP) { mis.root.visible = false; updateWreck(r, dt); }
  updateFx(r, dt);
  r.shake *= Math.exp(-dt * 5);

  w.smoke.update(dt); w.fire.update(dt);
}

function flicker(j, boost) {
  j.flames.forEach((f, i) => {
    const k = (.8 + Math.random() * .35) * boost;
    f.scale.y = k; f.position.x = (i % 2 ? -1.18 : -1.33) - (k - 1) * (i % 2 ? .14 : .3);
  });
}

function launchPuff(r) {
  const p = r.mis.root.position;
  for (let i = 0; i < 26; i++) W3.smoke.spawn({ x: p.x, y: p.y, z: p.z, vx: rand(-14, 6), vy: rand(-6, 6), vz: rand(-8, 8), life: rand(1.5, 2.6), s0: 2, s1: rand(9, 14), c0: C.smoke, c1: C.smokeEnd, a: .5, drag: 1.4 });
  W3.fire.spawn({ x: p.x, y: p.y, z: p.z, life: .18, s0: 6, s1: 3, c0: C.fireHot, k0: 1.4, c1: C.fire, a: .9 });
}

// Bengalas señuelo que suelta la víctima (y no sirven de nada)
function launchFlares(r) {
  const vel = velOf(victimPath, T_FLARE, V());
  for (let i = 0; i < 8; i++) {
    const side = i % 2 ? 1 : -1, delay = Math.floor(i / 2) * .12;
    r.flares.push({ born: T_FLARE + delay, started: false, pos: V(), vel: V(), side, life: 2.4 });
  }
  r.flareVel = vel;
}
function updateFlares(r, dt) {
  for (const f of r.flares) {
    if (!f.started) {
      if (r.ct < f.born) continue;
      f.started = true;
      victimPath(r.ct, f.pos); f.pos.y -= 2;
      velOf(victimPath, r.ct, f.vel).multiplyScalar(.55);
      f.vel.z += f.side * rand(28, 42); f.vel.y += rand(-12, 4);
    }
    if (f.life <= 0) continue;
    f.life -= dt; f.vel.y -= 14 * dt; f.vel.multiplyScalar(1 - .5 * dt); f.pos.addScaledVector(f.vel, dt);
    W3.fire.spawn({ x: f.pos.x, y: f.pos.y, z: f.pos.z, life: .08, s0: 3.2, s1: 1.5, c0: C.flare, k0: 1.8, c1: C.fire, a: .95 });
    W3.smoke.spawn({ x: f.pos.x, y: f.pos.y, z: f.pos.z, vy: rand(0, 2), life: rand(1.6, 2.4), s0: 1.2, s1: 7, c0: C.smoke, c1: C.smokeEnd, a: .45, drag: .6 });
  }
}

function explode(r) {
  const w = W3, vic = r.vic, s = w.scene;
  victimPath(T_IMP, r.focus);
  velOf(victimPath, T_IMP, r.vicVel);
  const c = r.focus;
  r.opts.onImpact && r.opts.onImpact();
  r.shake = 2.4;
  dom.flash.animate([{ opacity: .55 }, { opacity: 0 }], { duration: 420, easing: "ease-out" });
  r.boomLight.position.copy(c); r.boomLight.intensity = 14;

  // Separar el avión en piezas que caen girando
  vic.root.updateMatrixWorld(true);
  for (const [name, g] of Object.entries(vic.parts)) {
    s.attach(g);
    const out = r.tmp.subVectors(g.getWorldPosition(r.tmp2), c);
    const spread = name === "front" || name === "rear" ? 14 : 34;
    const vel = r.vicVel.clone().multiplyScalar(name === "rear" ? .86 : .78)
      .add(V().set(rand(-1, 1), rand(-.2, 1), rand(-1, 1)).normalize().multiplyScalar(rand(.5, 1) * spread)).addScaledVector(out, 1.2);
    r.wreck.push({ obj: g, name, vel, axis: V().set(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize(), spin: rand(1.5, name.startsWith("wing") || name.startsWith("fin") ? 7 : 3.5), heavy: name === "rear" || name === "front" });
  }
  vic.flames.forEach(f => f.visible = false);
  // esquirlas pequeñas
  const chunkMat = new T.MeshStandardMaterial({ color: lin(0x2e3036), metalness: .6, roughness: .6 });
  for (let i = 0; i < 14; i++) {
    const m = new T.Mesh(new T.BoxGeometry(rand(.3, 1.2), rand(.08, .3), rand(.3, 1)), chunkMat);
    m.position.copy(c); s.add(m);
    r.chunks.push({ obj: m, vel: r.vicVel.clone().multiplyScalar(.7).add(V().set(rand(-1, 1), rand(-.6, 1), rand(-1, 1)).normalize().multiplyScalar(rand(40, 110))), axis: V().set(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize(), spin: rand(5, 14), life: rand(1.5, 3) });
  }
  // bola de fuego: sprites grandes aditivos
  for (let i = 0; i < 12; i++) {
    const mat = new T.SpriteMaterial({ map: w.smokeTex, color: C.fireHot.clone(), blending: T.AdditiveBlending, transparent: true, depthWrite: false });
    const sp = new T.Sprite(mat); sp.position.copy(c).add(V().set(rand(-4, 4), rand(-3, 4), rand(-4, 4)));
    sp.scale.setScalar(3); s.add(sp);
    r.fx.push({ kind: "ball", obj: sp, t: 0, life: rand(.7, 1.5), size: rand(16, 32), vel: V().set(rand(-1, 1), rand(-.5, 1), rand(-1, 1)).normalize().multiplyScalar(rand(6, 18)).addScaledVector(r.vicVel, .55), delay: i < 5 ? 0 : rand(0, .12) });
  }
  // destello y onda expansiva
  const flash = new T.Sprite(new T.SpriteMaterial({ map: w.softTex, color: lin(0xfff6e6).multiplyScalar(3), blending: T.AdditiveBlending, transparent: true, depthWrite: false, fog: false }));
  flash.position.copy(c); flash.scale.setScalar(60); s.add(flash);
  r.fx.push({ kind: "flash", obj: flash, t: 0, life: .1 });
  const ring = new T.Mesh(new T.RingGeometry(.94, 1, 64), new T.MeshBasicMaterial({ color: lin(0xffe2b8), transparent: true, opacity: .22, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide }));
  ring.position.copy(c); s.add(ring);
  r.fx.push({ kind: "ring", obj: ring, t: 0, life: .7 });
  // chispas y humo negro
  for (let i = 0; i < 140; i++) {
    const dir = V().set(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize(), sp = rand(40, 170);
    w.fire.spawn({ x: c.x, y: c.y, z: c.z, vx: dir.x * sp + r.vicVel.x * .6, vy: dir.y * sp, vz: dir.z * sp, life: rand(.4, 1.1), s0: rand(.25, .6), s1: .1, c0: C.spark, k0: 2, c1: C.red, a: 1, drag: 1.6, grav: 25, fadeIn: .01 });
  }
  for (let i = 0; i < 70; i++) {
    const dir = V().set(rand(-1, 1), rand(-.6, 1), rand(-1, 1)).normalize(), sp = rand(3, 12);
    w.smoke.spawn({ x: c.x + dir.x * 4, y: c.y + dir.y * 4, z: c.z + dir.z * 4, vx: dir.x * sp + r.vicVel.x * .35, vy: dir.y * sp + 3, vz: dir.z * sp, life: rand(3, 5), s0: rand(4, 7), s1: rand(18, 30), c0: C.dark, c1: C.darkEnd, a: .8, drag: .7, fadeIn: .15 });
  }
  setTimeout(() => dom.title.classList.add("on"), 120);
}

const _q = new T.Quaternion(), _v2 = new T.Vector2();
function updateWreck(r, dt) {
  const w = W3;
  for (const p of r.wreck) {
    p.vel.y -= 22 * dt; p.vel.multiplyScalar(1 - .22 * dt);
    p.obj.position.addScaledVector(p.vel, dt);
    _q.setFromAxisAngle(p.axis, p.spin * dt); p.obj.quaternion.premultiply(_q);
    const o = p.obj.getWorldPosition(r.tmp);
    if (!p.prev) p.prev = o.clone();
    // humo continuo: se reparte a lo largo del tramo recorrido en este cuadro
    const dist = p.prev.distanceTo(o), gap = p.heavy ? 1.6 : 1.4, n = Math.min(40, Math.ceil(dist / gap));
    for (let i = 0; i < n; i++) {
      r.tmp2.lerpVectors(p.prev, o, (i + Math.random()) / n);
      if (p.heavy) w.smoke.spawn({ x: r.tmp2.x, y: r.tmp2.y, z: r.tmp2.z, vx: rand(-2, 2), vy: rand(1, 4), vz: rand(-2, 2), life: rand(3, 4.5), s0: rand(5, 7), s1: rand(18, 28), c0: C.dark, c1: C.darkEnd, a: .6, drag: .3, fadeIn: .04 });
      else w.smoke.spawn({ x: r.tmp2.x, y: r.tmp2.y, z: r.tmp2.z, life: rand(1.6, 2.4), s0: 3, s1: rand(8, 12), c0: C.dark, c1: C.darkEnd, a: .3, drag: .3, fadeIn: .04 });
    }
    if (p.heavy) for (let i = 0, nf = Math.max(2, Math.ceil(dist / 2.5)); i < nf; i++) r.tmp2.lerpVectors(p.prev, o, Math.random()), w.fire.spawn({ x: r.tmp2.x + rand(-1, 1), y: r.tmp2.y + rand(-1, 1), z: r.tmp2.z + rand(-1, 1), vx: p.vel.x * .3, vy: p.vel.y * .3 + 2, vz: p.vel.z * .3, life: rand(.25, .5), s0: rand(3.5, 6), s1: 1.5, c0: C.fireHot, k0: 1.4, c1: C.red, a: .9 });
    p.prev.copy(o);
  }
  for (const ch of r.chunks) {
    if (ch.life <= 0) { ch.obj.visible = false; continue; }
    ch.life -= dt; ch.vel.y -= 30 * dt; ch.vel.multiplyScalar(1 - 1.1 * dt);
    ch.obj.position.addScaledVector(ch.vel, dt);
    _q.setFromAxisAngle(ch.axis, ch.spin * dt); ch.obj.quaternion.premultiply(_q);
  }
}

function updateFx(r, dt) {
  const cam = W3.camera;
  r.boomLight.intensity *= Math.exp(-dt * 4);
  for (const f of r.fx) {
    if (f.dead) continue;
    if (f.delay > 0) { f.delay -= dt; f.obj.visible = false; continue; }
    f.obj.visible = true; f.t += dt;
    const k = f.t / f.life;
    if (k >= 1) { f.dead = true; f.obj.visible = false; continue; }
    if (f.kind === "ball") {
      f.obj.position.addScaledVector(f.vel, dt); f.vel.multiplyScalar(1 - 1.5 * dt);
      f.obj.scale.setScalar(lerp(3, f.size, 1 - Math.pow(1 - k, 3)));
      const col = f.obj.material.color;
      if (k < .2) col.copy(C.fireHot).lerp(C.fire, k / .2).multiplyScalar(1.5 - k);
      else col.copy(C.fire).lerp(C.red, (k - .2) / .8).multiplyScalar(1.3 * Math.pow(1 - k, 1.6));
    } else if (f.kind === "flash") {
      f.obj.material.opacity = (1 - k) * .8; f.obj.scale.setScalar(60 + 50 * k);
    } else if (f.kind === "ring") {
      f.obj.lookAt(cam.position); f.obj.scale.setScalar(4 + 110 * (1 - Math.pow(1 - k, 2))); f.obj.material.opacity = .22 * (1 - k);
    }
  }
}

// ---------------------------------------------------------------------
// Cámara: 4 planos con cortes secos
//   A) sobre el hombro del atacante, fijando blanco
//   B) cámara pegada al misil
//   C) primer plano del impacto en cámara lenta
//   D) plano abierto: restos en llamas y el atacante que se escapa
// ---------------------------------------------------------------------
function wreckCenter(r, out) {
  const p = r.wreck.find(x => x.name === "rear") || r.wreck[0];
  return p ? p.obj.getWorldPosition(out) : victimPath(r.ct, out);
}
function render(r, ct, dtReal) {
  const w = W3, cam = w.camera, d = dom;
  const shot = ct < SHOTS[0] ? 0 : ct < SHOTS[1] ? 1 : ct < SHOTS[2] ? 2 : 3;
  let hfov = 60, roll = 0;
  const P = r.camPos, L = r.camLook;

  if (shot === 0) {
    const a = attackerPath(ct, r.tmp);
    P.copy(a).add(r.tmp2.set(-46, 5, 16));
    victimPath(ct, L); L.lerp(a, .16);
    hfov = 62; roll = -.06;
  } else if (shot === 1) {
    const m = missilePath(ct, r.tmp); missilePath(ct + .02, r.tmp2);
    const fwd = r.tmp2.sub(m).normalize(), side = V().crossVectors(fwd, _u).normalize();
    P.copy(m).addScaledVector(fwd, -15).addScaledVector(side, 4.5).add(V().set(0, 2.4, 0));
    L.copy(m).addScaledVector(fwd, 70);
    hfov = 56; roll = .05 * Math.sin(ct * 3);
    r.shake = Math.max(r.shake, .25);
  } else if (shot === 2) {
    const f = ct < T_IMP ? victimPath(ct, r.focus) : r.focus.lerp(wreckCenter(r, r.tmp), 1 - Math.exp(-dtReal * 3));
    const th = lerp(-.35, .3, (ct - SHOTS[1]) / (SHOTS[2] - SHOTS[1]));
    P.set(-6 * Math.cos(th) + 46 * Math.sin(th), 7, 46 * Math.cos(th) + 6 * Math.sin(th)).add(f);
    L.copy(f); L.x -= 3;
    hfov = 58; roll = .04;
  } else {
    const k = ct - SHOTS[2], wc = wreckCenter(r, r.tmp);
    P.copy(wc).add(r.tmp2.set(-34 + 14 * k, 14 - 3 * k, 92 + 10 * k));
    const ap = attackerPath(ct, V());
    L.copy(wc).lerp(ap, .06); L.y += 4;
    hfov = 60;
  }
  if (shot !== r.shot) {
    r.shot = shot;
    const tags = [`${r.opts.shooterShip || "Caza"} · Fijando blanco`, "Misil en vuelo", "Impacto", "Cámara de combate"];
    d.tag.innerHTML = `<i></i>${tags[shot]}`; d.tag.classList.toggle("on", shot !== 2);
    if (shot === 3) setTimeout(() => d.sub.classList.add("on"), 250);
  }
  // temblor de cámara
  if (r.shake > .01) P.add(V().set(rand(-1, 1), rand(-1, 1), rand(-1, 1)).multiplyScalar(r.shake));

  cam.position.copy(P);
  cam.up.set(Math.sin(roll), Math.cos(roll), 0);
  cam.lookAt(L);
  setHFov(cam, hfov);
  w.sky.position.copy(P);

  const bufH = w.renderer.getDrawingBufferSize(_v2).y;
  const sc = bufH / (2 * Math.tan(cam.fov * Math.PI / 360));
  for (const ps of [w.smoke, w.fire]) {
    ps.mat.uniforms.scale.value = sc;
    ps.mat.uniforms.fogColor.value.copy(w.scene.fog.color);
    ps.mat.uniforms.fogDensity.value = w.scene.fog.density;
  }
  w.renderer.render(w.scene, cam);
  drawHud(r, shot, ct);
}

// HUD de fijación de blanco
function drawHud(r, shot, ct) {
  const g = dom.hctx, W = r.vw, H = r.vh;
  g.clearRect(0, 0, W, H);
  if (shot > 1 || ct > T_IMP) return;
  const v = victimPath(ct, r.tmp);
  const pr = r.tmp2.copy(v).project(W3.camera);
  if (pr.z > 1 || Math.abs(pr.x) > 1.2 || Math.abs(pr.y) > 1.2) return;
  const x = (pr.x * .5 + .5) * W, y = (-pr.y * .5 + .5) * H;
  const dist = (shot === 0 ? attackerPath(ct, V()) : missilePath(ct, V())).distanceTo(v);
  const locked = ct > .55;
  if (!locked && Math.floor(ct * 10) % 2) return;
  const col = locked ? "#ff3b30" : "#ffc23d";
  const s = clamp(2400 / dist, 16, 60) * (locked ? 1 : 1.6 - ct);
  g.strokeStyle = col; g.lineWidth = 2; g.shadowColor = col; g.shadowBlur = 8;
  g.beginPath();
  for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    g.moveTo(x + sx * s, y + sy * s * .55); g.lineTo(x + sx * s, y + sy * s); g.lineTo(x + sx * s * .55, y + sy * s);
  }
  g.stroke();
  if (locked) { g.beginPath(); g.moveTo(x, y - s * 1.3); g.lineTo(x + s * .25, y - s * 1.55); g.lineTo(x - s * .25, y - s * 1.55); g.closePath(); g.fillStyle = col; g.fill(); }
  g.shadowBlur = 0;
  g.font = `700 ${clamp(W * .03, 10, 14)}px Rajdhani, "Segoe UI", sans-serif`;
  g.fillStyle = col; g.textAlign = "left";
  g.fillText(locked ? "LOCK" : "BUSCANDO…", x + s + 6, y - s + 10);
  g.fillStyle = "rgba(234,241,255,.85)";
  g.fillText(`${Math.round(dist)} m`, x + s + 6, y - s + 26);
}

// ---------------------------------------------------------------------
// API pública
// ---------------------------------------------------------------------
api.supported = (() => { try { const c = document.createElement("canvas"); return !!(c.getContext("webgl") || c.getContext("experimental-webgl")); } catch { return false; } })();
api.preload = () => {
  if (!api.supported || reduced) return;
  try {
    buildWorld(); layout();
    // compila los shaders con un cuadro fuera de pantalla
    const a = buildJet(0), b = buildJet(1), m = buildMissile();
    W3.scene.add(a.root, b.root, m.root);
    W3.renderer.compile(W3.scene, W3.camera);
    for (const o of [a.root, b.root, m.root]) { W3.scene.remove(o); disposeTree(o); }
  } catch (e) { console.warn("Cinemática: preload falló", e); }
};
api.play = play;
Object.defineProperty(api, "time", { get: () => run ? run.ct : -1 }); // tiempo de la cinemática en curso (útil para pruebas)
})();
