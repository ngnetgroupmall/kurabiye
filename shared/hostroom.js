// İnternet sürümünde oda, odayı kuran telefonda yaşar: bu sınıf sunucudaki oda mantığının
// tek odalık karşılığıdır. Oyuncu 0 odayı kuran, oyuncu 1 misafirdir.
import { Game } from './game.js?v=20270101204640';

export const DEAD_MS = 6000; // misafirden bu kadar süre ses gelmezse kopmuş sayılır

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

function newToken() {
  const a = new Uint8Array(8);
  globalThis.crypto.getRandomValues(a);
  return [...a].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export class HostRoom {
  // toHost(mesaj), toGuest(mesaj): oyunculara mesaj yollar. onClose(): oda kapandı.
  constructor(easy, toHost, toGuest, onClose) {
    this.out = [toHost, toGuest];
    this.onClose = onClose;
    this.players = [{ connected: true, away: false }, null];
    this.token = null;
    this.pauseT = 0;
    this.closed = false;
    this.guestSeen = 0;
    this.last = 0;
    this.game = new Game(!!easy, (i, m) => this.send(i, m));
  }

  send(i, m) {
    if (!this.closed) this.out[i](m);
  }

  // Misafir katılmak istiyor: { token } ya da { err } döner.
  join(now) {
    if (this.closed || this.players[1] || this.game.phase !== 'lobby') return { err: 'oda_dolu' };
    this.players[1] = { connected: true, away: false };
    this.token = newToken();
    this.guestSeen = now;
    return { token: this.token };
  }

  // Misafire "katıldın" mesajı gittikten sonra maçı başlatır.
  begin() {
    this.game.startMatch();
    this.refreshPresence(); // kurucu o an başka uygulamadaysa oyun onu bekler
  }

  // Bağlantısı kopan misafir anahtarıyla geri dönüyor.
  rejoin(token, now) {
    const p = this.players[1];
    if (this.closed || !p || typeof token !== 'string' || token !== this.token) return false;
    p.connected = true;
    p.away = false;
    this.guestSeen = now;
    return true;
  }

  // Misafire "geri döndün" mesajı gittikten sonra ekranını doldurur.
  resume() {
    this.game.resync(1);
    this.refreshPresence();
  }

  guestLost() {
    const p = this.players[1];
    if (this.closed || !p || !p.connected) return;
    p.connected = false;
    this.game.clearInput(1);
    this.refreshPresence();
  }

  // Bir oyuncudan gelen mesaj.
  msg(i, m, now) {
    const p = this.players[i];
    if (this.closed || !p || !m || typeof m !== 'object') return;
    if (i === 1) {
      this.guestSeen = now;
      if (!p.connected) { // sessiz kalıp geri gelen misafir
        p.connected = true;
        this.resume();
      }
    }
    switch (m.t) {
      case 'in':
        if (isNum(m.x) && isNum(m.z)) this.game.input(i, m.x, m.z);
        break;
      case 'act':
        this.game.action(i);
        break;
      case 'mouse':
        this.game.mouseGo(i);
        break;
      case 'yarn':
        this.game.yarn(i);
        break;
      case 'boost':
        this.game.boost(i);
        break;
      case 'away': // telefon başka uygulamaya geçti ya da geri döndü
        p.away = m.on === true;
        if (p.away) this.game.clearInput(i);
        this.refreshPresence();
        break;
      case 'again':
        this.game.again(i);
        break;
      case 'leave':
        this.close(i === 0 ? [1] : [0]);
        break;
      case 'pg': // gecikme ölçümü
        if (isNum(m.c)) this.send(i, { t: 'pg', c: m.c });
        break;
      default:
        break;
    }
  }

  // Oyunculardan biri yoksa oyunu bekletir; ikisi de buradaysa sürdürür.
  refreshPresence() {
    const g = this.game;
    if (this.closed || g.phase === 'lobby') return;
    if (this.players.every((p) => p && p.connected && !p.away)) {
      if (g.paused) {
        g.setPaused(false);
        this.send(0, { t: 'pause', on: false });
        this.send(1, { t: 'pause', on: false });
      }
      return;
    }
    if (!g.paused) {
      g.setPaused(true);
      this.pauseT = g.cfg.pauseMax;
    }
    const left = Math.ceil(this.pauseT);
    this.send(0, { t: 'pause', on: true, left });
    this.send(1, { t: 'pause', on: true, left });
  }

  // Odayı kapatır; notify içindeki oyunculara "arkadaşın çıktı" der.
  close(notify) {
    if (this.closed) return;
    for (const i of notify) this.out[i]({ t: 'opp_left' });
    this.closed = true;
    this.onClose();
  }

  // Saniyede 20 kez çağrılır. now: milisaniye.
  tick(now) {
    if (this.closed) return;
    const real = this.last ? Math.max(0, (now - this.last) / 1000) : 0;
    this.last = now;
    const g = this.game;
    const p = this.players[1];
    if (p && p.connected && now - this.guestSeen > DEAD_MS) this.guestLost();
    if (g.phase === 'lobby') return;
    if (g.paused) {
      // Bekleme süresi gerçek zamanla azalır: kurucunun telefonu uyuyup uyandıysa da doğru sayar.
      const before = Math.ceil(this.pauseT);
      this.pauseT -= real;
      if (this.pauseT <= 0) { this.close([0, 1]); return; }
      const left = Math.ceil(this.pauseT);
      if (left !== before) {
        this.send(0, { t: 'pause', on: true, left });
        this.send(1, { t: 'pause', on: true, left });
      }
      return;
    }
    if (g.phase === 'matchEnd') return;
    g.tick(Math.min(0.1, real));
  }
}
