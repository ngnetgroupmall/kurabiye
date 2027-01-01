// Telefondaki oyun: menüler, kontroller, sunucu bağlantısı ve ekran göstergeleri.
import { ikonlariBaslat } from './ikon.js?v=20270101204640';
import { varliklariYukle } from './varlik.js?v=20270101204640';
import { View } from './render.js?v=20270101204640';
import { Sfx } from './sfx.js?v=20270101204640';
import { makeCfg } from '../shared/config.js?v=20270101204640';
import { MAP, collide, dist } from '../shared/map.js?v=20270101204640';

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
ikonlariBaslat();
// Görüntüler inene kadar bu düğmeler kapalıdır. Kapatma burada yapılır, sayfada (index.html) değil:
// tarayıcı eski kodu önbellekten açarsa düğmeler kapalı kalmasın.
const WAIT_BTNS = ['b-solo', 'b-tutor', 'b-costume'];
for (const id of WAIT_BTNS) $(id).disabled = true;
// Blender'da hazırlanan modeller ve resimler inmeden kasaba kurulamaz.
try {
  await varliklariYukle();
} catch (e) {
  const b = document.createElement('button');
  b.className = 'link';
  b.textContent = '🔁 Tekrar dene';
  b.onclick = () => location.reload();
  $('conn').textContent = '😕 Kasaba yüklenemedi. ';
  $('conn').append(b);
  throw e;
}
const view = new View($('c'));
for (const id of WAIT_BTNS) $(id).disabled = false;
const sfx = new Sfx();
const isTouch = window.matchMedia('(pointer: coarse)').matches;

// ---------------- Ekranlar ----------------
const SCREENS = ['home', 'mode', 'role', 'costume', 'wait', 'join', 'round', 'match', 'pause', 'left'];
let screen = 'home';
function show(name) {
  screen = name;
  for (const s of SCREENS) $(`s-${s}`).classList.toggle('hidden', s !== name);
  $('overlay').classList.toggle('hidden', !name);
  $('overlay').classList.toggle('clear', ['round', 'match', 'pause', 'left'].includes(name));
}

