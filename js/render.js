// 3 boyutlu görünüm: kasaba, karakterler, hazineler ve efektler.
// Modeller, zemin dokuları ve simgeler Blender'da hazırlanır (tools/blender); burada yerlerine dizilir ve oynatılır.
import * as THREE from '../vendor/three.module.min.js?v=20270101204640';
import { MAP } from '../shared/map.js?v=20270101204640';
import { geo, img } from './varlik.js?v=20270101204640';
import { ikonCiz, ikonMu } from './ikon.js?v=20270101204640';

const lam = (color, extra) => new THREE.MeshLambertMaterial({ color, ...extra });
const M = (g, mat, x = 0, y = 0, z = 0) => {
  const m = new THREE.Mesh(g, mat);
  m.position.set(x, y, z);
  return m;
};
// Karakterler ve eşyalar küçük telefon ekranında seçilsin diye gerçek boyutundan iri çizilir.
// Çarpışma hesabı bundan etkilenmez.
const CHAR_SCALE = 1.6;
const HIDE_SCALE = 1.3;
const EMOJI_FONT = '"Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif';

function spriteFromCanvas(cv, w, h, depthTest = true) {
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest }));
  sp.scale.set(w, h, 1);
  return sp;
}

function emojiSprite(ch, size, depthTest = true) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  ikonCiz(cv.getContext('2d'), ch, 0, 0, 128);
  return spriteFromCanvas(cv, size, size, depthTest);
}

