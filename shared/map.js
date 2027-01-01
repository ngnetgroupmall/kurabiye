// Kasaba haritası ve çarpışma hesapları. Sunucu ve telefon aynı dosyayı kullanır.
// x: doğu (+) / batı (-),  z: güney (+) / kuzey (-).  Harita 56 x 44 metre.

export const MAP = {
  halfW: 28,
  halfH: 22,

  // Dolu binalar: içinden geçilmez, görüşü keser.
  buildings: [
    { id: 'pastane',   x0: -24,   z0: -19,  x1: -14,   z1: -12,  h: 3.2, wall: 0xffd9b0, roof: 0xe85d75, icon: '🥐' },
    { id: 'karakol',   x0: -4.5,  z0: -20,  x1: 4.5,   z1: -14,  h: 3.4, wall: 0xd6e6ff, roof: 0x2f6fd6, icon: '🚓' },
    { id: 'oyuncakci', x0: 14,    z0: -19,  x1: 24,    z1: -12,  h: 3.2, wall: 0xfff1a8, roof: 0x8e5bd6, icon: '🧸' },
    { id: 'ev1',       x0: -25,   z0: 0,    x1: -19,   z1: 7,    h: 2.8, wall: 0xffe8d0, roof: 0x4caf7a },
    { id: 'ev2',       x0: -17.6, z0: 0,    x1: -12,   z1: 7,    h: 2.8, wall: 0xe3f4ff, roof: 0xf08a4b },
    { id: 'ev3',       x0: 12,    z0: 0,    x1: 17.6,  z1: 7,    h: 2.8, wall: 0xffe3ee, roof: 0x4a9bd9 },
    { id: 'ev4',       x0: 19,    z0: 0,    x1: 25,    z1: 7,    h: 2.8, wall: 0xf3ffd6, roof: 0xd9534f },
    { id: 'muze',      x0: -5,    z0: 6.5,  x1: 5,     z1: 12.5, h: 3.4, wall: 0xf3eee0, roof: 0xd9a441, icon: '🏛️' },
  ],

  // Dar sokaklar: yalnız kedi geçer, polis için duvar gibidir.
  catOnly: [
    { x0: -19,  z0: 0, x1: -17.6, z1: 7 },
    { x0: 17.6, z0: 0, x1: 19,    z1: 7 },
  ],

  // Yuvarlak engeller: çeşme ve ağaçlar. Görüşü kesmez.
  fountain: { x: 0, z: -3, r: 2.4 },
  trees: [
    { x: -26, z: -9 }, { x: 26, z: -9 }, { x: -9, z: -17.5 }, { x: 9, z: -17.5 },
    { x: -21.5, z: 16 }, { x: 21.5, z: 16 }, { x: -8.5, z: 17 },  { x: 8.5, z: 17 },
    { x: -10, z: 3 },  { x: 10, z: 3 },
  ],
  treeR: 0.5,

  // Saklanma yerleri (küçük yuvarlak engel; kedi içine girer).
  hides: [
    { x: -25.5, z: -5,  type: 'bush' },
    { x: -9.5,  z: -8,  type: 'box' },
    { x: 9.5,   z: -8,  type: 'bin' },
    { x: 25.5,  z: -5,  type: 'bush' },
    { x: -8.5,  z: 10,  type: 'bin' },
    { x: 8.5,   z: 10,  type: 'box' },
    { x: -15.5, z: 12,  type: 'bush' },
    { x: 15.5,  z: 12,  type: 'bush' },
  ],
  hideR: 0.55,

  // Hazineler: b = alarmı çalan binanın sırası.
  treasures: [
    { x: -21.5, z: -10.2, type: 'cookie', b: 0 },
    { x: -16.5, z: -10.2, type: 'cookie', b: 0 },
    { x: 16.5,  z: -10.2, type: 'bear',   b: 2 },
    { x: 21.5,  z: -10.2, type: 'bear',   b: 2 },
    { x: 0,     z: 4.6,   type: 'star',   b: 7 },
  ],

  // Kedinin üç yuvası: batıda, güneyde ve doğuda. Polis tek yerde bekleyip üçünü birden tutamaz.
  // nx, nz: yuvanın önünün baktığı yön.
  entrances: [
    { x: -26.3, z: 11,   nx: 1,  nz: 0 },
    { x: 0,     z: 19.5, nx: 0,  nz: -1 },
    { x: 26.3,  z: 11,   nx: -1, nz: 0 },
  ],

  policeSpawn: { x: 0, z: -12.6 },
};