let toastTimer = 0;
function toast(text, ms = 1800) {
  const el = $('toast');
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

// ---------------- Oyun durumu ----------------
const G = {
  active: false,   // bir maçın içindeyiz
  over: false,     // maç bitti, sonuç ekranı açık
  paused: false,
  role: 'thief',
  cfg: makeCfg(false),
  snap: null,
  fresh: true,
  me: { x: 0, z: 0, dir: 0, moving: false },
  op: { x: 0, z: 0, tx: 0, tz: 0, dir: 0, moving: false, alpha: 0, seen: false, info: null },
  sentX: 0,
  sentZ: 0,
  lastSend: 0,
  hist: [],        // son bir saniyede tahmin edilen konumlar (sunucuyla karşılaştırmak için)
  rtt: 60,         // sunucuya gidiş-dönüş gecikmesi (ms)
  lastPh: '',
  lastCount: -1,
  lastTl: -1,
};

// ---------------- Bağlantı ----------------
const WS_URL = window.OYUN_SUNUCU || `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`;
// İnternet sürümü (GitHub Pages) oyun sunucusu olmadan, telefondan telefona çalışır (p2p.js).
// Evde bilgisayardan açılan sürüm oyun sunucusuna bağlanır. Denemek için adrese ?p2p eklenebilir.
const P2P = window.OYUN_MOD === 'p2p' || (window.OYUN_MOD !== 'sunucu'
  && (location.hostname.endsWith('.github.io') || new URLSearchParams(location.search).has('p2p')));
let p2p = null;
let solo = null;         // tek başına oyun sürüyorsa bu telefondaki oda (solo.js)
let soloPick = false;    // "Hangi oyun?" ekranı tek başına oyun için açıldı
let ws = null;
let online = false;
let rejoining = false;
let session = null;
try { session = JSON.parse(sessionStorage.getItem('kk-oda') || 'null'); } catch { session = null; }
let urlCode = new URLSearchParams(location.search).get('oda');

function saveSession(s) {
  session = s;
  try {
    if (s) sessionStorage.setItem('kk-oda', JSON.stringify(s));
    else sessionStorage.removeItem('kk-oda');
  } catch { /* gizli sekmede saklanamayabilir */ }
}

function send(o) {
  if (solo) {
    solo.send(o);
    return;
  }
  sendNet(o);
}

// Ağdaki odaya (sunucu ya da arkadaşın telefonu) giden mesaj; tek başına oyun sürerken kullanılmaz.
function sendNet(o) {
  if (P2P) {
    if (online) p2p.send(o);
    return;
  }
  if (online && ws.readyState === 1) ws.send(JSON.stringify(o));
}

function setConn(on) {
  online = on;
  $('b-create').disabled = !on;
  $('b-join').disabled = !on;
  $('conn').textContent = on ? '✅ Kasaba hazır!' : '😴 Kasaba hazırlanıyor…';
}

const RETRY_MS = [1000, 1000, 1000, 2000, 4000, 8000, 15000];
let retries = 0;

function connect() {
  ws = new WebSocket(WS_URL);
  ws.onopen = () => {
    retries = 0;
    setConn(true);
    if (solo) return; // tek başına oyun sürüyor: ağdaki odalarla işimiz yok
    if (session) {
      rejoining = true;
      sendNet({ t: 'rejoin', code: session.code, token: session.token });
    } else if (urlCode && /^\d{4}$/.test(urlCode)) {
      sendNet({ t: 'join', code: urlCode });
      urlCode = null;
    }
  };
  ws.onclose = (e) => {
    setConn(false);
    if (solo) {
      // Tek başına oyun bağlantıdan etkilenmez.
    } else if (e.code === 4001) {
      // Aynı oyun başka bir sekmede ya da sayfada sürüyor: bu sayfa oturumu bırakır.
      backHome();
      toast('Oyun başka bir sayfada açıldı');
    } else if (session && (G.active || screen === 'wait')) {
      setPause(true, '…');
    }
    const wait = RETRY_MS[Math.min(retries++, RETRY_MS.length - 1)] + Math.random() * 300;
    setTimeout(connect, wait);
  };
  ws.onerror = () => {};
  ws.onmessage = (e) => {
    let m;
    try { m = JSON.parse(e.data); } catch { return; }
    if (!solo) handle(m); // tek başına oyun sürerken ağdan gelen gecikmiş mesajlar yok sayılır
  };
}

async function startP2P() {
  let link;
  try {
    const { P2PLink } = await import('./p2p.js?v=20270101204640');
    link = new P2PLink((m) => { if (!solo) handle(m); });
    await link.ready;
  } catch {
    setTimeout(startP2P, 3000); // bağlantı kitaplığı inemedi: biraz sonra yine dene
    return;
  }
  p2p = link;
  $('wait-hint').textContent = '📱 Arkadaşın gelene kadar bu ekranı açık tut.';
  setConn(true);
  // Oda, kuran telefonun sayfasında yaşar: o sayfa yenilendiyse oda da bitmiştir.
  if (session && session.host) saveSession(null);
  // Adreste başka bir odanın numarası varsa eski odaya dönmeyi deneme, doğrudan yenisine katıl.
  if (session && urlCode && /^\d{4}$/.test(urlCode) && urlCode !== session.code) saveSession(null);
  if (solo) return;
  if (session) {
    rejoining = true;
    sendNet({ t: 'rejoin', code: session.code, token: session.token });
  } else if (urlCode && /^\d{4}$/.test(urlCode)) {
    sendNet({ t: 'join', code: urlCode });
    urlCode = null;
  }
}

function handle(m) {
  switch (m.t) {
    case 'room':
      saveSession({ code: m.code, token: m.token, host: m.host === true });
      $('code').textContent = m.code;
      G.paused = false;
      show('wait');
      break;
    case 'joined':
      saveSession({ code: m.code, token: m.token });
      break;
    case 'rejoined':
      rejoining = false;
      break;
    case 'err':
      if (rejoining) {
        // Eski oda artık yok: ana menüye dön; adreste yeni bir oda numarası varsa ona katıl.
        rejoining = false;
        backHome();
        if (urlCode && /^\d{4}$/.test(urlCode)) {
          send({ t: 'join', code: urlCode });
          urlCode = null;
        }
      } else if (screen === 'join') {
        $('join-err').textContent = m.m === 'oda_dolu' ? 'Bu oda dolu 😕'
          : P2P ? 'Oda bulunamadı 😕 Arkadaşının ekranı açık mı?' : 'Böyle bir oda yok 😕';
        setDigits('');
      } else {
        if (G.active) endSession();
        toast('Şu an oda kurulamıyor 😕');
        show('home');
      }
      break;
    case 'start': startRound(m); break;
    case 's': onSnap(m); break;
    case 'ev': onEvent(m); break;
    case 'round_end': onRoundEnd(m); break;
    case 'match_end': onMatchEnd(m); break;
    case 'pause': setPause(m.on, m.left); break;
    case 'pg':
      G.rtt = G.rtt * 0.7 + (performance.now() - m.c) * 0.3;
      break;
    case 'tut': showTutor(m); break;
    case 'tut_end': endTutor(); break;
    case 'again_wait':
      $('m-note').textContent = '🙋 Arkadaşın tekrar oynamak istiyor!';
      break;
    case 'opp_left':
      endSession();
      show('left');
      break;
    case 'replaced': // aynı oyun başka bir sayfada sürüyor (internet sürümü)
      backHome();
      toast('Oyun başka bir sayfada açıldı');
      break;
    default: break;
  }
}

// tutOnly: yalnız öğretici oynanır ("Nasıl oynanır?"), sonra ana ekrana dönülür.
async function startSolo(easy, role, tutOnly = false) {
  const { SoloLink } = await import('./solo.js?v=20270101204640');
  if (G.active || solo || screen !== (tutOnly ? 'mode' : 'role') || !soloPick) return; // bu arada geri dönüldüyse başlatma
  // Yarım kalmış bir odaya dönüş deneniyorsa bırak: iki oyun birbirine karışmasın.
  if (session) {
    sendNet({ t: 'leave' });
    saveSession(null);
    rejoining = false;
  }
  solo = new SoloLink(handle);
  // İlk kez oynayan çocuk önce öğreticiyi görür; bitince (ya da atlayınca) seçtiği oyun başlar.
  const tut = tutOnly || !tutSeen(role);
  tutRole = tutOnly ? '' : role;
  tutNext = tut && !tutOnly ? { easy, role } : null;
  levelEasy = !!easy;
  solo.send({ t: 'solo', easy, role, tut, lv: loadLevels(levelEasy) });
}

// Kendini ayarlayan zorluk: çocuğun rol başına seviyesi bu telefonda saklanır (kolay ve normal ayrı).
let levelEasy = false; // süren tek başına oyunun kipi
function loadLevels(easy) {
  const all = store.get('kk_seviye', {});
  const v = all && typeof all === 'object' ? all[easy ? 'e' : 'n'] : null;
  return v && typeof v === 'object' ? { police: Number(v.police) || 0, thief: Number(v.thief) || 0 } : { police: 0, thief: 0 };
}
function saveLevels(easy, lv) {
  const all = store.get('kk_seviye', {});
  const o = all && typeof all === 'object' ? all : {};
  o[easy ? 'e' : 'n'] = { police: Number(lv.police) || 0, thief: Number(lv.thief) || 0 };
  store.set('kk_seviye', o);
}

// Karşı tarafın adı: arkadaş ya da bilgisayar.
const oppName = () => (solo ? 'Bilgisayar' : 'Arkadaşın');

// ---------------- Yıldızlar ve kostümler ----------------
// Maçlarda kazanılan yıldızlar bu telefonda birikir; yeterince birikince kostüm parçaları açılır.
// Parçalar yalnız görünüşü değiştirir, oyuncunun kendi karakterinde görünür.
const COSTUMES = [
  { id: 'scarf', who: 'cat', need: 5, ico: '🧣', name: 'Kırmızı fular' },
  { id: 'glasses', who: 'dog', need: 10, ico: '🕶️', name: 'Güneş gözlüğü' },
  { id: 'pirate', who: 'cat', need: 20, ico: '🏴‍☠️', name: 'Korsan şapkası' },
  { id: 'cape', who: 'dog', need: 30, ico: '🦸', name: 'Kahraman pelerini' },
  { id: 'badge', who: 'dog', need: 50, ico: '🏅', name: 'Altın rozet' },
];
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* gizli sekme: saklanmaz */ } },
};
let stars = Math.max(0, Math.floor(Number(store.get('kk_yildiz', 0)) || 0));
let costumeOff = new Set(Array.isArray(store.get('kk_kostum_kapali', [])) ? store.get('kk_kostum_kapali', []) : []);
function applyCostumes() {
  view.setCostume(COSTUMES.filter((c) => stars >= c.need && !costumeOff.has(c.id)).map((c) => c.id));
  $('star-total').textContent = `⭐ ${stars}`;
}
function renderCostumes() {
  $('c-stars').textContent = `⭐ ${stars}`;
  const list = $('c-list');
  list.textContent = '';
  for (const c of COSTUMES) {
    const open = stars >= c.need;
    const on = open && !costumeOff.has(c.id);
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `costume${on ? ' on' : ''}${open ? '' : ' locked'}`;
    for (const [cls, text] of [
      ['ico', c.ico],
      ['name', `${c.who === 'cat' ? '🐱' : '🐶'} ${c.name}`],
      ['state', open ? (on ? '✅ Takılı' : '⬜ Çıkarıldı') : `🔒 ${c.need} ⭐`],
    ]) {
      const s = document.createElement('span');
      s.className = cls;
      s.textContent = text;
      b.appendChild(s);
    }
    b.addEventListener('click', () => {
      if (!open) { sfx.play('lost', 0.5); return; }
      sfx.play('click');
      if (costumeOff.has(c.id)) costumeOff.delete(c.id);
      else costumeOff.add(c.id);
      store.set('kk_kostum_kapali', [...costumeOff]);
      applyCostumes();
      renderCostumes();
    });
    list.appendChild(b);
  }
}
// Maç sonunda kazanılan yıldızları ekler; açılan yeni parçaları döndürür.
function addStars(n) {
  const before = stars;
  stars += Math.max(0, Math.floor(n) || 0);
  store.set('kk_yildiz', stars);
  applyCostumes();
  return COSTUMES.filter((c) => before < c.need && stars >= c.need);
}
$('b-costume').addEventListener('click', () => { sfx.unlock(); sfx.play('click'); renderCostumes(); show('costume'); });
applyCostumes();

