// Öğretici bölüm: ilk kez oynayan çocuğa adım adım gösterir. Süre işlemez, kimse kaybetmez.
// Önce polis (yürü, kediye yaklaş, ağ at), sonra kedi (hazineyi al, yuvaya taşı, saklan);
// çocuk bir rol seçtiyse yalnız o rolün bölümü oynanır.
// Oda oyuncunun kendi telefonunda çalışır; oyuncu 0 çocuk, karşı taraf yerinde durur.
import { Game } from './game.js?v=20270101204640';
import { MAP, collide, losClear } from './map.js?v=20270101204640';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const dist = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);
const free = (x, z) => { const p = collide(x, z, 0.45, true); return dist(p.x, p.z, x, z) < 0.01; };

// (x, z) çevresinde, oradan görülen boş bir nokta.
function spotNear(x, z, r) {
  for (const k of [2, 6, 0, 4, 1, 3, 5, 7]) {
    const a = (k * Math.PI) / 4;
    const px = x + Math.cos(a) * r;
    const pz = z + Math.sin(a) * r;
    if (Math.abs(px) < 25 && pz > -20 && pz < 18 && free(px, pz) && losClear(x, z, px, pz)) return { x: px, z: pz };
  }
  return { x, z: z + 3 };
}
const nearestOf = (list, x, z, ok = () => true) => {
  let best = null;
  let bd = Infinity;
  list.forEach((p, i) => {
    const d = dist(x, z, p.x, p.z);
    if (ok(i) && d < bd) { bd = d; best = p; }
  });
  return best;
};

export class TutorRoom {
  // toPlayer(mesaj): oyuncunun ekranına mesaj yollar.
  // role: 'police' ya da 'thief' ise yalnız o bölüm, başka değerde ikisi birden.
  constructor(easy, toPlayer, role = '') {
    this.only = role === 'police' || role === 'thief' ? role : '';
    this.closed = false;
    this.last = 0;
    this.toPlayer = toPlayer;
    this.game = new Game(!!easy, (i, m) => {
      if (i !== 0 || this.closed) return;
      if (m.t === 'round_end' || m.t === 'match_end') return; // öğreticide tur bitmez
      if (m.t === 'start') { m.tut = 1; if (this.only) m.one = 1; }
      toPlayer(m);
    });
    this.game.cfg.introTime = 4;
    this.part = this.only || 'police'; // iki bölüm de varsa çocuk önce polis olur
    this.game.firstThief = this.part === 'thief' ? 0 : 1;
    this.step = -1;
    this.hold = 0;
    this.from = null;
    this.spot = null;
  }

  start() {
    this.game.startMatch();
  }

  say(step, ico, text, target) {
    this.step = step;
    const m = { t: 'tut', ico, text };
    if (target) { m.x = target.x; m.z = target.z; }
    this.toPlayer(m);
  }

  finish() {
    if (this.closed) return;
    this.toPlayer({ t: 'tut_end' });
    this.closed = true;
  }

  // Oyuncudan gelen mesaj.
  msg(m) {
    if (this.closed || !m || typeof m !== 'object') return;
    const g = this.game;
    switch (m.t) {
      case 'in':
        if (isNum(m.x) && isNum(m.z)) g.input(0, m.x, m.z);
        break;
      case 'act':
        g.action(0);
        break;
      case 'mouse':
        g.mouseGo(0);
        break;
      case 'yarn':
        g.yarn(0);
        break;
      case 'boost':
        g.boost(0);
        break;
      case 'away':
        g.setPaused(m.on === true);
        break;
      case 'skip':
        this.finish();
        break;
      case 'leave':
        this.closed = true;
        break;
      case 'pg':
        if (isNum(m.c)) g.send(0, { t: 'pg', c: m.c });
        break;
      default:
        break;
    }
  }

