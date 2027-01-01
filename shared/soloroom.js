// Tek başına oyun: oda oyuncunun kendi telefonunda çalışır, karşı tarafı bilgisayar oynar.
// Oyuncu 0 insan, oyuncu 1 bilgisayardır. İnternet bağlantısı gerekmez.
import { Game } from './game.js?v=20270101204640';
import { Bot, warmNav } from './bot.js?v=20270101204640';
import { levelCfg, nextLevel, clampLevel } from './config.js?v=20270101204640';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

export class SoloRoom {
  // toPlayer(mesaj): oyuncunun ekranına mesaj yollar.
  // role: oyuncunun rolü ('police', 'thief'); başka değer maç başında kura demektir. Rol iki turda da aynı kalır.
  // levels: çocuğun rol başına seviyesi { police, thief } (kendini ayarlayan zorluk); verilmezse 0.
  constructor(easy, toPlayer, rng = Math.random, role = '', levels = null) {
    this.closed = false;
    this.last = 0;
    const lv = levels && typeof levels === 'object' ? levels : {};
    this.levels = { police: clampLevel(lv.police), thief: clampLevel(lv.thief) };
    this.game = new Game(!!easy, (i, m) => {
      if (i !== 0 || this.closed) return;
      // Tur başında bilgisayarın gücü, çocuğun o roldeki seviyesine göre ayarlanır.
      if (m.t === 'start' && !m.resume) {
        Object.assign(this.game.cfg, this.base, levelCfg(this.base, m.role, this.levels[m.role]));
      }
      // Tur sonunda seviye güncellenir: kazandıysa biraz zorlaşır, kaybettiyse kolaylaşır.
      if (m.t === 'round_end') {
        const r = this.game.thiefIdx === 0 ? 'thief' : 'police';
        const old = this.levels[r];
        this.levels[r] = nextLevel(old, m.youWon);
        m.lv = { ...this.levels };
        m.lvd = Math.sign(this.levels[r] - old);
      }
      // Bilgisayar kedisi yorgunsa polis oynayan çocuk bunu görsün (ter damlaları).
      if (m.t === 's' && m.op && this.bot && this.game.thiefIdx === 1 && this.bot.tiredT > 0) m.op.ti = 1;
      toPlayer(m);
    });
    this.base = { ...this.game.cfg };
    this.game.firstThief = role === 'thief' ? 0 : role === 'police' ? 1 : -1;
    this.game.keepRoles = true;
    this.bot = new Bot(this.game, 1, rng);
    warmNav(); // yol haritası rol kartı ekrandayken hazırlansın, oyun sırasında takılma olmasın
  }

  start() {
    this.game.startMatch();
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
      case 'away': // telefon başka uygulamaya geçti: oyun oyuncu dönene kadar bekler
        g.setPaused(m.on === true);
        break;
      case 'again': // bilgisayar her zaman hazırdır
        if (g.phase === 'matchEnd') { g.ready[1] = true; g.again(0); }
        break;
      case 'leave':
        this.closed = true;
        break;
      case 'pg':
        if (isNum(m.c) && !this.closed) g.send(0, { t: 'pg', c: m.c });
        break;
      default:
        break;
    }
  }

  // Saniyede 20 kez çağrılır. now: milisaniye.
  tick(now) {
    if (this.closed) return;
    const dt = this.last ? Math.min(0.1, Math.max(0, (now - this.last) / 1000)) : 0;
    this.last = now;
    this.bot.think(dt);
    this.game.tick(dt);
  }
}