// ---------------- Öğretici bölüm ----------------
const TUT_KEY = 'kk_ogretici';
// Saklanan değer: '1' iki bölüm de görüldü, 'police' / 'thief' yalnız o bölüm görüldü.
const tutSeen = (role) => { try { const v = localStorage.getItem(TUT_KEY); return v === '1' || (!!role && v === role); } catch { return true; } };
function markTutor(role) {
  try {
    const v = localStorage.getItem(TUT_KEY);
    localStorage.setItem(TUT_KEY, !role || v === '1' || (v && v !== role) ? '1' : role);
  } catch { /* gizli sekme: her seferinde sorulur */ }
}
let tutRole = '';     // süren öğreticinin bölümü ('' ikisi birden)
let tutNext = null;   // öğreticiden sonra başlayacak gerçek oyun: { easy, role }
function showTutor(m) {
  if (!G.tut) return;
  G.tut.x = m.x === undefined ? null : m.x;
  G.tut.z = m.z === undefined ? null : m.z;
  $('tutor-ico').textContent = m.ico;
  $('tutor-txt').textContent = m.text;
  const el = $('tutor');
  el.classList.remove('hidden', 'pop');
  void el.offsetWidth; // animasyonu yeniden başlat
  el.classList.add('pop');
  sfx.play('ready');
}
function hideTutor() {
  G.tut = null;
  $('tutor').classList.add('hidden');
  $('tutor-skip').classList.add('hidden');
  document.body.classList.remove('tut');
}
function endTutor() {
  markTutor(tutRole);
  hideTutor();
  const next = tutNext;
  tutNext = null;
  if (next && solo) {
    toast('🎮 Şimdi gerçek oyun!', 1600);
    levelEasy = !!next.easy;
    solo.send({ t: 'solo', easy: next.easy, role: next.role, lv: loadLevels(levelEasy) });
  } else {
    backHome();
  }
}
$('tutor-skip').addEventListener('click', () => { sfx.play('click'); send({ t: 'skip' }); });

function endSession() {
  hideTutor();
  tutNext = null;
  if (solo) { solo.stop(); solo = null; }
  else saveSession(null);
  G.active = false;
  G.over = false;
  G.paused = false;
  G.snap = null;
  releaseAwake();
  $('hud').classList.add('hidden');
  $('mouse').classList.add('hidden');
  mouseKey = '';
  $('bigclock').classList.add('hidden');
  document.body.classList.remove('clock');
  $('intro').classList.add('hidden');
  document.body.classList.remove('in-game');
}

function backHome() {
  endSession();
  show('home');
}

function leave() {
  send({ t: 'leave' });
  backHome();
}

let pausePrev = null;
function setPause(on, left) {
  if (on) {
    $('pause-left').textContent = left ?? '';
    if (!G.paused) {
      G.paused = true;
      pausePrev = screen;
      keys.clear();
      resetStick();
      show('pause');
    }
  } else if (G.paused) {
    G.paused = false;
    show(pausePrev === 'pause' ? null : pausePrev);
  }
}

// ---------------- Tur akışı ----------------
function startRound(m) {
  G.role = m.role;
  G.cfg = makeCfg(m.easy);
  G.active = true;
  G.over = false;
  G.paused = false;
  G.fresh = true;
  G.snap = null;
  G.op.alpha = 0;
  G.op.seen = false;
  G.op.info = null;
  G.lastPh = '';
  G.lastCount = -1;
  G.hist.length = 0;
  G.sentX = G.sentZ = 99; // ilk girdiyi mutlaka yolla
  $('m-note').textContent = '';
  $('b-again').disabled = false;
  const thief = m.role === 'thief';
  $('badge').textContent = thief ? '🐱' : '🐶';
  $('act').classList.toggle('easy', m.easy);
  $('intro-ico').textContent = thief ? '🐱' : '🐶';
  $('intro-title').textContent = m.tut
    ? `🎓 Deneme: ${m.one ? (thief ? 'sen KEDİSİN!' : 'sen POLİSSİN!') : thief ? 'şimdi KEDİ ol!' : 'önce POLİS ol!'}`
    : `${m.round}. tur: ${thief ? 'Sen HIRSIZ KEDİSİN!' : 'Sen POLİS KÖPEKSİN!'}`;
  G.tut = m.tut ? { x: null, z: null } : null;
  if (m.round === 1) G.starsGiven = false; // yeni maç
  $('tutor').classList.add('hidden');
  $('tutor-skip').classList.toggle('hidden', !m.tut);
  document.body.classList.toggle('tut', !!m.tut);
  $('intro-goal').innerHTML = m.tut
    ? 'Adım adım göstereceğim. Süre işlemez, kimse kaybetmez.'
    : thief
    ? `🎁 ${G.cfg.deliverGoal} hazineyi yuvalara 🏠 taşı!<br>🧶 Köpek yaklaşınca yumak at!<br>🐭 Fare sal: sahte iz bıraksın!`
    : `🐱 Kediyi ${G.cfg.catchGoal} kez yakala!<br>🕸️ Yaklaşınca ağ at! · 🚀 Süper koş!<br>🔔 Zili çalan yuvaya koş! · 👃 Kokla!`;
  $('hud').classList.remove('hidden');
  document.body.classList.add('in-game');
  show(null);
  keepAwake();
}