  police(dt) {
    const g = this.game;
    const T = g.T;
    const P = g.P;
    if (this.step < 0) {
      this.from = { x: P.x, z: P.z };
      this.spot = spotNear(P.x, P.z, 9);
      this.say(0, '👆', 'Soldaki çubuğu sürükle, köpeği yürüt!');
    }
    if (this.step <= 2) {
      if (g.catches >= 1) {
        this.hold = 2.2;
        this.say(3, '🎉', 'Harika, yakaladın!');
        return;
      }
      // Kedi yerinde bekler.
      if (T.caught <= 0) { T.x = this.spot.x; T.z = this.spot.z; T.protect = 0; T.hidden = -1; }
      if (this.step === 0 && dist(P.x, P.z, this.from.x, this.from.z) > 2.5) {
        this.say(1, '🐱', 'Kediye doğru koş!', this.spot);
      } else if (this.step === 1 && g.netReady()) {
        this.say(2, '🕸️', g.cfg.netAuto > 0 ? 'Düğmeye bas ya da yanında bekle: ağ atılır!' : 'Düğme pembe oldu: bas, ağ at!');
      } else if (this.step === 2 && !g.netReady()) {
        this.say(1, '🐱', 'Kediye doğru koş!', this.spot);
      }
      return;
    }
    T.protect = Math.max(T.protect, 0.5); // öğreticide ikinci yakalama olmaz
    this.hold -= dt;
    if (this.hold > 0) return;
    if (this.step === 3) {
      this.hold = 4;
      this.say(4, '🚀', 'Koş düğmesi seni hızlandırır · 👃 Kokla kediyi bulur');
    } else if (this.only) {
      this.finish();
    } else {
      this.part = 'thief';
      this.step = -1;
      g.startRound(); // ikinci tur: roller değişir, çocuk kedi olur
    }
  }

  thief(dt) {
    const g = this.game;
    const T = g.T;
    const P = g.P;
    const c = g.cfg;
    // Polis yerinden kıpırdamaz; kedi yanına gelirse de yakalanmaz.
    if (dist(T.x, T.z, P.x, P.z) < 6) T.protect = Math.max(T.protect, 0.3);
    if (this.step < 0) {
      const t = nearestOf(MAP.treasures, T.x, T.z, (i) => g.treasures[i] === 0);
      this.say(0, '🎁', c.autoPickup ? 'Hazineye koş, dokununca alırsın!' : 'Hazineye koş, 🤲 Al düğmesine bas!', t);
    } else if (this.step === 0 && T.carrying >= 0) {
      this.say(1, '🏠', 'Şimdi hazineyi yuvaya taşı!', nearestOf(MAP.entrances, T.x, T.z, (i) => i !== g.closed));
    } else if (this.step === 1 && g.deliveries >= 1) {
      this.say(2, '🙈', 'Saklanma yerine git, Saklan düğmesine bas!', nearestOf(MAP.hides, T.x, T.z));
    } else if (this.step === 1 && T.carrying < 0) {
      this.step = -1; // hazineyi düşürdüyse baştan
    } else if (this.step === 2 && T.hidden >= 0) {
      this.hold = 4.5;
      this.say(3, '🧶', 'Köpek yaklaşırsa Yumak düğmesine bas: dolanır kalır!');
    } else if (this.step === 3) {
      this.hold -= dt;
      if (this.hold <= 0) { this.hold = 3; this.say(4, '🎉', 'Harika! Artık hazırsın!'); }
    } else if (this.step === 4) {
      this.hold -= dt;
      if (this.hold <= 0) this.finish();
    }
  }

  // Saniyede 20 kez çağrılır. now: milisaniye.
  tick(now) {
    if (this.closed) return;
    const dt = this.last ? Math.min(0.1, Math.max(0, (now - this.last) / 1000)) : 0;
    this.last = now;
    const g = this.game;
    if (g.phase === 'play' && !g.paused) {
      g.timeLeft = g.cfg.roundTime; // süre işlemez
      g.clueT = 0;                  // kendiliğinden burun ipucu çıkmasın
      if (this.part === 'police') this.police(dt);
      else this.thief(dt);
    }
    if (!this.closed) g.tick(dt);
  }
}