function bubbleSprite(text) {
  const cv = document.createElement('canvas');
  cv.width = 256;
  cv.height = 128;
  const c = cv.getContext('2d');
  c.fillStyle = '#ffffff';
  c.strokeStyle = '#2b2b3a';
  c.lineWidth = 6;
  c.beginPath();
  c.roundRect(8, 14, 240, 100, 40);
  c.fill();
  c.stroke();
  if (ikonMu(text)) {
    ikonCiz(c, text, 84, 20, 88);
  } else {
    c.fillStyle = '#2b2b3a';
    c.font = `900 54px "Trebuchet MS",${EMOJI_FONT}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(text, 128, 68);
  }
  const sp = spriteFromCanvas(cv, 3.2, 1.6, false);
  sp.renderOrder = 10;
  return sp;
}

// ---------- Yardımcılar ----------
// Renk ve dip gölgesi Blender'da köşelere işlenir: bütün modeller bu birkaç malzemeyle çizilir.
const PAINT = new THREE.MeshLambertMaterial({ vertexColors: true });
const SOFT = new THREE.MeshPhongMaterial({ vertexColors: true, specular: 0x2a2a2a, shininess: 28 }); // karakterler: hafif parlak
const GLOW = new THREE.MeshPhongMaterial({ vertexColors: true, emissive: 0x4a3100, specular: 0x555555, shininess: 40 }); // yıldız

// Blender modelinden ağ kurar.
function model(name, mat = PAINT, cast = true, receive = false) {
  const m = new THREE.Mesh(geo(name), mat);
  m.castShadow = cast;
  m.receiveShadow = receive;
  return m;
}

// Kıpırdamayan süsler (ağaç, çit, çiçek...) bölge bölge tek ağda birleştirilir:
// çizim çağrısı azalır, ekranda görünmeyen bölgeler hiç çizilmez.
const CELL = 19;
class Stamps {
  constructor() {
    this.cells = new Map();
  }

  add(name, x, y, z, rotY = 0, scale = 1, rotZ = 0) {
    const key = `${Math.round(x / CELL)},${Math.round(z / CELL)}`;
    if (!this.cells.has(key)) this.cells.set(key, []);
    const s = typeof scale === 'number' ? [scale, scale, scale] : scale;
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rotY, rotZ, 'YXZ')),
      new THREE.Vector3(...s),
    );
    this.cells.get(key).push({ g: geo(name), m });
    return this;
  }

  build(scene) {
    const v = new THREE.Vector3();
    const nm = new THREE.Matrix3();
    for (const parts of this.cells.values()) {
      let nv = 0;
      let ni = 0;
      for (const { g } of parts) {
        nv += g.attributes.position.count;
        ni += g.index.count;
      }
      const pos = new Float32Array(nv * 3);
      const nor = new Float32Array(nv * 3);
      const col = new Float32Array(nv * 3);
      const idx = new Uint32Array(ni);
      let o = 0;
      let k = 0;
      for (const { g, m } of parts) {
        const p = g.attributes.position;
        const n = g.attributes.normal;
        nm.getNormalMatrix(m);
        for (let i = 0; i < p.count; i++) {
          v.fromBufferAttribute(p, i).applyMatrix4(m).toArray(pos, (o + i) * 3);
          v.fromBufferAttribute(n, i).applyMatrix3(nm).normalize().toArray(nor, (o + i) * 3);
        }
        col.set(g.attributes.color.array, o * 3);
        const a = g.index.array;
        for (let i = 0; i < a.length; i++) idx[k++] = a[i] + o;
        o += p.count;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      g.setIndex(new THREE.BufferAttribute(idx, 1));
      const mesh = new THREE.Mesh(g, PAINT);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      scene.add(mesh);
    }
  }
}

// Her açılışta aynı sonucu veren rastgele sayı (süsler hep aynı yerde dursun).
const rng = (seed) => () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};

// Rengi koyulaştırır (k < 1) ya da açar (k > 1).
function tint(hex, k) {
  const r = Math.min(255, Math.round(((hex >> 16) & 255) * k));
  const g = Math.min(255, Math.round(((hex >> 8) & 255) * k));
  const b = Math.min(255, Math.round((hex & 255) * k));
  return (r << 16) | (g << 8) | b;
}

function canvasTex(w, h, draw, repeat = false) {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  draw(cv.getContext('2d'), w, h);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  if (repeat) tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

// Blender'da hazırlanan resimden doku.
function imgTex(name, repeat = false) {
  const tex = new THREE.Texture(img(name));
  tex.colorSpace = THREE.SRGBColorSpace;
  if (repeat) tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

// Yumuşak yuvarlak leke: gölge, toz bulutu ve ışık halesi için.
function softTex(rgb, alpha) {
  return canvasTex(64, 64, (c) => {
    const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, `rgba(${rgb},${alpha})`);
    g.addColorStop(0.55, `rgba(${rgb},${alpha * 0.6})`);
    g.addColorStop(1, `rgba(${rgb},0)`);
    c.fillStyle = g;
    c.fillRect(0, 0, 64, 64);
  });
}

// Kenarları yumuşak dikdörtgen leke: binaların dibindeki gölge.
function softRectTex() {
  return canvasTex(64, 64, (c) => {
    c.shadowColor = 'rgba(40,32,64,0.5)';
    c.shadowBlur = 9;
    c.shadowOffsetX = 200;
    c.fillRect(11 - 200, 11, 42, 42);
  });
}

// Hazinenin üstünde yükselen ışık sütunu.
function beamTex() {
  return canvasTex(8, 128, (c) => {
    const g = c.createLinearGradient(0, 128, 0, 0);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.45, 'rgba(255,255,255,0.7)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, 8, 128);
  });
}

// ---------- Karakterler (yüzleri +z yönüne bakar) ----------
let SHADOW_TEX = null;
function blobShadow(r) {
  if (!SHADOW_TEX) SHADOW_TEX = softTex('40,32,64', 0.55);
  const m = M(
    new THREE.PlaneGeometry(r * 2.6, r * 2.6),
    new THREE.MeshBasicMaterial({ map: SHADOW_TEX, transparent: true, depthWrite: false }),
    0, 0.04, 0,
  );
  m.rotation.x = -Math.PI / 2;
  return m;
}

// Karakterin parçaları ayrı ağlardır: yürürken, göz kırparken, kuyruk sallarken ayrı oynar.
// at: parçaların yerleri; acc: kostüm parçaları (yıldız biriktirince açılır, yalnız görünüş).
function makeChar(pre, at, acc) {
  const g = new THREE.Group();
  const part = (name, x, y, z) => {
    const p = new THREE.Group();
    p.position.set(x, y, z);
    p.add(model(`${pre}_${name}`, SOFT));
    return p;
  };
  const body = part('govde', 0, at.bodyY, 0);
  const head = part('bas', 0, at.headY, 0.03);
  const eyes = part('goz', 0, at.eyeY, 0);
  head.add(eyes);
  head.scale.setScalar(1.1);
  const tail = part('kuyruk', 0, at.tail[0], at.tail[1]);
  const feet = [-1, 1].map((s) => part('ayak', s * at.footX, 0.12, 0.05));
  const blob = blobShadow(at.blob);
  g.add(blob, body, head, tail, ...feet);
  const worn = {};
  for (const [id, name, onHead] of acc) {
    const a = model(`${pre}_${name}`, SOFT);
    a.visible = false;
    (onHead ? head : g).add(a);
    worn[id] = a;
  }
  g.userData = { body, head, tail, feet, eyes, blob, bodyY: at.bodyY, headY: at.headY, ph: 0, dustT: 0, blinkO: at.blinkO, acc: worn };
  return g;
}

const makeCat = () => makeChar('kedi', {
  bodyY: 0.55, headY: 1.2, eyeY: 0.05, tail: [0.45, -0.36], footX: 0.18, blob: 0.5, blinkO: 0.1,
}, [['scarf', 'fular', false], ['pirate', 'korsan', true]]);

const makeDog = () => makeChar('kopek', {
  bodyY: 0.57, headY: 1.23, eyeY: 0.08, tail: [0.6, -0.4], footX: 0.19, blob: 0.52, blinkO: 0.55,
}, [['glasses', 'gozluk', true], ['cape', 'pelerin', false], ['badge', 'rozet', false]]);

const TREASURE_MODEL = { cookie: 'kurabiye', bear: 'ayicik', star: 'yildiz' };

// ---------- Görünüm ----------
export class View {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.maxRatio = 2;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.maxRatio));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xcdeeff);
    this.scene.fog = new THREE.Fog(0xcdeeff, 85, 215);
    this.cam = new THREE.PerspectiveCamera(50, 1, 1, 280);
    this.focus = new THREE.Vector3(0, 0, 0);
    this.t = 0;
    this.fxList = [];
    // Canlı tepkiler: zıplama, uçan ağ, konfeti
    this.jump = { dog: 0, cat: 0 };
    this.wear = new Set(); // takılı kostüm parçaları (oyuncunun kendi karakterinde görünür)
    this.netFx = null;
    this.confetti = [];
    this.tmp = new THREE.Vector3();

    // Işık: serin gökyüzü ışığı + sıcak güneş. Güneş gerçek gölge düşürür.
    this.scene.add(new THREE.HemisphereLight(0xe6eeff, 0xb9acd8, 1.5));
    const sun = new THREE.DirectionalLight(0xffe9c4, 1.95);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.near = 8;
    sun.shadow.camera.far = 95;
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.04;
    this.sun = sun;
    this.sunOff = new THREE.Vector3(-15, 38, 18);
    const dir = this.sunOff.clone().normalize();
    this.sunR = new THREE.Vector3(0, 1, 0).cross(dir).normalize();
    this.sunU = dir.clone().cross(this.sunR).normalize();
    this.shS = 0;
    this.scene.add(sun, sun.target);
    // Görüntü kalitesi: 2 = gölgeli, 1 = gölgesiz, 0 = gölgesiz ve düşük çözünürlük.
    // Telefon zorlanırsa kendiliğinden düşer (bkz. watchSpeed).
    this.quality = 2;
    this.ft = { sum: 0, n: 0, bad: 0, last: 0, warm: false };

    this.world = new Stamps(); // kıpırdamayan bütün süsler tek ağda toplanır
    this.ao = []; // nesnelerin dibindeki yumuşak gölge lekeleri
    this.buildGround();
    this.buildings = MAP.buildings.map((b) => this.buildBuilding(b));
    this.buildNest();
    this.buildAlleys();
    this.buildFountain();
    MAP.trees.forEach((t, i) => this.addTree(t.x, t.z, 1, i % 3 === 2 ? 'pine' : 'round', i));
    this.buildOutside();
    this.buildMeadow();
    this.hides = MAP.hides.map((h) => this.buildHide(h));
    this.treasures = MAP.treasures.map((t) => this.buildTreasure(t));
    this.world.build(this.scene);
    this.world = null;
    this.buildAo();
    this.buildFootprints();
    this.buildDust();

    this.cat = makeCat();
    this.dog = makeDog();
    this.scene.add(this.cat, this.dog);
    this.setQuality(this.quality);
    // Ağ menzili halkası: kedi polisin ağ atabileceği kadar yakındayken kedinin ayağında parlar.
    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(0.95, 1.25, 28),
      new THREE.MeshBasicMaterial({ color: 0xffe14d, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }),
    );
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.visible = false;
    this.scene.add(this.ring);
    this.boostFx = 0;
    // Yorgun kedinin başındaki ter damlaları
    this.mouse = emojiSprite('🐭', 1.2, false); // koşan oyuncak fare
    this.mouse.visible = false;
    this.scene.add(this.mouse);
    this.tangle = emojiSprite('🧶', 1.7, false); // yumağa dolanan köpeğin üstünde döner
    this.tangle.visible = false;
    this.scene.add(this.tangle);
    this.sweat = emojiSprite('💦', 1.3, false);
    this.sweat.visible = false;
    this.scene.add(this.sweat);

    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.w = w;
    this.h = h;
    this.renderer.setSize(w, h, false);
    this.cam.aspect = w / h;
    this.cam.updateProjectionMatrix();
    // Gölge alanı ekranda görünen yeri kaplayacak kadar geniş tutulur.
    this.playS = Math.min(42, 13.8 * Math.max(this.cam.aspect, 1.75) + 3.5);
  }

  // ----- Işık ve kalite -----
  // Güneşi ve gölge alanını verilen noktanın üstüne taşır. Gölge kıpırdamasın diye
  // merkez, gölge dokusunun nokta aralığına yuvarlanır.
  placeSun(cx, cz, S) {
    const sh = this.sun.shadow;
    if (this.shS !== S) {
      const c = sh.camera;
      c.left = -S;
      c.right = S;
      c.top = S;
      c.bottom = -S;
      c.updateProjectionMatrix();
      this.shS = S;
    }
    const texel = (2 * S) / sh.mapSize.x;
    const r = this.sunR;
    const u = this.sunU;
    const px = cx * r.x + cz * r.z;
    const py = cx * u.x + cz * u.z;
    const dx = Math.round(px / texel) * texel - px;
    const dy = Math.round(py / texel) * texel - py;
    const x = cx + r.x * dx + u.x * dy;
    const y = r.y * dx + u.y * dy;
    const z = cz + r.z * dx + u.z * dy;
    this.sun.target.position.set(x, y, z);
    this.sun.position.set(x + this.sunOff.x, y + this.sunOff.y, z + this.sunOff.z);
    this.sun.target.updateMatrixWorld();
  }

  setQuality(q) {
    this.quality = q;
    const shadows = q >= 2;
    this.sun.castShadow = shadows;
    // Gerçek gölge yokken karakterlerin altında yumuşak leke görünür, dipteki lekeler koyulaşır.
    this.cat.userData.blob.visible = !shadows;
    this.dog.userData.blob.visible = !shadows;
    this.aoMats.forEach((m) => { m.opacity = shadows ? 0.55 : 1; });
    const ratio = q >= 1 ? this.maxRatio : 1.25;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, ratio));
    if (this.w) this.renderer.setSize(this.w, this.h, false);
  }

  // Kare hızını izler: saniyede 28 karenin altında kalırsa görüntü kalitesini bir basamak düşürür.
  watchSpeed() {
    const f = this.ft;
    const now = performance.now();
    const d = now - f.last;
    f.last = now;
    if (d <= 0 || d > 250 || document.hidden) return; // sekme arka plandaysa sayma
    f.sum += d;
    f.n++;
    if (f.n < 80) return;
    const avg = f.sum / f.n;
    f.sum = 0;
    f.n = 0;
    if (!f.warm) { f.warm = true; return; } // ilk saniyeler (yükleme) sayılmaz
    f.bad = avg > 36 ? f.bad + 1 : 0;
    if (f.bad >= 2 && this.quality > 0) {
      f.bad = 0;
      f.warm = false;
      this.setQuality(this.quality - 1);
    }
  }

  // ----- Dünya -----
  // Yere serilen düzlem. tile verilirse doku dünya ölçüsüne göre döşenir (üst üste gelen yollar aynı görünür).
  ground(w, d, mat, x, z, y, tile = 0) {
    const geo = new THREE.PlaneGeometry(w, d);
    geo.rotateX(-Math.PI / 2);
    geo.translate(x, y, z);
    if (tile) {
      const p = geo.attributes.position;
      const uv = geo.attributes.uv;
      for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / tile, p.getZ(i) / tile);
    }
    const m = new THREE.Mesh(geo, mat);
    m.receiveShadow = true;
    this.scene.add(m);
    return m;
  }

  buildGround() {
    const W = MAP.halfW * 2;
    const H = MAP.halfH * 2;
    const B = this.world;
    this.ground(560, 560, lam(0x93d46c), 0, 0, -0.06);
    this.ground(W, H, new THREE.MeshLambertMaterial({ map: imgTex('cim', true) }), 0, 0, 0, 4);
    // Yollar: altta koyu kenar, üstte taş döşeme
    const edge = lam(0xcdb27c);
    const stone = new THREE.MeshLambertMaterial({ map: imgTex('yol', true) });
    const road = (w, d, x, z) => {
      this.ground(w + 0.5, d + 0.5, edge, x, z, 0.012);
      this.ground(w, d, stone, x, z, 0.022, 4);
    };
    road(W - 3, 3.2, 0, -9);
    road(W - 3, 3.2, 0, 16.2);
    road(3.2, 28, 0, 3.6);
    for (const sx of [-1, 1]) road(2.6, 25.2, sx * 26.5, 3.6); // batı ve doğu yuvalarına inen yan yollar
    const plaza = M(new THREE.CircleGeometry(6.4, 40), new THREE.MeshLambertMaterial({ map: imgTex('meydan') }), MAP.fountain.x, 0.03, MAP.fountain.z);
    plaza.rotation.x = -Math.PI / 2;
    plaza.receiveShadow = true;
    this.scene.add(plaza);

    // Beyaz tahta çit
    const fx = MAP.halfW + 0.15;
    const fz = MAP.halfH + 0.15;
    for (let x = -MAP.halfW; x <= MAP.halfW + 0.01; x += 0.5) {
      for (const s of [-1, 1]) {
        B.add('cit_tahta', x, 0, s * fz);
        if (Number.isInteger(x) && x < MAP.halfW) for (const y of [0.3, 0.58]) B.add('cit_kiris', x + 0.5, y, s * (fz - 0.06));
      }
    }
    for (let z = -MAP.halfH; z <= MAP.halfH + 0.01; z += 0.5) {
      for (const s of [-1, 1]) {
        B.add('cit_tahta', s * fx, 0, z, Math.PI / 2);
        if (Number.isInteger(z) && z < MAP.halfH) for (const y of [0.3, 0.58]) B.add('cit_kiris', s * (fx - 0.06), y, z + 0.5, Math.PI / 2);
      }
    }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) B.add('cit_direk', sx * fx, 0, sz * fz);
  }

  buildBuilding(b) {
    const w = b.x1 - b.x0;
    const d = b.z1 - b.z0;
    const cx = (b.x0 + b.x1) / 2;
    const cz = (b.z0 + b.z1) / 2;
    // Duvar ayrı malzemedir: alarmda yalnız duvar kızarır. Her bina ayrı ayrı saydamlaşabilir.
    const wallMat = new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true });
    const paint = new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true });
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);
    // Gölgeyi görünmeyen sade bir kopya düşürür (kiremitler gölge için ayrıca çizilmesin).
    if (!this.hiddenMat) this.hiddenMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
    g.add(
      model(`bina_${b.id}_duvar`, wallMat, false, true),
      model(`bina_${b.id}`, paint, false, true),
      model(`bina_${b.id}_golge`, this.hiddenMat),
    );
    // Saydamlaşınca binanın içi (arka duvar, alttaki kiremit) üst üste görünmesin:
    // önce yalnız derinlik çizilir, sonra en öndeki yüzey saydam boyanır.
    if (!this.depthMat) this.depthMat = new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, colorWrite: false });
    const pre = [model(`bina_${b.id}_duvar`, this.depthMat, false), model(`bina_${b.id}`, this.depthMat, false)];
    pre.forEach((m) => { m.renderOrder = -1; m.visible = false; });
    g.add(...pre);
    this.scene.add(g);
    this.ao.push({ x: cx, z: cz, w: w + 2.2, d: d + 2.2, rect: true });

    const out = { b, mats: [wallMat, paint], pre, wallMat, op: 1, alarm: null };
    if (b.icon) {
      const alarm = emojiSprite('❗', 2.4, false);
      alarm.visible = false;
      alarm.renderOrder = 9;
      this.scene.add(alarm);
      out.alarm = alarm;
      out.alarmY = b.h + 4.2;
      alarm.position.set(cx, out.alarmY, cz);
    }
    return out;
  }

  buildNest() {
    const B = this.world;
    const tex = imgTex('yuva');
    this.entrances = MAP.entrances.map((e, i) => {
      // Arkadaki budanmış çit: üstü açık yeşil, yer yer çiçekli
      const h = MAP.hedges[i];
      const cx = (h.x0 + h.x1) / 2;
      const cz = (h.z0 + h.z1) / 2;
      const hw = h.x1 - h.x0;
      const hd = h.z1 - h.z0;
      const alongX = e.nz !== 0;
      B.add(`yuva_cit_${i}`, cx, 0, cz);
      this.ao.push({ x: cx, z: cz, w: hw + 1.6, d: hd + 1.6, rect: true });

      const discMat = new THREE.MeshBasicMaterial({ color: 0xffd43b, map: tex, transparent: true, opacity: 0.7, depthWrite: false });
      const disc = M(new THREE.CircleGeometry(1.45, 28), discMat, e.x, 0.05, e.z);
      disc.rotation.x = -Math.PI / 2;
      if (!alongX) disc.rotation.z = e.nx > 0 ? -Math.PI / 2 : Math.PI / 2;
      // Kedi kulaklı kemer
      const archMat = new THREE.MeshPhongMaterial({ color: 0xffb703, vertexColors: true, specular: 0x333333, shininess: 30 });
      const arch = model('kemer', archMat);
      arch.position.set(e.x - e.nx, 0, e.z - e.nz);
      if (!alongX) arch.rotation.y = Math.PI / 2;
      // İşaretler çitin üstünde durur: ev (açık), kilit (kapalı), zil (kedi hazineyle yaklaşıyor)
      const sx = e.x - e.nx * 1.3;
      const sz = e.z - e.nz * 1.3;
      const home = emojiSprite('🏠', 1.4);
      const lock = emojiSprite('🔒', 1.3);
      const bell = emojiSprite('🔔', 1.9);
      for (const sp of [home, lock, bell]) sp.position.set(sx, 1.6, sz);
      bell.visible = false;
      this.scene.add(disc, arch, home, lock, bell);
      return { e, disc, discMat, archMat, home, lock, bell };
    });
  }

  buildAlleys() {
    const B = this.world;
    const floor = lam(0xbdb3a2);
    for (const a of MAP.catOnly) {
      const w = a.x1 - a.x0;
      const cx = (a.x0 + a.x1) / 2;
      this.ground(w, a.z1 - a.z0, floor, cx, (a.z0 + a.z1) / 2, 0.025);
      for (const z of [a.z0 - 0.1, a.z1 + 0.1]) {
        // Kedi kapısı: alçak kiriş, polis altından geçemez.
        B.add('kedi_kapisi', cx, 0, z);
        const sign = emojiSprite('🐱', 0.9);
        sign.position.set(cx, 1.85, z);
        this.scene.add(sign);
      }
    }
  }

  buildFountain() {
    const f = MAP.fountain;
    const B = this.world;
    B.add('cesme', f.x, 0, f.z);
    const water = new THREE.MeshLambertMaterial({ color: 0x53c6f2, emissive: 0x0e4763 });
    const pool = M(new THREE.CylinderGeometry(f.r - 0.14, f.r - 0.14, 0.1, 36), water, f.x, 0.57, f.z);
    pool.receiveShadow = true;
    this.scene.add(pool, M(new THREE.CylinderGeometry(0.87, 0.87, 0.06, 24), water, f.x, 1.87, f.z));
    // Suda genişleyen halkalar
    this.ripples = [0, 1, 2].map((i) => {
      const m = M(
        new THREE.RingGeometry(0.86, 1, 28),
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false }),
        f.x, 0.63, f.z,
      );
      m.rotation.x = -Math.PI / 2;
      m.userData.o = i / 3;
      this.scene.add(m);
      return m;
    });
    const dropGeo = geo('damla');
    const dropMat = new THREE.MeshLambertMaterial({ color: 0xd8f3ff, emissive: 0x3a7fa0 });
    this.drops = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
      const d = M(dropGeo, dropMat, f.x, 2, f.z);
      d.userData.a = (i / 8) * Math.PI * 2;
      this.scene.add(d);
      return d;
    });
    this.ao.push({ x: f.x, z: f.z, w: f.r * 2 + 2.2, d: f.r * 2 + 2.2 });
  }

  // Ağaç: yuvarlak (tek sıradakiler elmalı) ya da çam. Haritanın dışındakiler sade modeldir.
  addTree(x, z, s, kind, i = 0, far = false) {
    const name = kind === 'pine' ? (far ? 'cam_uzak' : 'cam') : far ? 'agac_uzak' : i % 2 ? 'agac_1' : 'agac_0';
    this.world.add(name, x, 0, z, far ? (x * 7 + z * 3) % 6 : i * 0.35, s);
    this.ao.push({ x, z, w: 3.2 * s, d: 3.2 * s });
  }

  buildOutside() {
    // Haritanın dışı: tepeler, ağaçlar, çalılar (her açılışta aynı yerlerde).
    const B = this.world;
    const rnd = rng(7);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + rnd() * 0.4;
      const dist = 66 + rnd() * 30;
      const rad = 13 + rnd() * 11;
      B.add('tepe', Math.cos(a) * dist * 1.1, -rad * 0.12, Math.sin(a) * dist, i, rad);
    }
    for (let i = 0; i < 44; i++) {
      const a = (i / 44) * Math.PI * 2 + rnd() * 0.12;
      const x = Math.cos(a) * (MAP.halfW + 4.5 + rnd() * 15);
      const z = Math.sin(a) * (MAP.halfH + 4.5 + rnd() * 15);
      const s = 1 + rnd() * 0.7;
      const kind = rnd() < 0.45 ? 'pine' : 'round';
      if (z > MAP.halfH + 1 && Math.abs(x) < 33) continue; // kameranın önünü kapatmasın
      this.addTree(x, z, s, kind, 1, true);
    }
    for (let i = 0; i < 40; i++) {
      const a = rnd() * Math.PI * 2;
      const x = Math.cos(a) * (MAP.halfW + 2 + rnd() * 20);
      const z = Math.sin(a) * (MAP.halfH + 2 + rnd() * 18);
      if (Math.abs(x) < MAP.halfW + 1.2 && Math.abs(z) < MAP.halfH + 1.2) continue;
      if (rnd() < 0.6) {
        const r = 0.5 + rnd() * 0.5;
        B.add('cali_sus', x, 0, z, rnd() * 6, r * 1.5);
      } else {
        const r = 0.3 + rnd() * 0.4;
        B.add('tas', x, 0, z, i, r);
      }
    }
  }

  // Çimenin süs konabilecek boş yeri mi? (yol, bina, yuva, hazine ve saklanma yerlerinden uzak)
  onGrass(x, z, m = 0.4) {
    if (Math.abs(x) > MAP.halfW - 0.8 || Math.abs(z) > MAP.halfH - 0.8) return false;
    for (const r of [...MAP.buildings, ...MAP.catOnly, ...MAP.hedges]) {
      if (x > r.x0 - m - 0.7 && x < r.x1 + m + 0.7 && z > r.z0 - m - 0.4 && z < r.z1 + m + 1.6) return false;
    }
    if (Math.abs(z + 9) < 1.9 + m || Math.abs(z - 16.2) < 1.9 + m) return false;
    if (Math.abs(x) < 1.9 + m && z > -10.6 && z < 18) return false;
    if (Math.abs(Math.abs(x) - 26.5) < 1.6 + m && z > -9.2 && z < 16.6) return false;
    const near = (p, r) => Math.hypot(x - p.x, z - p.z) < r + m;
    if (near(MAP.fountain, 6.5)) return false;
    return !(MAP.entrances.some((e) => near(e, 2.2)) || MAP.treasures.some((t) => near(t, 1.4))
      || MAP.hides.some((h) => near(h, 1.1)) || MAP.trees.some((t) => near(t, 0.8)));
  }

  // Çimenlere serpiştirilmiş çiçek öbekleri, çim tutamları ve küçük taşlar (çarpışmaları yoktur).
  buildMeadow() {
    const B = this.world;
    const rnd = rng(31);
    const COLORS = ['pembe', 'beyaz', 'sari', 'mor', 'turuncu'];
    let flowers = 0;
    for (let i = 0; i < 400 && flowers < 120; i++) {
      const cx = (rnd() * 2 - 1) * MAP.halfW;
      const cz = (rnd() * 2 - 1) * MAP.halfH;
      const col = COLORS[Math.floor(rnd() * COLORS.length)];
      const n = 2 + Math.floor(rnd() * 4);
      for (let j = 0; j < n; j++) {
        const x = cx + (rnd() - 0.5) * 1.5;
        const z = cz + (rnd() - 0.5) * 1.5;
        if (!this.onGrass(x, z)) continue;
        const h = 0.2 + rnd() * 0.12;
        B.add(`cicek_${col}`, x, 0, z, rnd() * 3, h / 0.24);
        flowers++;
      }
    }
    let tufts = 0;
    for (let i = 0; i < 500 && tufts < 90; i++) {
      const x = (rnd() * 2 - 1) * MAP.halfW;
      const z = (rnd() * 2 - 1) * MAP.halfH;
      if (!this.onGrass(x, z, 0.2)) continue;
      B.add('cim_tutam', x, 0, z, rnd() * 6, 0.9 + rnd() * 0.4);
      tufts++;
    }
    let rocks = 0;
    for (let i = 0; i < 200 && rocks < 12; i++) {
      const x = (rnd() * 2 - 1) * MAP.halfW;
      const z = (rnd() * 2 - 1) * MAP.halfH;
      if (!this.onGrass(x, z, 0.5)) continue;
      const r = 0.16 + rnd() * 0.12;
      B.add('tas', x, 0, z, i, r * 1.1);
      rocks++;
    }
  }

  buildHide(h) {
    const g = new THREE.Group();
    g.add(model(`sakla_${h.type}`, PAINT, true, true));
    if (h.type === 'bin') {
      const lid = model('sakla_bin_kapak');
      lid.position.y = 1.16;
      g.add(lid);
      g.userData.lid = lid;
    }
    // Saklanınca dışarıda kalan kuyruk
    const tail = new THREE.Group();
    tail.add(model('sakla_kuyruk', SOFT));
    tail.position.set(0.25, 0.95, 0.3);
    tail.visible = false;
    g.add(tail);
    g.position.set(h.x, 0, h.z);
    g.scale.setScalar(HIDE_SCALE);
    this.scene.add(g);
    this.ao.push({ x: h.x, z: h.z, w: 2.6, d: 2.6 });
    return { g, tail };
  }

  buildTreasure(t) {
    const ring = { cookie: 0xff8fab, bear: 0x9b6be0, star: 0xffd43b }[t.type];
    const B = this.world;
    B.add(`kaide_${t.type}`, t.x, 0, t.z);
    const mesh = new THREE.Group();
    mesh.add(model(TREASURE_MODEL[t.type], t.type === 'star' ? GLOW : SOFT));
    this.scene.add(mesh);
    // Hazine yerindeyken üstünde yükselen ışık sütunu
    if (!this.beamTex) this.beamTex = beamTex();
    const beam = M(
      new THREE.CylinderGeometry(0.8, 0.62, 3.0, 18, 1, true),
      new THREE.MeshBasicMaterial({
        map: this.beamTex, color: tint(ring, 1.12), transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide,
      }),
      t.x, 1.65, t.z,
    );
    this.scene.add(beam);
    return { t, mesh, beam };
  }

  // Nesnelerin dibindeki yumuşak gölge lekeleri: hepsi iki ağda (yuvarlak ve köşeli) toplanır.
  buildAo() {
    this.aoMats = [];
    for (const rect of [false, true]) {
      const list = this.ao.filter((a) => !!a.rect === rect);
      const pos = [];
      const uv = [];
      for (const a of list) {
        const x0 = a.x - a.w / 2;
        const x1 = a.x + a.w / 2;
        const z0 = a.z - a.d / 2;
        const z1 = a.z + a.d / 2;
        pos.push(x0, 0, z1, x1, 0, z1, x1, 0, z0, x0, 0, z1, x1, 0, z0, x0, 0, z0);
        uv.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      const mat = new THREE.MeshBasicMaterial({
        map: rect ? softRectTex() : softTex('40,32,64', 0.42), transparent: true, depthWrite: false,
      });
      const m = new THREE.Mesh(geo, mat);
      m.position.y = 0.036;
      m.frustumCulled = false;
      this.scene.add(m);
      this.aoMats.push(mat);
    }
    this.ao = null;
  }

  buildFootprints() {
    this.foot = [];
    const tex = imgTex('pati');
    const geo = new THREE.PlaneGeometry(0.8, 0.8);
    geo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 14; i++) {
      const mat = new THREE.MeshBasicMaterial({ map: tex, color: 0x4a3626, transparent: true, opacity: 0, depthWrite: false });
      const g = M(geo, mat, 0, 0.048, 0);
      g.visible = false;
      this.scene.add(g);
      this.foot.push({ g, mat });
    }
  }

  // Koşarken ayakların altından çıkan toz bulutları
  buildDust() {
    const tex = softTex('255,255,255', 0.9);
    this.dust = [];
    for (let i = 0; i < 12; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0 }));
      sp.visible = false;
      this.scene.add(sp);
      this.dust.push({ sp, life: 0 });
    }
  }

  puff(x, z) {
    const p = this.dust.find((q) => q.life <= 0);
    if (!p) return;
    p.life = 0.45;
    p.sp.position.set(x + (Math.random() - 0.5) * 0.5, 0.22, z + (Math.random() - 0.5) * 0.5);
    p.sp.visible = true;
  }

  stepDust(dt) {
    for (const p of this.dust) {
      if (p.life <= 0) continue;
      p.life -= dt;
      const k = 1 - Math.max(0, p.life) / 0.45;
      const s = 0.45 + k * 0.95;
      p.sp.scale.set(s, s, 1);
      p.sp.position.y += dt * 0.5;
      p.sp.material.opacity = 0.6 * (1 - k);
      if (p.life <= 0) p.sp.visible = false;
    }
  }

  // ----- Efektler -----
  bubble(text, x, z, life = 1.3) {
    const sp = bubbleSprite(text);
    sp.position.set(x, 3.8, z);
    this.scene.add(sp);
    this.fxList.push({ sp, t: 0, life });
  }

  // Takılı kostüm parçalarını ayarlar (kimlik listesi).
  setCostume(ids) {
    this.wear = new Set(ids);
  }

  // Sevinç zıplaması: 'dog' (yakalayınca) ya da 'cat' (hazineyi yuvaya taşıyınca).
  cheer(who) {
    this.jump[who] = 1.2;
  }

  // Ağ köpekten kediye doğru uçar, kedinin üstüne iner.
  net(x, z, tx, tz) {
    if (!this.netSp) {
      this.netSp = emojiSprite('🕸️', 1, false);
      this.scene.add(this.netSp);
    }
    this.netFx = { t: 0, x, z, tx, tz };
    this.netSp.visible = true;
  }

  // Yün yumağı kediden köpeğe uçar.
  yarn(x, z, tx, tz) {
    if (!this.yarnSp) {
      this.yarnSp = emojiSprite('🧶', 1.5, false);
      this.scene.add(this.yarnSp);
    }
    this.yarnFx = { t: 0, x, z, tx, tz };
    this.yarnSp.visible = true;
  }

  // Renkli konfeti patlaması.
  burst(x, z) {
    const colors = [0xff5d8f, 0xffd43b, 0x4cc9f0, 0x69db7c, 0xb197fc, 0xff922b];
    for (let i = 0; i < 28; i++) {
      let p = this.confetti.find((q) => q.life <= 0);
      if (!p) {
        if (this.confetti.length >= 84) break;
        const mesh = new THREE.Mesh(
          new THREE.PlaneGeometry(0.36, 0.36),
          new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, transparent: true }),
        );
        this.scene.add(mesh);
        p = { mesh, life: 0, vx: 0, vy: 0, vz: 0, spin: 0 };
        this.confetti.push(p);
      }
      const a = Math.random() * Math.PI * 2;
      const sp = 1.5 + Math.random() * 3.5;
      p.life = 1.3 + Math.random() * 0.5;
      p.vx = Math.cos(a) * sp;
      p.vz = Math.sin(a) * sp;
      p.vy = 5 + Math.random() * 5;
      p.spin = (Math.random() - 0.5) * 20;
      p.mesh.material.color.setHex(colors[i % colors.length]);
      p.mesh.material.opacity = 1;
      p.mesh.position.set(x, 1, z);
      p.mesh.visible = true;
    }
  }

  stepLive(dt) {
    // Konfeti
    for (const p of this.confetti) {
      if (p.life <= 0) continue;
      p.life -= dt;
      p.vy -= 14 * dt;
      const m = p.mesh;
      m.position.x += p.vx * dt;
      m.position.y = Math.max(0.05, m.position.y + p.vy * dt);
      m.position.z += p.vz * dt;
      m.rotation.x += p.spin * dt;
      m.rotation.y += p.spin * 0.7 * dt;
      m.material.opacity = Math.min(1, Math.max(0, p.life * 2.5));
      if (p.life <= 0) m.visible = false;
    }
    // Uçan yumak
    const y = this.yarnFx;
    if (y) {
      y.t += dt;
      const k = Math.min(1, y.t / 0.3);
      this.yarnSp.position.set(y.x + (y.tx - y.x) * k, 1.4 + Math.sin(k * Math.PI) * 2.2, y.z + (y.tz - y.z) * k);
      this.yarnSp.material.rotation = y.t * 14;
      if (y.t >= 0.3) { this.yarnFx = null; this.yarnSp.visible = false; }
    }
    // Uçan ağ
    const n = this.netFx;
    if (n) {
      n.t += dt;
      const k = Math.min(1, n.t / 0.22);
      const s = 1 + 2.2 * k;
      this.netSp.position.set(n.x + (n.tx - n.x) * k, 1.3 + Math.sin(k * Math.PI) * 1.6, n.z + (n.tz - n.z) * k);
      this.netSp.scale.set(s, s, 1);
      this.netSp.material.opacity = n.t < 0.75 ? 1 : Math.max(0, 1 - (n.t - 0.75) / 0.3);
      if (n.t >= 1.05) { this.netFx = null; this.netSp.visible = false; }
    }
  }

  // Zıplama süresi dolana kadar karakteri havaya kaldırır, kuyruğunu hızlı sallar.
  hop(who, g, dt) {
    if (this.jump[who] <= 0) return;
    this.jump[who] -= dt;
    if (!g.visible) return;
    g.position.y = Math.abs(Math.sin(this.jump[who] * 9)) * 0.9;
    g.userData.tail.rotation.z = Math.sin(this.t * 32) * 0.8;
  }

  stepFx(dt) {
    for (const f of this.fxList) {
      f.t += dt;
      const k = f.t / f.life;
      f.sp.position.y += dt * 1.1;
      f.sp.material.opacity = k < 0.7 ? 1 : Math.max(0, 1 - (k - 0.7) / 0.3);
      const s = Math.min(1, f.t * 8);
      f.sp.scale.set(3.2 * s, 1.6 * s, 1);
    }
    this.fxList = this.fxList.filter((f) => {
      if (f.t < f.life) return true;
      this.scene.remove(f.sp);
      f.sp.material.map.dispose();
      f.sp.material.dispose();
      return false;
    });
  }

  // ----- Her karede -----
  animChar(g, s, dt) {
    const u = g.userData;
    g.visible = s.alpha > 0.03;
    if (!g.visible) return;
    g.position.set(s.x, 0, s.z);
    let d = s.dir - g.rotation.y;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    g.rotation.y += d * Math.min(1, dt * 14);
    if (s.moving) u.ph += dt * 13;
    const bob = s.moving ? Math.abs(Math.sin(u.ph)) * 0.09 : Math.sin(this.t * 3) * 0.015;
    u.body.position.y = u.bodyY + bob;
    u.head.position.y = u.headY + bob * 1.3;
    const sw = s.moving ? Math.sin(u.ph) * 0.2 : 0;
    u.feet[0].position.z = 0.05 + sw;
    u.feet[1].position.z = 0.05 - sw;
    u.tail.rotation.z = Math.sin(this.t * (s.moving ? 12 : 5)) * 0.3;
    // Ara sıra göz kırpar; koşarken ayağının altından toz kalkar.
    u.eyes.scale.y = (this.t * 0.3 + u.blinkO) % 1 > 0.96 ? 0.12 : 1;
    if (s.moving) {
      u.dustT -= dt;
      if (u.dustT <= 0) {
        u.dustT = 0.16;
        this.puff(s.x, s.z);
      }
    }
    g.scale.setScalar(s.alpha * CHAR_SCALE);
    return bob * CHAR_SCALE;
  }

  // st yoksa menü arka planı gösterilir.
  frame(dt, st) {
    this.t += dt;
    const t = this.t;
    this.watchSpeed();
    this.stepFx(dt);
    this.stepLive(dt);
    this.stepDust(dt);
    this.drops.forEach((d) => {
      const k = (t * 0.9 + d.userData.a) % 1;
      const a = d.userData.a + t * 0.4;
      d.position.set(MAP.fountain.x + Math.cos(a) * k * 1.5, 2.0 + Math.sin(k * Math.PI) * 0.7 - k * 1.35, MAP.fountain.z + Math.sin(a) * k * 1.5);
    });
    this.ripples.forEach((r) => {
      const k = (t * 0.45 + r.userData.o) % 1;
      const s = 0.5 + k * 1.75;
      r.scale.set(s, s, 1);
      r.material.opacity = 0.55 * (1 - k);
    });

    if (!st) {
      this.ring.visible = false;
      this.sweat.visible = false;
      this.tangle.visible = false;
      this.mouse.visible = false;
      this.idle(dt);
      this.placeSun(0, 0, 46);
      this.renderer.render(this.scene, this.cam);
      return;
    }

    const th = st.thief;
    const po = st.police;

    // Kedi
    const catShown = { ...th, alpha: th.h >= 0 ? 0 : th.alpha };
    const bob = this.animChar(this.cat, catShown, dt) || 0;
    if (this.cat.visible) {
      if (th.cg) {
        this.cat.rotation.y += dt * 16;
        const k = th.alpha * CHAR_SCALE;
        this.cat.scale.set(k, k * (0.75 + 0.25 * Math.sin(t * 22)), k);
      } else if (th.pr) {
        this.cat.visible = Math.floor(t * 10) % 2 === 0;
      }
    }
    this.animChar(this.dog, po, dt);
    // Kostüm: oyuncunun kendi karakteri takar, rakip sade kalır.
    for (const [id, a] of Object.entries(this.cat.userData.acc)) a.visible = st.role === 'thief' && this.wear.has(id);
    for (const [id, a] of Object.entries(this.dog.userData.acc)) a.visible = st.role === 'police' && this.wear.has(id);
    this.hop('dog', this.dog, dt);
    if (!th.cg) this.hop('cat', this.cat, dt);
    // Oyuncak fare: zıplaya zıplaya koşar
    this.mouse.visible = !!st.mouse;
    if (st.mouse) {
      const p = this.mouse.position;
      const k = p.y > 0 && Math.hypot(p.x - st.mouse[0], p.z - st.mouse[1]) < 3 ? Math.min(1, dt * 14) : 1;
      p.set(p.x + (st.mouse[0] - p.x) * k, 0.55 + Math.abs(Math.sin(t * 16)) * 0.3, p.z + (st.mouse[1] - p.z) * k);
    } else {
      this.mouse.position.y = 0;
    }
    // Yumağa dolanan köpek: olduğu yerde döner, başında yumak sallanır
    const tangled = !!st.tangled && po.alpha > 0.03;
    this.tangle.visible = tangled;
    if (tangled) {
      this.dog.rotation.y += dt * 11;
      const k = po.alpha * CHAR_SCALE;
      this.dog.scale.set(k * (1 + 0.08 * Math.sin(t * 20)), k * (1 - 0.1 * Math.sin(t * 20)), k);
      this.tangle.position.set(po.x + Math.cos(t * 7) * 0.5, 2.7, po.z + Math.sin(t * 7) * 0.5);
      this.tangle.material.rotation = t * 6;
    }

    // Ağ halkası ve süper koşu izi
    const ringOn = !!st.net && th.alpha > 0.03;
    this.ring.visible = ringOn;
    if (ringOn) {
      const k = 1 + 0.2 * Math.sin(t * 11);
      this.ring.position.set(th.x, 0.09, th.z);
      this.ring.scale.set(k, k, k);
      this.ring.material.color.setHex(st.role === 'thief' ? 0xff5a5a : 0xffe14d);
    }
    // Yorgun kedi: nefes nefese kalır, başında ter damlaları zıplar
    const tired = !!th.ti && th.alpha > 0.03 && !th.cg && th.h < 0 && this.cat.visible;
    this.sweat.visible = tired;
    if (tired) {
      const k = th.alpha * CHAR_SCALE;
      const puff = Math.sin(t * 13);
      this.cat.scale.set(k * (1 + 0.06 * puff), k * (1 - 0.08 * puff), k);
      this.sweat.position.set(th.x + 0.75, 2.5 + Math.abs(Math.sin(t * 6)) * 0.35, th.z);
    }
    this.boostFx -= dt;
    if (st.boost && po.alpha > 0.03 && this.boostFx <= 0) {
      this.boostFx = 0.14;
      this.bubble('💨', po.x, po.z, 0.35);
    }

    // Saklanma yerleri
    this.hides.forEach((h, i) => {
      const on = th.h === i && th.alpha > 0.03;
      h.tail.visible = on;
      // Hapşırmasına az kaldıysa saklandığı yer iyice sallanır (yalnız kedi kendi ekranında görür).
      h.g.rotation.z = on ? (st.sneeze ? Math.sin(t * 34) * 0.2 : Math.sin(t * 15) * 0.06) : 0;
      if (on) h.tail.rotation.z = Math.sin(t * 9) * 0.5;
      if (h.g.userData.lid) h.g.userData.lid.position.y = on ? 1.2 + Math.abs(Math.sin(t * 7)) * 0.12 : 1.16;
    });

    // Hazineler
    this.treasures.forEach((tr, i) => {
      const state = st.tr[i];
      const m = tr.mesh;
      tr.beam.visible = state === 0;
      if (state === 0) {
        m.visible = true;
        m.position.set(tr.t.x, 1.25 + Math.sin(t * 2 + i) * 0.12, tr.t.z);
        m.rotation.set(0, t * 1.4 + i, 0);
        m.scale.setScalar(1.3 + Math.sin(t * 3 + i) * 0.05);
        tr.beam.rotation.y = t * 0.5 + i;
        tr.beam.material.opacity = 0.7 + 0.2 * Math.sin(t * 2.4 + i);
      } else if (state === 2) {
        m.visible = true;
        m.position.set(-2.6 + i * 1.3, 2.0, 21.3); // güney yuvasının çitinin üstünde sergilenir
        m.rotation.set(0, t * 0.6 + i, 0);
        m.scale.setScalar(0.9);
      } else if (th.c === i && th.alpha > 0.03 && th.h < 0) {
        m.visible = true;
        m.position.set(th.x, 1.95 * CHAR_SCALE + bob, th.z);
        m.rotation.set(0, this.cat.rotation.y, Math.sin(t * 9) * 0.2);
        m.scale.setScalar(1.7 * th.alpha); // kediden büyük görünsün
      } else {
        m.visible = false;
      }
    });

    // Yuva girişleri
    this.entrances.forEach((en, i) => {
      const open = i !== st.closed;
      const hot = open && th.c >= 0 && st.role === 'thief';
      const ring = st.nestAl === i;
      en.bell.visible = ring;
      if (ring) {
        en.bell.position.y = 2.3 + Math.abs(Math.sin(t * 9)) * 0.5;
        en.bell.material.rotation = Math.sin(t * 22) * 0.35;
      }
      en.discMat.color.setHex(!open ? 0x9aa0a6 : ring && Math.floor(t * 6) % 2 ? 0xff5a5a : 0xffd43b);
      en.discMat.opacity = open ? 0.55 + 0.25 * Math.sin(t * (hot ? 9 : 3) + i) : 0.45;
      en.archMat.color.setHex(open ? 0xffb703 : 0x8a8f96);
      en.home.visible = open && !ring;
      en.lock.visible = !open;
      en.home.position.y = 1.6 + Math.sin(t * 3 + i) * 0.1;
      const s = hot ? 1.15 + Math.sin(t * 9) * 0.12 : 1;
      en.disc.scale.set(s, s, 1);
    });

    // Ayak izleri
    const fp = st.foot.slice(-this.foot.length);
    this.foot.forEach((f, i) => {
      const p = fp[i];
      f.g.visible = !!p;
      if (!p) return;
      f.g.position.x = p[0];
      f.g.position.z = p[1];
      f.mat.opacity = Math.max(0, 0.75 * (1 - p[2] / st.footLife));
    });

    // Binalar: alarm ve karakterin önünü kapatanların saydamlaşması
    this.buildings.forEach((bd, i) => {
      const b = bd.b;
      const behind = (p) => p.alpha > 0.03 && p.x > b.x0 - 0.7 && p.x < b.x1 + 0.7 && p.z < b.z0 + 0.3 && p.z > b.z0 - 3.2;
      const target = behind(th) || behind(po) ? 0.28 : 1;
      bd.op += (target - bd.op) * Math.min(1, dt * 10);
      bd.mats.forEach((m) => { m.opacity = bd.op; });
      bd.pre.forEach((m) => { m.visible = bd.op < 0.985; });
      if (bd.alarm) {
        const on = st.alarms.includes(i);
        bd.alarm.material.opacity = bd.op;
        bd.alarm.visible = on;
        if (on) {
          bd.alarm.position.y = bd.alarmY + Math.abs(Math.sin(t * 8)) * 0.6;
          bd.wallMat.emissive.setRGB(0.45 * (0.5 + 0.5 * Math.sin(t * 16)), 0, 0);
        } else {
          bd.wallMat.emissive.setRGB(0, 0, 0);
        }
      }
    });

    // Kamera: yukarıdan eğik, kendi karakterini izler
    this.focus.x += (st.focus.x - this.focus.x) * Math.min(1, dt * 9);
    this.focus.z += (st.focus.z - this.focus.z) * Math.min(1, dt * 9);
    const k = Math.max(1, Math.min(1.9, 1.75 / this.cam.aspect));
    this.cam.position.set(this.focus.x, 16.5 * k, this.focus.z + 10 * k);
    this.cam.lookAt(this.focus.x, 0.6, this.focus.z - 1.6);
    this.placeSun(this.focus.x, this.focus.z - 3, this.playS);

    this.renderer.render(this.scene, this.cam);
  }

  // Menüdeyken kasabanın çevresinde yavaşça dönen kamera
  idle(dt) {
    const t = this.t;
    this.cat.visible = true;
    this.dog.visible = true;
    const a = t * 0.9;
    const f = MAP.fountain;
    this.animChar(this.cat, { x: f.x + Math.cos(a) * 4.2, z: f.z + Math.sin(a) * 4.2, dir: -a, moving: true, alpha: 1 }, dt);
    this.animChar(this.dog, { x: f.x + Math.cos(a - 1.1) * 4.2, z: f.z + Math.sin(a - 1.1) * 4.2, dir: -(a - 1.1), moving: true, alpha: 1 }, dt);
    this.treasures.forEach((tr, i) => {
      tr.mesh.visible = true;
      tr.beam.visible = true;
      tr.beam.rotation.y = t * 0.5 + i;
      tr.mesh.position.set(tr.t.x, 1.25 + Math.sin(t * 2 + i) * 0.12, tr.t.z);
      tr.mesh.rotation.set(0, t * 1.4 + i, 0);
      tr.mesh.scale.setScalar(1.3);
    });
    this.hides.forEach((h) => { h.tail.visible = false; h.g.rotation.z = 0; });
    this.foot.forEach((fo) => { fo.g.visible = false; });
    this.buildings.forEach((bd) => {
      bd.mats.forEach((m) => { m.opacity = 1; });
      bd.pre.forEach((m) => { m.visible = false; });
      bd.op = 1;
      if (bd.alarm) {
        bd.alarm.visible = false;
        bd.wallMat.emissive.setRGB(0, 0, 0);
      }
    });
    this.entrances.forEach((en) => { en.home.visible = true; en.lock.visible = false; en.bell.visible = false; });
    const c = t * 0.12;
    this.cam.position.set(Math.sin(c) * 34, 26, 6 + Math.cos(c) * 34);
    this.cam.lookAt(0, 0, 0);
  }

  // Dünya noktasının ekrandaki yeri (göstergeler için).
  project(x, y, z) {
    const v = this.tmp.set(x, y, z).project(this.cam);
    return { x: (v.x + 1) / 2 * this.w, y: (1 - v.y) / 2 * this.h, front: v.z < 1 };
  }
}