function fmtTime(s) {
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function onSnap(s) {
  if (!G.active) return;
  const me = G.me;
  const op = G.op;
  if (G.fresh) {
    me.x = s.me.x;
    me.z = s.me.z;
    view.focus.x = me.x;
    view.focus.z = me.z;
    G.hist.length = 0;
  } else {
    reconcile(s);
  }
  G.fresh = false;
  G.snap = s;
  if (s.op) {
    // Yeni görünen ya da bir anda uzağa giden (yeniden doğan) rakip kaymadan yerine konur.
    if (op.alpha <= 0.03 || dist(op.x, op.z, s.op.x, s.op.z) > 3) { op.x = s.op.x; op.z = s.op.z; }
    op.tx = s.op.x;
    op.tz = s.op.z;
    op.info = s.op;
    op.seen = true;
  } else {
    op.seen = false;
  }

  // Rol kartı ve geri sayım
  const intro = $('intro');
  if (s.ph === 'intro') {
    intro.classList.remove('hidden');
    const counting = s.pt <= 3;
    $('intro-card').classList.toggle('hidden', counting);
    $('count').classList.toggle('hidden', !counting);
    if (counting) {
      const n = Math.max(1, Math.ceil(s.pt));
      if (n !== G.lastCount) {
        G.lastCount = n;
        const c = $('count');
        c.textContent = n;
        c.style.animation = 'none';
        void c.offsetWidth; // animasyonu baştan başlat
        c.style.animation = '';
        sfx.play('count');
      }
    }
  } else {
    intro.classList.add('hidden');
    if (G.lastPh === 'intro' && s.ph === 'play') {
      toast('BAŞLA! 🚀', 1200);
      sfx.play('go');
    }
  }
  G.lastPh = s.ph;

  // Süre ve puan
  const timer = $('timer');
  timer.textContent = fmtTime(s.tl);
  const low = s.ph === 'play' && s.tl <= 10;
  timer.classList.toggle('low', low);
  if (low && s.tl !== G.lastTl) sfx.play('tick');
  // Son 10 saniyede büyük saat
  const clock = $('bigclock');
  const big = low && !G.tut;
  clock.classList.toggle('hidden', !big);
  document.body.classList.toggle('clock', big);
  if (big && s.tl !== G.lastTl) {
    clock.lastElementChild.textContent = Math.max(0, Math.ceil(s.tl));
    clock.classList.remove('beat');
    void clock.offsetWidth;
    clock.classList.add('beat');
  }
  G.lastTl = s.tl;
  $('sc-d').lastElementChild.textContent = `${s.d}/${G.cfg.deliverGoal}`;
  $('sc-k').lastElementChild.textContent = `${s.k}/${G.cfg.catchGoal}`;
}

// Sunucunun bildirdiği konumu, bizim o ana ait tahminimizle karşılaştırır.
// Sunucu bizi gecikmeli gördüğü için şimdiki konumla değil, gecikme kadar önceki tahminle kıyaslanır;
// böylece düz koşuda geri çekilme, durunca kayma olmaz. Yalnız gerçek fark yumuşakça düzeltilir.
function reconcile(s) {
  const me = G.me;
  const h = G.hist;
  if (s.ph !== 'play' || s.me.sp === 0) return; // duruyorken ana döngü doğrudan sunucuya yaklaşır
  const tPast = performance.now() - Math.max(0, G.rtt - 25);
  let ref = h.length ? h[0] : me;
  for (let i = h.length - 1; i >= 0; i--) {
    if (h[i].t <= tPast) { ref = h[i]; break; }
  }
  const ex = s.me.x - ref.x;
  const ez = s.me.z - ref.z;
  const e = Math.hypot(ex, ez);
  if (e > 2.5) {
    me.x = s.me.x;
    me.z = s.me.z;
    h.length = 0;
    return;
  }
  if (e < 0.1) return;
  const cx = ex * 0.2;
  const cz = ez * 0.2;
  const p = collide(me.x + cx, me.z + cz, G.cfg.radius, G.role === 'police');
  me.x = p.x;
  me.z = p.z;
  for (const q of h) { q.x += cx; q.z += cz; }
}

function onEvent(m) {
  if (!G.active) return;
  const thief = G.role === 'thief';
  const d = m.x === undefined ? 0 : dist(G.me.x, G.me.z, m.x, m.z);
  switch (m.e) {
    case 'pick':
      if (thief) { toast('Hazine sende! Yuvaya koş! 🏠'); sfx.play('pick'); }
      else { toast('🚨 Alarm! Hazine alındı!'); sfx.play('alarm'); }
      break;
    case 'deliver': {
      if (thief) { toast('⭐ Yuvaya taşıdın!'); sfx.play('deliver'); }
      else { toast('😿 Kedi bir hazine kaçırdı!'); sfx.play('lost'); }
      const en = MAP.entrances[m.en];
      if (en && (thief || dist(G.me.x, G.me.z, en.x, en.z) <= G.cfg.viewDist)) view.burst(en.x, en.z);
      view.cheer('cat');
      break;
    }
    case 'catch':
      view.bubble('💫', m.x, m.z, 1.4);
      view.cheer('dog');
      sfx.play('catch');
      toast(thief ? '🙀 Yakalandın!' : '🎉 Yakaladın!');
      break;
    case 'sneeze':
      if (thief || d <= G.cfg.viewDist) view.bubble('HAPŞU!', m.x, m.z);
      sfx.play('sneeze', thief ? 1 : clamp(1.2 - d / 30, 0.15, 1));
      if (thief) toast('🤧 Hapşırdın!');
      break;
    case 'net':
      view.net(m.x, m.z, m.tx, m.tz);
      sfx.play('bark', thief ? 0.6 : 1);
      break;
    case 'mouse':
      sfx.play('mouse');
      toast('🐭 Fare sahte iz bırakıyor!', 1400);
      break;
    case 'mousecatch':
      view.bubble('🐭', m.x, m.z, 1.2);
      sfx.play('mouse', thief ? 0.5 : 1);
      toast(thief ? '🐭 Köpek fareyi buldu!' : '🐭 Kandın! Oyuncak fareymiş!', 1500);
      break;
    case 'yarn':
      view.yarn(m.x, m.z, m.tx, m.tz);
      sfx.play('yarn');
      toast(thief ? '🧶 Tam isabet! Kaç!' : '🧶 Yumağa dolandın!', 1500);
      break;
    case 'sniff':
      if (!thief) {
        // Kedinin yönüne doğru sırayla beliren pati izleri
        for (let i = 1; i <= 5; i++) {
          setTimeout(() => { if (G.active) view.bubble('🐾', m.x + Math.cos(m.a) * i * 2, m.z + Math.sin(m.a) * i * 2, 1.4); }, i * 140);
        }
        toast('👃 Koku şu yönde!', 1200);
      }
      sfx.play('sniff', thief ? clamp(1.1 - d / 20, 0, 0.7) : 1);
      break;
    case 'boost':
      if (!thief || d <= G.cfg.viewDist) view.bubble('💨', m.x, m.z, 0.8);
      sfx.play('boost', thief ? clamp(1.2 - d / 25, 0, 1) : 1);
      break;
    case 'bark':
      if (!thief || d <= G.cfg.viewDist) view.bubble('HAV!', m.x, m.z, 0.9);
      sfx.play('bark', thief ? clamp(1.2 - d / 25, 0, 1) : 1);
      break;
    case 'hide':
      sfx.play('hide');
      break;
    default: break;
  }
}

const REASON = { deliver: '🎁 Hazineler yuvaya taşındı', catch: '🐶 Kedi yakalandı', time: '⏰ Süre bitti' };

function starRow(label, n) {
  return `<div><span>${label}</span>${n > 0 ? '⭐'.repeat(n) : '—'}</div>`;
}

function onRoundEnd(m) {
  $('intro').classList.add('hidden');
  $('r-ico').textContent = m.youWon ? '🎉' : '😅';
  $('r-title').textContent = m.youWon ? 'Bu turu kazandın!' : solo ? 'Bu turu bilgisayar kazandı' : 'Bu turu arkadaşın kazandı';
  $('r-stars').innerHTML = starRow('Sen', m.stars) + starRow(oppName(), m.oppStars);
  $('r-next').textContent = `${REASON[m.reason] || ''} · ${m.last ? 'Sonuçlar geliyor…' : solo ? '▶️ Şimdi 2. tur!' : '🔄 Şimdi roller değişiyor!'}`;
  // Tek başına oyunda bilgisayar çocuğa göre ayarlanır.
  if (solo && m.lv) saveLevels(levelEasy, m.lv);
  $('r-level').textContent = !solo || !m.lvd ? '' : m.lvd > 0 ? '🤖 Bilgisayar bir dahaki sefere biraz daha iyi oynayacak' : '🤖 Bilgisayar bir dahaki sefere biraz daha yavaş oynayacak';
  show('round');
  sfx.play(m.youWon ? 'win' : 'lose');
}

function onMatchEnd(m) {
  G.over = true;
  $('intro').classList.add('hidden');
  $('hud').classList.add('hidden');
  $('m-ico').textContent = { win: '🏆', lose: '🥈', draw: '🤝' }[m.result];
  $('m-title').textContent = { win: 'Kazandın!', lose: `${oppName()} kazandı`, draw: 'Berabere! İkinize de kupa 🏆🏆' }[m.result];
  $('m-op-name').textContent = oppName();
  $('m-me').textContent = `${m.total} ⭐`;
  $('m-op').textContent = `${m.oppTotal} ⭐`;
  $('m-note').textContent = '';
  // Yıldızlar birikir (aynı maç iki kez sayılmasın).
  if (!G.starsGiven) {
    G.starsGiven = true;
    const fresh = addStars(m.total);
    $('m-stars').textContent = fresh.length
      ? `🎉 Yeni kostüm: ${fresh.map((c) => `${c.ico} ${c.name}`).join(', ')}!`
      : `+${m.total} ⭐ · Toplam ${stars} ⭐`;
  }
  $('b-again').disabled = false;
  releaseAwake();
  show('match');
  if (m.result !== 'lose') sfx.play('win');
}

// ---------------- Kontroller ----------------
const keys = new Set();
const touch = { id: null, sx: 0, sy: 0, x: 0, z: 0 };
const STICK_MAX = 55;
const STICK_FULL = 0.5; // çubuk bu orana gelince karakter tam hızda koşar; gerisi yalnız yön verir
const stickEl = $('stick');
const knobEl = $('knob');
const canvas = $('c');

function resetStick() {
  touch.id = null;
  touch.x = touch.z = 0;
  stickEl.classList.remove('free');
  stickEl.style.left = '';
  stickEl.style.top = '';
  knobEl.style.transform = '';
}

canvas.addEventListener('pointerdown', (e) => {
  sfx.unlock();
  if (!G.active || G.over || touch.id !== null) return;
  if (e.clientX > window.innerWidth * 0.62) return; // sağ taraf eylem düğmesine ayrıldı
  touch.id = e.pointerId;
  touch.sx = e.clientX;
  touch.sy = e.clientY;
  stickEl.classList.add('free');
  stickEl.style.left = `${e.clientX}px`;
  stickEl.style.top = `${e.clientY}px`;
  try { canvas.setPointerCapture(e.pointerId); } catch { /* bazı tarayıcılarda gerekmez */ }
});
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerId !== touch.id) return;
  let dx = e.clientX - touch.sx;
  let dy = e.clientY - touch.sy;
  const len = Math.hypot(dx, dy);
  if (len > STICK_MAX) { dx *= STICK_MAX / len; dy *= STICK_MAX / len; }
  knobEl.style.transform = `translate(${dx}px, ${dy}px)`;
  const nx = dx / STICK_MAX;
  const nz = dy / STICK_MAX;
  const mag = Math.hypot(nx, nz);
  if (mag < 0.18) { touch.x = touch.z = 0; } else {
    const f = Math.min(1, mag / STICK_FULL) / mag;
    touch.x = nx * f;
    touch.z = nz * f;
  }
});
for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  canvas.addEventListener(ev, (e) => { if (e.pointerId === touch.id) resetStick(); });
}
// Parmak oyun alanının dışında kalkarsa çubuk takılı kalmasın.
for (const ev of ['pointerup', 'pointercancel']) {
  window.addEventListener(ev, (e) => { if (e.pointerId === touch.id) resetStick(); });
}
// Ses ancak ilk dokunuştan sonra açılır (bağlantıyla ya da sayfa yenileyerek girenler için de).
window.addEventListener('pointerdown', () => sfx.unlock(), { capture: true });

