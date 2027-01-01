// İnternet sürümünün bağlantısı: iki telefon birbirine doğrudan bağlanır (WebRTC, PeerJS ile).
// Ayrı bir oyun sunucusu gerekmez; oda, odayı kuran telefonda çalışır (shared/hostroom.js).
// Telefonların birbirini bulması için PeerJS'in herkese açık buluşma sunucusu kullanılır.
import { HostRoom, DEAD_MS } from '../shared/hostroom.js?v=20270101204640';

const PREFIX = 'kurabiye-kasabasi-1-'; // buluşma sunucusundaki oda adı: önek + 4 haneli numara
const HB_MS = 2000;       // "buradayım" mesajı aralığı
const JOIN_TIMEOUT = 15000;
const DIAL_WAIT = 8000;   // kurulmakta olan bağlantıya tanınan süre (yavaş mobil ağlar için)
const MAX_PENDING = 6;    // odaya henüz alınmamış bağlantı sayısı
let current = null;       // sayfadaki etkin bağlantı (pagehide için)
let hooked = false;
const GIVE_UP_S = 40;     // misafir, kurucudan bu kadar süre ses gelmezse vazgeçer
const PAUSE_S = 30;
const now = () => performance.now();

function loadPeer() {
  return new Promise((resolve, reject) => {
    if (window.Peer) { resolve(); return; }
    const s = document.createElement('script');
    s.src = 'vendor/peerjs.min.js';
    s.onload = () => (window.Peer ? resolve() : reject(new Error('peerjs')));
    s.onerror = () => { s.remove(); reject(new Error('peerjs')); };
    document.head.appendChild(s);
  });
}

function randomCode() {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return String(1000 + (a[0] % 9000));
}

export class P2PLink {
  // onMessage(mesaj): sunucudan gelmiş gibi oyuna iletilir.
  constructor(onMessage) {
    this.onMessage = onMessage;
    this.side = null;
    this.ready = loadPeer();
    current = this;
    if (!hooked) {
      hooked = true;
      // Odayı kuran sayfa kapanır ya da yenilenirse oda da biter: misafir beklemesin diye haber ver.
      window.addEventListener('pagehide', (e) => {
        if (!e.persisted && current && current.side instanceof HostSide) current.side.destroy();
      });
    }
  }

  emit(m) {
    const copy = JSON.parse(JSON.stringify(m));
    queueMicrotask(() => this.onMessage(copy));
  }

  // Oyunun sunucuya yolladığı mesajlar buraya gelir.
  send(m) {
    switch (m.t) {
      case 'create':
        this.reset();
        this.side = new HostSide(this, m.easy === true);
        break;
      case 'join':
        this.reset();
        this.side = new GuestSide(this, m.code, null);
        break;
      case 'rejoin':
        this.reset();
        this.side = new GuestSide(this, m.code, m.token);
        break;
      default:
        if (this.side) this.side.send(m);
        break;
    }
  }

  reset() {
    if (this.side) this.side.destroy();
    this.side = null;
  }
}

// ---------------- Odayı kuran telefon ----------------
class HostSide {
  constructor(link, easy) {
    this.link = link;
    this.easy = easy;
    this.conn = null;
    this.peer = null;
    this.dead = false;
    this.opened = false;
    this.tries = 0;
    this.lastHb = 0;
    this.lastBroker = 0;
    this.pending = new Set(); // odaya henüz alınmamış bağlantılar
    this.room = new HostRoom(easy, (m) => link.emit(m), (m) => this.toGuest(m), () => this.shutdown());
    this.openTimer = setTimeout(() => { if (!this.opened) this.fail(); }, JOIN_TIMEOUT);
    this.open();
  }

  fail() {
    if (this.dead) return;
    this.link.emit({ t: 'err', m: 'dolu' });
    this.room.close([]);
  }

  open() {
    this.code = randomCode();
    const peer = new window.Peer(PREFIX + this.code);
    this.peer = peer;
    peer.on('open', () => {
      if (this.dead || this.opened) return;
      this.opened = true;
      clearTimeout(this.openTimer);
      this.link.emit({ t: 'room', code: this.code, token: 'kurucu', easy: this.easy, host: true });
      this.startTicker();
    });
    peer.on('connection', (c) => this.onConn(c));
    peer.on('error', (e) => {
      if (this.dead || this.opened || peer !== this.peer) return; // açıldıktan sonraki aksaklıkları yoklama toparlar
      try { peer.destroy(); } catch { /* zaten kapalı */ }
      // Numara başkasında ise yeni numarayla dene.
      if (e && e.type === 'unavailable-id' && ++this.tries < 6) this.open();
      else this.fail();
    });
  }

