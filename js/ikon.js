// Emoji yerine Blender'da hazırlanan simgeler. Metinlerde emoji yazılmaya devam eder;
// sayfaya giren her emoji burada simgeye çevrilir. Tabloda olmayan emoji olduğu gibi kalır.
import { SURUM, SUTUN, SATIR, HUCRE, SIRA } from './ikon-liste.js?v=20270101204640';

const TABLO = {
  '🍪': 'kurabiye', '🐱': 'kedi', '🐶': 'kopek', '🆚': 'vs', '🏠': 'ev', '🔑': 'anahtar', '🤖': 'robot', '✅': 'onay',
  '😴': 'uyku', '🎓': 'mezun', '👕': 'tisort', '⭐': 'yildiz', '🎁': 'hediye', '⏰': 'saat', '👆': 'isaret', '👉': 'saga',
  '🐾': 'pati', '🚀': 'roket', '🐭': 'fare', '🐣': 'civciv', '🎲': 'zar', '⏳': 'kumsaati', '✖': 'carpi', '🎉': 'kutlama',
  '🏆': 'kupa', '🔁': 'tekrar', '🔄': 'degis', '🚪': 'kapi', '📡': 'canak', '👋': 'el_salla', '📱': 'telefon', '😕': 'olmadi',
  '🙋': 'el_kaldir', '🧣': 'fular', '🕶️': 'gozluk', '🏴‍☠️': 'korsan', '🦸': 'pelerin', '🏅': 'madalya', '⬜': 'kare',
  '🔒': 'kilit', '🎮': 'kumanda', '🧶': 'yumak', '🕸️': 'ag', '🔔': 'zil', '👃': 'burun', '🚨': 'siren', '😿': 'uzgun_kedi',
  '🙀': 'saskin_kedi', '💫': 'sersem', '🤧': 'hapsu', '💨': 'toz', '😅': 'ter_gulen', '▶️': 'oynat', '🥈': 'gumus',
  '🤝': 'tokalas', '🏃': 'kos', '🤲': 'al', '🙈': 'saklan', '😮‍💨': 'yorgun', '❗': 'unlem', '💦': 'ter',
};
// Uzun (birleşik) emojiler önce denenir.
const RE = new RegExp(Object.keys(TABLO).sort((a, b) => b.length - a.length).join('|'), 'g');

export const IKON_RESMI = new URL(`../img/ikonlar.webp?v=${SURUM}`, import.meta.url).href;
let resim = null;
export const ikonResmiVer = (im) => { resim = im; };

export const ikonMu = (ch) => ch in TABLO;

// Simgeyi tuvale çizer (3 boyutlu sahnedeki işaretler ve balonlar).
export function ikonCiz(c, ch, x, y, boy) {
  const i = SIRA.indexOf(TABLO[ch]);
  if (i < 0 || !resim) return;
  c.drawImage(resim, (i % SUTUN) * HUCRE, Math.floor(i / SUTUN) * HUCRE, HUCRE, HUCRE, x, y, boy, boy);
}

function simge(ch) {
  const i = SIRA.indexOf(TABLO[ch]);
  const el = document.createElement('k-i');
  el.setAttribute('role', 'img');
  el.setAttribute('aria-label', ch);
  el.style.backgroundImage = `url("${IKON_RESMI}")`;
  el.style.backgroundSize = `${SUTUN * 100}% ${SATIR * 100}%`;
  el.style.backgroundPosition = `${((i % SUTUN) / (SUTUN - 1)) * 100}% ${(Math.floor(i / SUTUN) / (SATIR - 1)) * 100}%`;
  return el;
}

function yaziyiCevir(t) {
  const s = t.data;
  RE.lastIndex = 0;
  if (!t.parentNode || !RE.test(s)) return;
  RE.lastIndex = 0;
  const f = document.createDocumentFragment();
  let son = 0;
  for (const m of s.matchAll(RE)) {
    if (m.index > son) f.append(s.slice(son, m.index));
    f.append(simge(m[0]));
    son = m.index + m[0].length;
  }
  if (son < s.length) f.append(s.slice(son));
  if (f.childNodes.length < 2) { t.replaceWith(f); return; }
  // Yazı ve simge tek parça kalsın (düğmelerin içinde alt alta dizilmesin).
  const k = document.createElement('k-y');
  k.append(f);
  t.replaceWith(k);
}

function cevir(n) {
  if (n.nodeType === 3) { yaziyiCevir(n); return; }
  if (n.nodeType !== 1 || n.localName === 'k-i' || n.localName === 'script') return;
  const w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT);
  const list = [];
  while (w.nextNode()) list.push(w.currentNode);
  list.forEach(yaziyiCevir);
}

export function ikonlariBaslat() {
  cevir(document.body);
  new MutationObserver((ms) => {
    for (const m of ms) {
      if (m.type === 'characterData') yaziyiCevir(m.target);
      else m.addedNodes.forEach(cevir);
    }
  }).observe(document.body, { childList: true, subtree: true, characterData: true });
}