// Oyuncu ekranı kilitler ya da başka uygulamaya geçerse karakteri hemen durdur ve oyunu beklet.
function stopNow(away) {
  keys.clear();
  resetStick();
  if (!G.active) {
    // Oda numarasını paylaşmak için başka uygulamaya geçen kurucu: arkadaşı o sırada katılırsa oyun onu bekler.
    if (away && isTouch && screen === 'wait') send({ t: 'away', on: true });
    return;
  }
  send({ t: 'in', x: 0, z: 0 });
  G.sentX = G.sentZ = 0;
  // Bilgisayarda arka plandaki sekme oyunu bekletmez (iki sekmeyle deneme yapılabilsin).
  // Tek başına oyun her cihazda bekler.
  if (away && (isTouch || solo)) send({ t: 'away', on: true });
}
window.addEventListener('blur', () => stopNow(false));
window.addEventListener('pagehide', () => stopNow(true));

function doAction() {
  sfx.unlock();
  if (G.active && !G.over && !G.paused) send({ t: 'act' });
}
$('act').addEventListener('pointerdown', (e) => { e.preventDefault(); doAction(); });
// İkinci düğme: polis için süper koşu, kedi için yün yumağı.
function doBoost() {
  sfx.unlock();
  if (!G.active || G.over || G.paused) return;
  if (G.role === 'police') { send({ t: 'boost' }); return; }
  const m = G.snap && G.snap.me;
  if (!m || G.snap.ph !== 'play') return;
  if (m.yr) send({ t: 'yarn' });
  else if (m.yn > 0 && !(m.yc > 0) && m.h < 0 && !m.cg) toast('🧶 Köpek yaklaşınca at!', 1100);
}
$('boost').addEventListener('pointerdown', (e) => { e.preventDefault(); doBoost(); });
// Kedinin oyuncak faresi
function doMouse() {
  sfx.unlock();
  if (G.active && !G.over && !G.paused && G.role === 'thief') send({ t: 'mouse' });
}
$('mouse').addEventListener('pointerdown', (e) => { e.preventDefault(); doMouse(); });