  onConn(c) {
    const drop = () => { try { c.close(); } catch { /* kapanmış */ } };
    if (this.dead || this.pending.size >= MAX_PENDING) { drop(); return; }
    this.pending.add(c);
    c.rxWin = 0;
    c.rxCount = 0;
    // Odaya alınmayan bağlantı açık kalmaz.
    setTimeout(() => { if (this.pending.has(c)) drop(); }, JOIN_TIMEOUT);
    c.on('data', (m) => this.onData(c, m));
    c.on('close', () => {
      this.pending.delete(c);
      if (c === this.conn) { this.conn = null; this.room.guestLost(); }
    });
    c.on('error', () => {});
  }

  reject(c, why) {
    try { c.send({ t: 'err', m: why }); } catch { /* kapanmış */ }
    setTimeout(() => { try { c.close(); } catch { /* kapanmış */ } }, 500);
  }

  onData(c, m) {
    if (this.dead || !m || typeof m !== 'object' || typeof m.t !== 'string') return;
    const t = now();
    // Mesaj seli: her bağlantı kendi hesabına sayılır; saniyede 100'den fazlası yok sayılır.
    if (t - c.rxWin >= 1000) { c.rxWin = t; c.rxCount = 0; }
    if (++c.rxCount > (c === this.conn ? 100 : 5)) return;
    try {
      if (c !== this.conn) {
        if (m.t === 'join') {
          const r = this.room.join(t);
          if (r.err) { this.reject(c, r.err); return; }
          this.pending.delete(c);
          this.conn = c;
          c.send({ t: 'joined', code: this.code, token: r.token, easy: this.easy });
          this.room.begin();
        } else if (m.t === 'rejoin') {
          if (!this.room.rejoin(m.token, t)) { this.reject(c, 'oda_yok'); return; }
          const old = this.conn;
          this.pending.delete(c);
          this.conn = c;
          if (old) {
            // Eski sayfa neden kapandığını bilsin ki tekrar bağlanıp yenisini düşürmesin.
            try { old.send({ t: 'replaced' }); } catch { /* kapanmış */ }
            setTimeout(() => { try { old.close(); } catch { /* kapanmış */ } }, 500);
          }
          c.send({ t: 'rejoined', code: this.code });
          this.room.resume();
        }
        return;
      }
      this.room.msg(1, m, t);
    } catch (err) {
      console.error('Misafir mesajı işlenemedi:', err);
    }
  }

  toGuest(m) {
    const c = this.conn;
    if (!c || !c.open) return;
    // Bağlantı yavaşsa eskimiş durum mesajlarını biriktirme; önemli mesajlar yine gider.
    if (m.t === 's' && c.dataChannel && c.dataChannel.bufferedAmount > 65536) return;
    try { c.send(m); } catch { /* bağlantı o an kapanmış olabilir */ }
  }

  // Bu telefondaki oyuncunun mesajı.
  send(m) {
    if (this.dead) return;
    try { this.room.msg(0, m, now()); } catch (err) { console.error('Oda hatası:', err); }
  }

  startTicker() {
    const run = () => this.tick();
    // Zamanlayıcı ayrı bir işçide çalışır: sekme arka planda kalsa da oyun saniyede 20 adım atar.
    try {
      const src = URL.createObjectURL(new Blob(['setInterval(()=>postMessage(0),50)'], { type: 'text/javascript' }));
      this.worker = new Worker(src);
      URL.revokeObjectURL(src);
      this.worker.onmessage = run;
      this.worker.onerror = () => { if (!this.timer && !this.dead) this.timer = setInterval(run, 50); };
    } catch {
      this.timer = setInterval(run, 50);
    }
  }

  tick() {
    if (this.dead) return;
    const t = now();
    try {
      this.room.tick(t);
    } catch (err) {
      console.error('Oda hatası, oda kapatılıyor:', err);
      this.room.close([0, 1]);
      return;
    }
    if (this.dead) return;
    if (t - this.lastHb > HB_MS) {
      this.lastHb = t;
      this.toGuest({ t: 'hb' });
    }
    // Buluşma sunucusuyla bağlantı koptuysa yenile: kopan misafir bizi yeniden bulabilsin.
    if (t - this.lastBroker > 3000) {
      this.lastBroker = t;
      const p = this.peer;
      if (p && !p.destroyed && p.disconnected) { try { p.reconnect(); } catch { /* sonra yine denenir */ } }
    }
  }

  // Oda kapandı: zamanlayıcıyı durdur, son mesajlar gidince bağlantıyı bırak.
  shutdown() {
    if (this.dead) return;
    this.dead = true;
    clearTimeout(this.openTimer);
    if (this.worker) this.worker.terminate();
    clearInterval(this.timer);
    const peer = this.peer;
    setTimeout(() => { try { peer.destroy(); } catch { /* zaten kapalı */ } }, 500);
  }

  destroy() {
    this.room.close([1]);
  }
}

