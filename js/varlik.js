// Blender'da hazırlanan modelleri (kasaba.bin) ve resimleri indirir. Dosyaları tools/blender üretir.
import * as THREE from '../vendor/three.module.min.js?v=20270101204640';
import { IKON_RESMI, ikonResmiVer } from './ikon.js?v=20270101204640';

const url = (p) => new URL(`../${p}?v=20270101204640`, import.meta.url).href;
const RESIMLER = ['cim', 'yol', 'meydan', 'pati', 'yuva'];
const geos = {};
const imgs = {};

// Köşe renkleri dosyada sRGB'dir, ışık hesabı doğrusal renk ister.
const LIN = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const c = i / 255;
  LIN[i] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function coz(buf) {
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== 0x314d4b4b) throw new Error('model dosyası bozuk'); // 'KKM1'
  const n = dv.getUint32(4, true);
  const bas = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, n)));
  const o = 8 + n;
  for (const [ad, h] of Object.entries(bas)) {
    const p = new Uint16Array(buf, o + h.p, h.v * 3);
    const nn = new Int8Array(buf, o + h.n, h.v * 3);
    const c = new Uint8Array(buf, o + h.c, h.v * 3);
    const pos = new Float32Array(h.v * 3);
    const nor = new Float32Array(h.v * 3);
    const col = new Float32Array(h.v * 3);
    for (let i = 0; i < pos.length; i++) {
      pos[i] = h.lo[i % 3] + (p[i] / 65535) * h.s[i % 3];
      nor[i] = nn[i] / 127;
      col[i] = LIN[c[i]];
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(buf, o + h.x, h.i), 1));
    geos[ad] = g;
  }
}

async function tekrarla(fn) {
  for (let i = 0; ; i++) {
    try { return await fn(); } catch (e) {
      if (i >= 2) throw e;
      await new Promise((r) => setTimeout(r, 700 * (i + 1)));
    }
  }
}

const resim = (src) => tekrarla(() => new Promise((ok, hata) => {
  const im = new Image();
  im.onload = () => ok(im);
  im.onerror = () => hata(new Error(`resim inmedi: ${src}`));
  im.src = src;
}));

export async function varliklariYukle() {
  await Promise.all([
    tekrarla(async () => {
      const r = await fetch(url('modeller/kasaba.bin'));
      if (!r.ok) throw new Error(`model dosyası inmedi: ${r.status}`);
      return r.arrayBuffer();
    }).then(coz),
    resim(IKON_RESMI).then(ikonResmiVer),
    ...RESIMLER.map((ad) => resim(url(`img/${ad}.webp`)).then((im) => { imgs[ad] = im; })),
  ]);
}

export function geo(ad) {
  if (!geos[ad]) throw new Error(`model yok: ${ad}`);
  return geos[ad];
}

export const img = (ad) => imgs[ad];