window.addEventListener('keydown', (e) => {
  if (screen === 'join') {
    if (/^\d$/.test(e.key)) pressDigit(e.key);
    else if (e.key === 'Backspace') setDigits(joinCode.slice(0, -1));
    return;
  }
  if (e.repeat) return;
  if (e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); doAction(); return; }
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'KeyE') { doBoost(); return; }
  if (e.code === 'KeyQ') { doMouse(); return; }
  keys.add(e.code);
});
window.addEventListener('keyup', (e) => keys.delete(e.code));

function readInput() {
  let x = 0;
  let z = 0;
  if (keys.has('ArrowLeft') || keys.has('KeyA')) x -= 1;
  if (keys.has('ArrowRight') || keys.has('KeyD')) x += 1;
  if (keys.has('ArrowUp') || keys.has('KeyW')) z -= 1;
  if (keys.has('ArrowDown') || keys.has('KeyS')) z += 1;
  if (x || z) {
    const l = Math.hypot(x, z);
    return { x: x / l, z: z / l };
  }
  return { x: touch.x, z: touch.z };
}

// ---------------- Menü düğmeleri ----------------
function goFullscreen() {
  if (!isTouch) return;
  const el = document.documentElement;
  try {
    const p = el.requestFullscreen ? el.requestFullscreen() : null;
    if (p && p.then) {
      p.then(() => window.screen.orientation?.lock?.('landscape')?.catch?.(() => {})).catch(() => {});
    }
  } catch { /* iPhone tam ekranı desteklemez; oyun yine çalışır */ }
}

let wakeLock = null;
function keepAwake() {
  try {
    if (navigator.wakeLock && !wakeLock) {
      navigator.wakeLock.request('screen').then((w) => {
        if (!G.active || G.over) { w.release(); return; } // istek sürerken maç bitmiş
        wakeLock = w;
        w.addEventListener('release', () => { if (wakeLock === w) wakeLock = null; });
      }).catch(() => {});
    }
  } catch { /* desteklenmiyorsa ekran kendi ayarıyla kapanır */ }
}
function releaseAwake() {
  try { if (wakeLock) wakeLock.release(); } catch { /* zaten bırakılmış */ }
  wakeLock = null;
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    stopNow(true);
  } else if (G.active || screen === 'wait') {
    send({ t: 'away', on: false });
    if (G.active && !G.over) keepAwake();
  }
});
window.visualViewport?.addEventListener('resize', () => view.resize());
setInterval(() => { if (G.active && !G.over) send({ t: 'pg', c: performance.now() }); }, 1000);

let joinCode = '';
function setDigits(v) {
  joinCode = v;
  [...$('digits').children].forEach((el, i) => { el.textContent = v[i] || ''; });
}
function pressDigit(d) {
  if (joinCode.length >= 4) return;
  sfx.play('click');
  $('join-err').textContent = '';
  setDigits(joinCode + d);
  if (joinCode.length === 4) {
    if (P2P) $('join-err').textContent = '⏳ Bağlanıyor…';
    send({ t: 'join', code: joinCode });
  }
}
{
  const pad = $('pad');
  for (const d of ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0']) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = d;
    b.addEventListener('click', () => pressDigit(d));
    pad.appendChild(b);
  }
  const del = document.createElement('button');
  del.type = 'button';
  del.className = 'del';
  del.textContent = '⌫';
  del.addEventListener('click', () => { sfx.play('click'); setDigits(joinCode.slice(0, -1)); });
  pad.appendChild(del);
}

$('b-create').addEventListener('click', () => { sfx.unlock(); sfx.play('click'); goFullscreen(); soloPick = false; tutPick = false; show('mode'); });
$('b-solo').addEventListener('click', () => { sfx.unlock(); sfx.play('click'); goFullscreen(); soloPick = true; tutPick = false; show('mode'); });
$('b-join').addEventListener('click', () => {
  sfx.unlock();
  sfx.play('click');
  goFullscreen();
  setDigits('');
  $('join-err').textContent = '';
  show('join');
});
const pickMode = (easy) => {
  sfx.play('click');
  if (soloPick && tutPick) startSolo(easy, '', true);
  else if (soloPick) { soloEasy = easy; show('role'); } // tek başına: önce rol seçilir
  else send({ t: 'create', easy });
};
let soloEasy = false;
let tutPick = false; // "Hangi oyun?" ekranı öğretici için açıldı
$('b-tutor').addEventListener('click', () => { sfx.unlock(); sfx.play('click'); goFullscreen(); soloPick = true; tutPick = true; show('mode'); });
for (const [id, role] of [['b-role-police', 'police'], ['b-role-thief', 'thief'], ['b-role-any', '']]) {
  $(id).addEventListener('click', () => { sfx.play('click'); startSolo(soloEasy, role); });
}
$('b-easy').addEventListener('click', () => pickMode(true));
$('b-normal').addEventListener('click', () => pickMode(false));
$('b-again').addEventListener('click', () => {
  sfx.play('click');
  $('b-again').disabled = true;
  $('m-note').textContent = solo ? '' : '⏳ Arkadaşın bekleniyor…';
  send({ t: 'again' });
});
document.querySelectorAll('[data-home]').forEach((b) => b.addEventListener('click', () => { sfx.play('click'); show('home'); }));
document.querySelectorAll('[data-leave]').forEach((b) => b.addEventListener('click', () => { sfx.play('click'); leave(); }));
document.addEventListener('contextmenu', (e) => e.preventDefault());

// ---------------- Göstergeler ----------------
let actKey = '';
function setAction(ico, txt, off) {
  const key = `${ico}|${txt}|${off}`;
  if (key === actKey) return;
  actKey = key;
  $('act-ico').textContent = ico;
  $('act-txt').textContent = txt;
  $('act').classList.toggle('off', off);
}

function nearest(list, x, z, reach, ok) {
  let best = -1;
  let bd = reach;
  list.forEach((p, i) => {
    if (ok && !ok(i)) return;
    const d = dist(x, z, p.x, p.z);
    if (d <= bd) { bd = d; best = i; }
  });
  return best;
}