// ---------------- Odaya katılan telefon ----------------
class GuestSide {
  constructor(link, code, token) {
    this.link = link;
    this.code = code;
    this.token = token;      // doluysa: kopan oyuncu geri dönüyor
    this.joined = false;
    this.dead = false;
    this.conn = null;
    this.started = now();
    this.lastRx = 0;
    this.lastHb = 0;
    this.lastDial = 0;
    this.lostAt = 0;
    this.lostLeft = -1;
    const peer = new window.Peer();
    this.peer = peer;
    peer.on('open', () => this.dial());
    peer.on('error', (e) => {
      if (this.dead) return;
      if (!e || e.type !== 'peer-unavailable') return;
      // Böyle bir oda yok. Geri dönüşte kurucu kısa süreliğine ulaşılmaz olabilir; o zaman yeniden denenir.
      if (!this.joined && !this.token) { this.fail('oda_yok'); return; }
      const c = this.conn;
      if (c && !c.open) {
        this.conn = null;
        try { c.close(); } catch { /* kapanmış */ }
      }
    });
    this.timer = setInterval(() => this.watch(), 500);
  }

  dial() {
    if (this.dead || this.peer.destroyed) return;
    this.lastDial = now();
    if (this.peer.disconnected) { // buluşma sunucusu koptu: yenilenince 'open' olayı yeniden arar
      try { this.peer.reconnect(); } catch { /* sonra yine denenir */ }
      return;
    }
    const old = this.conn;
    const c = this.peer.connect(PREFIX + this.code, { reliable: true, serialization: 'json' });
    this.conn = c;
    if (old) { try { old.close(); } catch { /* kapanmış */ } }
    c.on('open', () => {
      if (c === this.conn && !this.dead) c.send(this.token ? { t: 'rejoin', token: this.token } : { t: 'join' });
    });
    c.on('data', (m) => { if (c === this.conn) this.onData(m); });
    c.on('close', () => { if (c === this.conn) this.conn = null; });
    c.on('error', () => {});
  }

  found() { // kurucudan yeniden ses geldi
    if (!this.lostAt) return;
    this.lostAt = 0;
    this.lostLeft = -1;
    this.link.emit({ t: 'pause', on: false });
  }

  onData(m) {
    if (this.dead || !m || typeof m !== 'object' || typeof m.t !== 'string') return;
    this.lastRx = now();
    switch (m.t) {
      case 'hb':
        if (this.joined) this.found();
        break;
      case 'joined':
        this.joined = true;
        this.token = m.token;
        this.link.emit(m);
        break;
      case 'rejoined':
        this.joined = true;
        this.found();
        this.link.emit(m);
        break;
      case 'err':
        this.fail(m.m);
        break;
      case 'replaced':
      case 'opp_left':
        this.link.emit({ t: m.t });
        this.destroy();
        break;
      default:
        if (!this.joined) break;
        this.found();
        this.link.emit(m);
        break;
    }
  }

  fail(why) {
    if (this.dead) return;
    // Maçın ortasında oda artık yoksa oyun "arkadaşın çıktı" ekranıyla düzgünce kapanır.
    if (this.joined) this.link.emit({ t: 'opp_left' });
    else this.link.emit({ t: 'err', m: why === 'oda_dolu' ? 'oda_dolu' : 'oda_yok' });
    this.destroy();
  }

  raw(m) {
    const c = this.conn;
    if (!c || !c.open) return;
    try { c.send(m); } catch { /* bağlantı o an kapanmış olabilir */ }
  }

  // Bağlantıyı yoklar: kurucudan ses kesilirse oyunu bekletir ve yeniden bağlanmayı dener.
  watch() {
    if (this.dead) return;
    const t = now();
    if (!this.joined) {
      if (t - this.started > JOIN_TIMEOUT) this.fail('oda_yok');
      else if (this.token && this.peer.open && this.dialDue(t)) this.dial();
      return;
    }
    if (t - this.lastHb > HB_MS) {
      this.lastHb = t;
      this.raw({ t: 'hb' });
    }
    const open = this.conn && this.conn.open;
    if (open && t - this.lastRx <= DEAD_MS) return;
    if (!this.lostAt) this.lostAt = t;
    const gone = (t - this.lostAt) / 1000;
    if (gone > GIVE_UP_S) {
      this.link.emit({ t: 'opp_left' });
      this.destroy();
      return;
    }
    const left = Math.max(0, Math.ceil(PAUSE_S - gone));
    if (left !== this.lostLeft) {
      this.lostLeft = left;
      this.link.emit({ t: 'pause', on: true, left });
    }
    if (this.dialDue(t)) this.dial();
  }

  // Yeniden arama zamanı geldi mi? Bağlantı yoksa çabuk; kurulmakta olana ve açık ama sessiz olana süre tanınır.
  dialDue(t) {
    const c = this.conn;
    const since = t - this.lastDial;
    if (!c) return since > 2000;
    if (!c.open) return since > DIAL_WAIT;
    return t - this.lastRx > 12000 && since > 12000;
  }

  send(m) {
    if (this.dead) return;
    this.raw(m);
    if (m.t === 'leave') this.destroy();
  }

  destroy() {
    if (this.dead) return;
    this.dead = true;
    clearInterval(this.timer);
    const peer = this.peer;
    setTimeout(() => { try { peer.destroy(); } catch { /* zaten kapalı */ } }, 500);
  }
}