// Her yuvanın arkasındaki çit: içinden geçilmez ama alçak olduğu için görüşü kesmez.
MAP.hedges = MAP.entrances.map((e) => {
  const L = 3.2;  // çitin yarı uzunluğu
  const F = 1.1;  // girişten çitin ön yüzüne
  if (e.nz !== 0) {
    const face = e.z - e.nz * F;
    const edge = -e.nz * MAP.halfH;
    return { x0: e.x - L, x1: e.x + L, z0: Math.min(face, edge), z1: Math.max(face, edge) };
  }
  const face = e.x - e.nx * F;
  const edge = -e.nx * MAP.halfW;
  return { x0: Math.min(face, edge), x1: Math.max(face, edge), z0: e.z - L, z1: e.z + L };
});

// Yuvanın önünde, girişten d metre açıktaki nokta.
export function nestFront(e, d) {
  return { x: e.x + e.nx * d, z: e.z + e.nz * d };
}

const SOLID_RECTS = [...MAP.buildings, ...MAP.hedges];
const POLICE_RECTS = [...SOLID_RECTS, ...MAP.catOnly];
const CIRCLES = [
  MAP.fountain,
  ...MAP.trees.map((t) => ({ x: t.x, z: t.z, r: MAP.treeR })),
  ...MAP.hides.map((h) => ({ x: h.x, z: h.z, r: MAP.hideR })),
];

// Yarıçapı r olan karakteri engellerin dışına iter. Yeni konumu döndürür.
export function collide(x, z, r, isPolice) {
  const rects = isPolice ? POLICE_RECTS : SOLID_RECTS;
  for (let pass = 0; pass < 3; pass++) {
    for (const b of rects) {
      const cx = Math.max(b.x0, Math.min(x, b.x1));
      const cz = Math.max(b.z0, Math.min(z, b.z1));
      const dx = x - cx;
      const dz = z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= r * r) continue;
      if (d2 > 1e-9) {
        const d = Math.sqrt(d2);
        x += (dx / d) * (r - d);
        z += (dz / d) * (r - d);
      } else {
        // Merkez dikdörtgenin içinde: en yakın kenardan dışarı çıkar.
        const toW = x - b.x0, toE = b.x1 - x, toN = z - b.z0, toS = b.z1 - z;
        const m = Math.min(toW, toE, toN, toS);
        if (m === toW) x = b.x0 - r;
        else if (m === toE) x = b.x1 + r;
        else if (m === toN) z = b.z0 - r;
        else z = b.z1 + r;
      }
    }
    for (const c of CIRCLES) {
      const dx = x - c.x;
      const dz = z - c.z;
      const min = r + c.r;
      const d2 = dx * dx + dz * dz;
      if (d2 >= min * min) continue;
      if (d2 > 1e-9) {
        const d = Math.sqrt(d2);
        x += (dx / d) * (min - d);
        z += (dz / d) * (min - d);
      } else {
        z += min; // tam merkezdeyse güneye doğru çıkar
      }
    }
  }
  x = Math.max(-MAP.halfW + r, Math.min(MAP.halfW - r, x));
  z = Math.max(-MAP.halfH + r, Math.min(MAP.halfH - r, z));
  return { x, z };
}

// İki nokta arasındaki doğru bir binayı kesiyor mu? Kesmiyorsa görüş açıktır.
export function losClear(ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  for (const b of MAP.buildings) {
    let t0 = 0;
    let t1 = 1;
    let hit = true;
    for (const [p, d, lo, hi] of [[ax, dx, b.x0, b.x1], [az, dz, b.z0, b.z1]]) {
      if (Math.abs(d) < 1e-9) {
        if (p < lo || p > hi) { hit = false; break; }
      } else {
        let ta = (lo - p) / d;
        let tb = (hi - p) / d;
        if (ta > tb) { const s = ta; ta = tb; tb = s; }
        if (ta > t0) t0 = ta;
        if (tb < t1) t1 = tb;
        if (t0 > t1) { hit = false; break; }
      }
    }
    if (hit) return false;
  }
  return true;
}

export function dist(ax, az, bx, bz) {
  return Math.hypot(ax - bx, az - bz);
}