// Kedi ağ menzilinde mi? (polis için: ağ atılabilir; kedi için: tehlikede)
function netReady(s) {
  if (s.ph !== 'play' || !s.op) return false;
  const t = G.role === 'police' ? s.op : s.me;
  if (t.pr || t.cg || t.h >= 0) return false;
  return dist(G.me.x, G.me.z, s.op.x, s.op.z) <= G.cfg.netRange;
}

let tiredWas = false;
let sneezeWas = false;
let bellWas = false;
let boostKey = '';
let netWas = false;
let mouseKey = '';
function updateMouse(s) {
  const show = G.role === 'thief' && s.ph === 'play';
  const m = s.me;
  const key = !show ? 'x' : s.ms ? 'run' : m.mn > 0 && m.h < 0 && !m.cg ? `n${m.mn}` : `off${m.mn}`;
  if (key === mouseKey) return;
  mouseKey = key;
  const el = $('mouse');
  el.classList.toggle('hidden', !show);
  if (!show) return;
  el.classList.toggle('run', !!s.ms);
  el.classList.toggle('off', !s.ms && key.startsWith('off'));
  $('mouse-txt').textContent = s.ms ? 'Koşuyor' : m.mn > 0 ? `× ${m.mn}` : 'Bitti';
}

function updateBoost(s) {
  updateMouse(s);
  if (G.role === 'thief') { updateYarn(s); return; }
  $('boost').classList.remove('yarn', 'go');
  const show = G.role === 'police' && s.ph === 'play';
  const m = s.me;
  const key = !show ? 'x' : m.bo > 0 ? 'on' : m.bd > 0 ? `cd${Math.ceil(m.bd)}` : 'ready';
  if (key === boostKey) return;
  boostKey = key;
  const el = $('boost');
  el.classList.toggle('hidden', !show);
  if (!show) return;
  el.classList.toggle('on', m.bo > 0);
  el.classList.toggle('off', !(m.bo > 0) && m.bd > 0);
  $('boost-ico').textContent = m.bo > 0 ? '💨' : '🚀';
  $('boost-txt').textContent = m.bo > 0 ? '' : m.bd > 0 ? `${Math.ceil(m.bd)} sn` : 'Koş!';
}

// Kedinin yumak düğmesi: köpek menzildeyse parlar; kalan yumak sayısını gösterir.
function updateYarn(s) {
  const show = s.ph === 'play';
  const m = s.me;
  const key = !show ? 'yx' : m.yr ? `yr${m.yn}` : m.yn <= 0 ? 'y0' : m.yc > 0 ? `yc${Math.ceil(m.yc)}` : `yn${m.yn}`;
  if (key === boostKey) return;
  const el = $('boost');
  if (m.yr && !boostKey.startsWith('yr')) sfx.play('ready');
  boostKey = key;
  el.classList.toggle('hidden', !show);
  if (!show) return;
  el.classList.add('yarn');
  el.classList.remove('on');
  el.classList.toggle('go', !!m.yr);
  el.classList.toggle('off', !m.yr && (m.yn <= 0 || m.yc > 0));
  $('boost-ico').textContent = '🧶';
  $('boost-txt').textContent = m.yr ? 'At!' : m.yn <= 0 ? 'Bitti' : m.yc > 0 ? `${Math.ceil(m.yc)} sn` : `× ${m.yn}`;
}

function updateAction(s) {
  const c = G.cfg;
  const m = s.me;
  updateBoost(s);
  const inNet = G.role === 'police' && netReady(s);
  $('act').classList.toggle('net', inNet);
  if (inNet && !netWas) sfx.play('ready');
  netWas = inNet;
  if (s.ph !== 'play') { setAction(G.role === 'police' ? '🐶' : '🐾', '', true); return; }
  if (G.role === 'police') {
    if (m.tg > 0) setAction('🧶', 'Dolandın!', true);
    else if (inNet) setAction('🕸️', 'Ağ at!', false);
    else if (!s.op) setAction('👃', m.sc > 0 ? `${Math.ceil(m.sc)} sn` : 'Kokla!', m.sc > 0);
    else setAction('🐶', 'Hav!', m.bc > 0);
    return;
  }
  if (m.cg) { setAction('💫', '', true); return; }
  if (m.h >= 0) { setAction('🏃', `Çık ${Math.ceil(m.ht)}`, false); return; }
  if (m.c < 0 && !c.autoPickup && nearest(MAP.treasures, G.me.x, G.me.z, c.pickReach, (i) => s.tr[i] === 0) >= 0) {
    setAction('🤲', 'Al', false);
    return;
  }
  if (nearest(MAP.hides, G.me.x, G.me.z, c.hideReach) >= 0) {
    if (m.hc > 0) setAction('🙈', `${Math.ceil(m.hc)} sn`, true);
    else setAction('🙈', 'Saklan', false);
    return;
  }
  setAction('🐾', '', true);
}

const arrowEls = [];
function arrowEl(i) {
  while (arrowEls.length <= i) {
    const el = document.createElement('div');
    el.className = 'arrow';
    el.innerHTML = '<span></span><i></i>';
    el.style.display = 'none';
    $('arrows').appendChild(el);
    arrowEls.push(el);
  }
  return arrowEls[i];
}

// Üst çubuğun (açıksa yönerge kutusunun) alt kenarı; oklar bunun altında kalır. Saniyede iki kez ölçülür.
let topEdge = 0;
let topEdgeAt = -1e9;
function hudTop() {
  const now = performance.now();
  if (now - topEdgeAt > 500) {
    topEdgeAt = now;
    topEdge = Math.max($('topbar').getBoundingClientRect().bottom, $('tutor').getBoundingClientRect().bottom);
  }
  return topEdge;
}

// Ekran dışındaki hedefi kenarda bir okla gösterir. ang verilirse yalnız yön gösterir.
function placeArrow(i, emoji, x, z, big, ang) {
  const el = arrowEl(i);
  let a = ang;
  if (a === undefined) {
    const p = view.project(x, 1, z);
    if (p.front && p.x > 50 && p.x < view.w - 50 && p.y > 70 && p.y < view.h - 50) {
      el.style.display = 'none';
      return;
    }
    a = Math.atan2(z - G.me.z, x - G.me.x);
  }
  const rx = view.w / 2 - (big ? 70 : 56);
  const ry = view.h / 2 - (big ? 80 : 70);
  el.style.display = 'flex';
  el.classList.toggle('xl', !!big);
  el.style.left = `${view.w / 2 + Math.cos(a) * rx}px`;
  // Okun ucu yukarı baktıkça daha çok yer ister.
  const reach = (big ? 42 : 32) + Math.max(0, -Math.sin(a)) * 20 + 4;
  el.style.top = `${Math.max(view.h / 2 + 12 + Math.sin(a) * ry, hudTop() + reach)}px`;
  if (el.dataset.ico !== emoji) { // her karede yeniden yazılmasın
    el.dataset.ico = emoji;
    el.firstChild.textContent = emoji;
  }
  el.lastChild.style.transform = `rotate(${a}rad)`;
}

function updateArrows(s) {
  let n = 0;
  if (s.ph === 'play' && G.tut && G.tut.x !== null) placeArrow(n++, '👉', G.tut.x, G.tut.z, true);
  if (s.ph === 'play') {
    if (G.role === 'police') {
      for (const b of s.al) {
        const bd = MAP.buildings[b];
        placeArrow(n++, '🚨', (bd.x0 + bd.x1) / 2, (bd.z0 + bd.z1) / 2, false);
      }
      if (s.hint !== null && s.hint !== undefined) placeArrow(n++, '👃', 0, 0, false, s.hint);
      if (s.na >= 0) placeArrow(n++, '🔔', MAP.entrances[s.na].x, MAP.entrances[s.na].z, true);
    } else if (s.me.c >= 0) {
      const e = nearest(MAP.entrances, G.me.x, G.me.z, 999, (i) => i !== s.en);
      if (e >= 0) placeArrow(n++, '🏠', MAP.entrances[e].x, MAP.entrances[e].z, G.cfg.easy);
    } else if (G.cfg.easy) {
      const t = nearest(MAP.treasures, G.me.x, G.me.z, 999, (i) => s.tr[i] === 0);
      if (t >= 0) placeArrow(n++, '🎁', MAP.treasures[t].x, MAP.treasures[t].z, true);
    }
  }
  for (let i = n; i < arrowEls.length; i++) arrowEls[i].style.display = 'none';
}

// ---------------- Ana döngü ----------------
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;
  const s = G.snap;
  if (!G.active || !s) {
    view.frame(dt, null);
    return;
  }
  const me = G.me;
  const op = G.op;
  const c = G.cfg;
  const canMove = !G.paused && !G.over && s.ph === 'play';
  const raw = readInput();
  const inp = canMove ? raw : { x: 0, z: 0 };

  // Kendi karakterini beklemeden hareket ettir, sonra sunucunun konumuna yumuşakça yaklaş.
  const sp = canMove ? s.me.sp : 0;
  if (sp > 0 && (inp.x || inp.z)) {
    const p = collide(me.x + inp.x * sp * dt, me.z + inp.z * sp * dt, c.radius, G.role === 'police');
    me.x = p.x;
    me.z = p.z;
    me.dir = Math.atan2(inp.x, inp.z);
    me.moving = true;
  } else {
    me.moving = false;
  }
  if (sp > 0) {
    // Hareket edebilirken sunucu düzeltmesi reconcile() içinde yapılır; burada yalnız geçmiş tutulur.
    G.hist.push({ t: now, x: me.x, z: me.z });
    if (G.hist.length > 90) G.hist.shift();
  } else {
    // Duruyorken (saklanma, yakalanma, geri sayım) doğrudan sunucudaki yere yaklaş.
    const f = Math.min(1, 14 * dt);
    me.x += (s.me.x - me.x) * f;
    me.z += (s.me.z - me.z) * f;
    G.hist.length = 0;
  }

  // Girdiyi sunucuya bildir: değişince hemen (saniyede en çok 20 kez),
  // yürürken de sunucu "telefon hâlâ burada" bilsin diye 150 ms'de bir yenile.
  const ix = Math.round(inp.x * 100) / 100;
  const iz = Math.round(inp.z * 100) / 100;
  const changed = ix !== G.sentX || iz !== G.sentZ;
  const moving = ix !== 0 || iz !== 0;
  if ((solo || online) && ((changed && now - G.lastSend >= 50) || (moving && now - G.lastSend >= 150))) {
    send({ t: 'in', x: ix, z: iz });
    G.sentX = ix;
    G.sentZ = iz;
    G.lastSend = now;
  }

  // Rakip: görünüyorsa belirir, görünmüyorsa kaybolur.
  op.alpha += ((op.seen ? 1 : 0) - op.alpha) * Math.min(1, dt * 9);
  if (op.seen) {
    const dx = op.tx - op.x;
    const dz = op.tz - op.z;
    const gap = Math.hypot(dx, dz);
    op.moving = gap > 0.08;
    if (gap > 0.05) op.dir = Math.atan2(dx, dz);
    const k = Math.min(1, dt * 12);
    op.x += dx * k;
    op.z += dz * k;
  } else {
    op.moving = false;
  }

  // Saklanan kedi hapşırmak üzere: saklandığı yer sallanır, "Ha… haa…" balonu çıkar.
  const sneezeSoon = G.role === 'thief' && s.ph === 'play' && s.me.h >= 0 && s.me.ht > 0 && s.me.ht < 1.3;
  if (sneezeSoon && !sneezeWas) view.bubble('Ha… haa…', G.me.x, G.me.z, 1.1);
  sneezeWas = sneezeSoon;
  // Yuva zili: polise haber verir.
  const bellOn = s.ph === 'play' && s.na >= 0;
  if (bellOn && !bellWas && G.role === 'police') { sfx.play('bell'); toast('🔔 Kedi yuvaya yaklaşıyor!', 1300); }
  bellWas = bellOn;
  const meChar = { x: me.x, z: me.z, dir: me.dir, moving: me.moving, alpha: 1 };
  const opChar = { x: op.x, z: op.z, dir: op.dir, moving: op.moving, alpha: op.alpha };
  let thief;
  let police;
  if (G.role === 'thief') {
    thief = { ...meChar, c: s.me.c, h: s.me.h, pr: s.me.pr, cg: s.me.cg };
    police = opChar;
  } else {
    const i = op.info || { c: -1, h: -1, pr: 0, cg: 0 };
    thief = { ...opChar, c: i.c, h: i.h, pr: i.pr, cg: i.cg, ti: i.ti ? 1 : 0 };
    const tired = !!(s.op && s.op.ti);
    if (tired && !tiredWas) { toast('😮‍💨 Kedi yoruldu! Yakala!', 1400); sfx.play('ready'); }
    tiredWas = tired;
    police = meChar;
  }
  view.frame(dt, {
    role: G.role,
    focus: me,
    thief,
    police,
    tr: s.tr,
    closed: s.en,
    foot: s.fp,
    footLife: c.footLife,
    alarms: s.al,
    net: netReady(s),
    sneeze: sneezeSoon,
    nestAl: s.ph === 'play' ? s.na : -1,
    mouse: s.ph === 'play' ? s.ms : null,
    tangled: G.role === 'police' ? s.me.tg > 0 : !!(s.op && s.op.tg),
    boost: G.role === 'police' ? s.me.bo > 0 : !!(s.op && s.op.bo),
  });
  updateAction(s);
  updateArrows(s);
}

show('home');
if (P2P) startP2P(); else connect();
requestAnimationFrame(frame);

// Sınama ve hata ayıklama için (oyunu etkilemez).
window.__oyun = { G, view, get p2p() { return p2p; }, get solo() { return solo; } };
