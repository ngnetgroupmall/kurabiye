// Bir odadaki maçın bütün kuralları. Kararları yalnız odayı yürüten taraf verir:
// evde oyun sunucusu, internet sürümünde odayı kuran telefon.
import { makeCfg } from './config.js?v=20270101204640';
import { MAP, collide, losClear, dist, nestFront } from './map.js?v=20270101204640';
import { getNav } from './nav.js?v=20270101204640';

const r2 = (v) => Math.round(v * 100) / 100;

export class Game {
  // send(oyuncuSırası, mesaj) : o oyuncunun telefonuna mesaj yollar
  constructor(easy, send) {
    this.cfg = makeCfg(easy);
    this.send = send;
    this.phase = 'lobby'; // lobby | intro | play | roundEnd | matchEnd
    this.paused = false;
    this.totals = [0, 0];
    this.round = 0;
    this.thiefIdx = 0;
    this.keepRoles = false; // true: ikinci turda roller değişmez (tek başına oyun)
    this.inp = [{ x: 0, z: 0 }, { x: 0, z: 0 }];
    this.inpAge = [0, 0];
    this.ready = [false, false];
    this.lastEnd = [null, null];
  }

  startMatch() {
    this.ready = [false, false];
    this.totals = [0, 0];
    this.round = 0;
    // firstThief: ilk turda hırsız olacak oyuncu (tek başına oyunda rol seçimi); yoksa kura çekilir.
    this.thiefIdx = this.firstThief === 0 || this.firstThief === 1 ? this.firstThief : (Math.random() < 0.5 ? 0 : 1);
    this.startRound();
  }

  startRound() {
    const c = this.cfg;
    this.round++;
    if (this.round === 2 && !this.keepRoles) this.thiefIdx = 1 - this.thiefIdx;
    const e = nestFront(MAP.entrances[1], 1); // güney yuvası: karakola en uzak olan
    this.T = {
      x: e.x, z: e.z, carrying: -1, hidden: -1,
      hideT: 0, hideStay: 0, hideCd: 0, protect: 0, caught: 0, footT: 0,
      yarn: c.yarnCount, yarnCd: 0, mouse: c.mouseCount,
    };
    this.mouse = null; // koşan oyuncak fare
    this.P = {
      x: MAP.policeSpawn.x, z: MAP.policeSpawn.z, barkCd: 0, boost: 0, boostCd: 0, netT: 0, sniffCd: 0,
      tangled: 0,
    };
    this.nestAl = -1; // zili çalan yuva
    this.thiefSeen = false;
    this.inp = [{ x: 0, z: 0 }, { x: 0, z: 0 }];
    this.treasures = MAP.treasures.map(() => 0); // 0 yerinde, 1 taşınıyor, 2 teslim edildi
    this.closed = -1;
    this.deliveries = 0;
    this.catches = 0;
    this.timeLeft = c.roundTime;
    this.foot = [];
    this.alarms = [];
    this.seenT = 99;
    this.visible = false;
    this.clueT = 0;
    this.hintT = 0;
    this.hintAng = 0;
    this.phase = 'intro';
    this.phaseT = c.introTime;
    this.lastEnd = [null, null];
    for (let i = 0; i < 2; i++) this.sendStart(i, false);
  }

  sendStart(i, resume) {
    this.send(i, {
      t: 'start',
      role: i === this.thiefIdx ? 'thief' : 'police',
      round: this.round,
      easy: this.cfg.easy,
      resume,
    });
  }

  // Bağlantısı kopup geri gelen oyuncuya durumu yeniden bildirir.
  resync(i) {
    if (this.phase === 'lobby') return;
    this.sendStart(i, true);
    this.send(i, this.snapshot(i)); // duraklatılmış olsa bile ekranı dolsun
    if ((this.phase === 'roundEnd' || this.phase === 'matchEnd') && this.lastEnd[i]) {
      this.send(i, this.lastEnd[i]);
    }
  }

  setPaused(on) {
    this.paused = on;
    if (on) this.clearInput(0), this.clearInput(1);
  }

  clearInput(i) {
    this.inp[i].x = 0;
    this.inp[i].z = 0;
  }

  input(i, x, z) {
    if (this.paused) return;
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    const m = Math.hypot(x, z);
    if (m > 1) { x /= m; z /= m; }
    this.inp[i].x = x;
    this.inp[i].z = z;
    this.inpAge[i] = 0;
  }

  action(i) {
    if (this.phase !== 'play' || this.paused) return;
    const c = this.cfg;
    const T = this.T;
    if (i !== this.thiefIdx) {
      const P = this.P;
      if (P.tangled > 0) return; // yumağa dolanmışken hiçbir şey yapamaz
      // Ağ: kedi görüş içinde ve yakındaysa düğme ağ atar ve yakalar; değilse köpek havlar.
      // Az önce havlamış olmak ağı engellemez (çocuk erken basmış olabilir).
      if (this.netReady()) { this.throwNet(); return; }
      // Kokla: kedi görünmüyorken düğme, kedinin yaklaşık yönünü birkaç saniye gösterir.
      if (!this.thiefSeen) {
        if (P.sniffCd > 0) return;
        P.sniffCd = c.sniffCooldown;
        const q = Math.PI / 4; // sekiz yönden biri: tam yeri değil, genel yönü verir
        this.hintAng = Math.round(Math.atan2(T.z - P.z, T.x - P.x) / q) * q;
        this.hintT = c.sniffTime;
        this.clueT = 0;
        this.event({ e: 'sniff', x: r2(P.x), z: r2(P.z), a: r2(this.hintAng) });
        return;
      }
      if (P.barkCd > 0) return;
      P.barkCd = c.barkCooldown;
      this.event({ e: 'bark', x: r2(P.x), z: r2(P.z) });
      return;
    }
    if (T.caught > 0) return;
    if (T.hidden >= 0) {
      if (T.hideStay >= c.hideMinStay) this.unhide(false);
      return;
    }
    if (T.carrying < 0) {
      const idx = this.nearTreasure(c.pickReach);
      if (idx >= 0) { this.pickup(idx); return; }
    }
    if (T.hideCd <= 0) {
      const h = this.nearHide(c.hideReach);
      if (h >= 0) {
        T.hidden = h;
        T.x = MAP.hides[h].x;
        T.z = MAP.hides[h].z;
        T.hideT = c.hideMax;
        T.hideStay = 0;
        this.send(this.thiefIdx, { t: 'ev', e: 'hide', h });
      }
    }
  }

  nearTreasure(reach) {
    let best = -1;
    let bd = reach;
    MAP.treasures.forEach((t, i) => {
      if (this.treasures[i] !== 0) return;
      const d = dist(this.T.x, this.T.z, t.x, t.z);
      if (d <= bd) { bd = d; best = i; }
    });
    return best;
  }

  nearHide(reach) {
    let best = -1;
    let bd = reach;
    MAP.hides.forEach((h, i) => {
      const d = dist(this.T.x, this.T.z, h.x, h.z);
      if (d <= bd) { bd = d; best = i; }
    });
    return best;
  }

  pickup(idx) {
    const b = MAP.treasures[idx].b;
    this.treasures[idx] = 1;
    this.T.carrying = idx;
    this.T.footT = 0;
    this.alarms = this.alarms.filter((a) => a.b !== b);
    this.alarms.push({ b, t: this.cfg.alarmTime });
    this.clueT = 0;
    this.event({ e: 'pick', i: idx, b });
  }

  unhide(sneeze) {
    const T = this.T;
    const inp = this.inp[this.thiefIdx];
    T.hidden = -1;
    T.hideCd = this.cfg.hideCooldown;
    // Çıkış yönü: oyuncu bir yöne basıyorsa o yöne, basmıyorsa güneye.
    T.x += inp.x * 0.05;
    T.z += inp.z * 0.05;
    const p = collide(T.x, T.z, this.cfg.radius, false);
    T.x = p.x;
    T.z = p.z;
    if (sneeze) this.event({ e: 'sneeze', x: r2(T.x), z: r2(T.z) });
  }

  event(msg) {
    const m = { t: 'ev', ...msg };
    this.send(0, m);
    this.send(1, m);
  }

  tick(dt) {
    if (this.paused || this.phase === 'lobby' || this.phase === 'matchEnd') return;
    if (this.phase === 'intro') {
      this.phaseT -= dt;
      if (this.phaseT <= 0) this.phase = 'play';
    } else if (this.phase === 'play') {
      this.step(dt);
    } else if (this.phase === 'roundEnd') {
      this.phaseT -= dt;
      if (this.phaseT <= 0) {
        if (this.round === 1) this.startRound();
        else this.endMatch();
      }
    }
    if (this.phase !== 'matchEnd') {
      this.send(0, this.snapshot(0));
      this.send(1, this.snapshot(1));
    }
  }

  step(dt) {
    const c = this.cfg;
    const T = this.T;
    const P = this.P;
    const ti = this.inp[this.thiefIdx];
    const pi = this.inp[1 - this.thiefIdx];

    // Girdisini yenilemeyen telefonun karakteri durur (ekran kilidi, uygulamadan çıkma).
    for (let i = 0; i < 2; i++) {
      this.inpAge[i] += dt;
      if (this.inpAge[i] > c.inputTimeout) this.clearInput(i);
    }

    this.timeLeft -= dt;
    T.hideCd = Math.max(0, T.hideCd - dt);
    T.protect = Math.max(0, T.protect - dt);
    P.barkCd = Math.max(0, P.barkCd - dt);
    P.boost = Math.max(0, P.boost - dt);
    P.boostCd = Math.max(0, P.boostCd - dt);
    P.sniffCd = Math.max(0, P.sniffCd - dt);
    P.tangled = Math.max(0, P.tangled - dt);
    T.yarnCd = Math.max(0, T.yarnCd - dt);

    // --- Hırsız ---
    if (T.caught > 0) {
      T.caught -= dt;
      if (T.caught <= 0) this.respawn();
    } else if (T.hidden >= 0) {
      T.hideT -= dt;
      T.hideStay += dt;
      if (Math.hypot(ti.x, ti.z) > 0.6 && T.hideStay >= c.hideMinStay) this.unhide(false);
      else if (T.hideT <= 0) this.unhide(true);
    } else {
      const sp = T.carrying >= 0 ? c.carrySpeed : c.thiefSpeed;
      const p = collide(T.x + ti.x * sp * dt, T.z + ti.z * sp * dt, c.radius, false);
      T.x = p.x;
      T.z = p.z;
      // Oyuncak fare koşarken kedinin kendi izi çıkmaz: iz yalnız farenin gittiği yönde görünür.
      if (T.carrying >= 0 && Math.hypot(ti.x, ti.z) > 0.2 && !this.mouse) {
        T.footT -= dt;
        if (T.footT <= 0) {
          T.footT = c.footInterval;
          this.foot.push({ x: T.x, z: T.z, age: 0 });
        }
      }
      if (c.autoPickup && T.carrying < 0) {
        const idx = this.nearTreasure(c.pickReach);
        if (idx >= 0) this.pickup(idx);
      }
      if (T.carrying >= 0) {
        for (let e = 0; e < MAP.entrances.length; e++) {
          if (e === this.closed) continue;
          const en = MAP.entrances[e];
          if (dist(T.x, T.z, en.x, en.z) <= c.deliverReach) { this.deliver(e); break; }
        }
      }
    }

    // Son teslimat turu bitirir; aynı anda gelen yakalama sayılmaz.
    if (this.deliveries >= c.deliverGoal) {
      this.endRound('thief', 'deliver');
      return;
    }

    // --- Polis --- (yumağa dolanmışsa kıpırdayamaz)
    if (P.tangled <= 0) {
      const ps = c.policeSpeed * (P.boost > 0 ? c.boostMult : 1);
      const p = collide(P.x + pi.x * ps * dt, P.z + pi.z * ps * dt, c.radius, true);
      P.x = p.x;
      P.z = p.z;
    }

    // --- Oyuncak fare: yolunda koşar, kedininkine benzeyen sahte izler bırakır ---
    const m = this.mouse;
    if (m) {
      m.t -= dt;
      let left = c.carrySpeed * dt;
      while (left > 0 && m.pi < m.path.length) {
        const p = m.path[m.pi];
        const dm = dist(m.x, m.z, p.x, p.z);
        if (dm <= left) { m.x = p.x; m.z = p.z; left -= dm; m.pi++; }
        else { m.x += ((p.x - m.x) / dm) * left; m.z += ((p.z - m.z) / dm) * left; left = 0; }
      }
      m.footT -= dt;
      if (m.footT <= 0) {
        m.footT = c.footInterval;
        this.foot.push({ x: m.x, z: m.z, age: 0 });
      }
      if (P.tangled <= 0 && dist(m.x, m.z, P.x, P.z) <= c.catchDist) {
        this.event({ e: 'mousecatch', x: r2(m.x), z: r2(m.z) }); // polis fareyi buldu
        this.mouse = null;
      } else if (m.t <= 0 || m.pi >= m.path.length) {
        this.mouse = null;
      }
    }

    // --- Ayak izleri ve alarmlar ---
    for (const f of this.foot) f.age += dt;
    this.foot = this.foot.filter((f) => f.age < c.footLife);
    for (const a of this.alarms) a.t -= dt;
    this.alarms = this.alarms.filter((a) => a.t > 0);

    // --- Yuva zili: hazine taşıyan kedi açık bir yuvaya yaklaşınca çalar ---
    this.nestAl = -1;
    if (T.carrying >= 0 && T.caught <= 0) {
      let bd = c.nestAlarm;
      MAP.entrances.forEach((en, e) => {
        if (e === this.closed) return;
        const dn = dist(T.x, T.z, en.x, en.z);
        if (dn <= bd) { bd = dn; this.nestAl = e; }
      });
    }

    // --- Görüş ---
    const d = dist(T.x, T.z, P.x, P.z);
    if (d <= c.viewDist && losClear(T.x, T.z, P.x, P.z)) this.seenT = 0;
    else this.seenT += dt;
    this.visible = this.seenT < 0.25;
    const thiefSeen = this.visible && (T.hidden < 0 || d <= c.hideDetect);
    this.thiefSeen = thiefSeen;

    // --- Polisin burnu: uzun süre ipucu yoksa genel yönü gösterir ---
    if (this.hintT > 0) {
      this.hintT -= dt;
    } else {
      if (thiefSeen || this.alarms.length > 0) this.clueT = 0;
      else this.clueT += dt;
      if (this.clueT >= c.hintAfter) {
        this.clueT = 0;
        this.hintT = c.hintTime;
        const q = Math.PI / 4;
        this.hintAng = Math.round(Math.atan2(T.z - P.z, T.x - P.x) / q) * q;
      }
    }

    // --- Kolay oyunda ağ kendiliğinden atılır: kedi bir süre menzilde kalırsa ---
    if (c.netAuto > 0) {
      P.netT = this.netReady() ? P.netT + dt : 0;
      if (P.netT >= c.netAuto) this.throwNet();
    }

    // --- Yakalama ---
    const reach = T.hidden >= 0 ? c.catchDist + 0.3 : c.catchDist;
    if (T.caught <= 0 && T.protect <= 0 && P.tangled <= 0 && d <= reach) this.catchThief();

    // --- Tur sonu ---
    if (this.catches >= c.catchGoal) this.endRound('police', 'catch');
    else if (this.timeLeft <= 0) this.endRound('police', 'time');
  }

  netReady() {
    const T = this.T;
    const P = this.P;
    return this.visible && T.hidden < 0 && T.caught <= 0 && T.protect <= 0 && P.tangled <= 0
      && Math.hypot(T.x - P.x, T.z - P.z) <= this.cfg.netRange;
  }

  // Kedinin yün yumağı: köpek görünüyor ve yakındaysa atılabilir.
  yarnReady() {
    const T = this.T;
    const P = this.P;
    return this.phase === 'play' && this.visible && T.yarn > 0 && T.yarnCd <= 0 && T.caught <= 0 && T.hidden < 0
      && P.tangled <= 0 && Math.hypot(T.x - P.x, T.z - P.z) <= this.cfg.yarnRange;
  }

  // Yumak köpeğe dolanır: köpek kısa süre yürüyemez, ağ atamaz, yakalayamaz.
  yarn(i) {
    if (this.paused || i !== this.thiefIdx || !this.yarnReady()) return;
    const T = this.T;
    const P = this.P;
    T.yarn--;
    T.yarnCd = this.cfg.yarnCooldown;
    P.tangled = this.cfg.yarnTime;
    P.boost = 0;
    P.netT = 0;
    this.event({ e: 'yarn', x: r2(T.x), z: r2(T.z), tx: r2(P.x), tz: r2(P.z) });
  }

  throwNet() {
    const T = this.T;
    const P = this.P;
    P.netT = 0;
    this.event({ e: 'net', x: r2(P.x), z: r2(P.z), tx: r2(T.x), tz: r2(T.z) });
    this.catchThief();
  }

  // Kedinin oyuncak faresi: kedinin en yakın yuvası dışındaki açık bir yuvaya doğru koşar.
  mouseGo(i) {
    if (this.phase !== 'play' || this.paused || i !== this.thiefIdx) return;
    const T = this.T;
    if (T.mouse <= 0 || this.mouse || T.caught > 0 || T.hidden >= 0) return;
    const open = MAP.entrances
      .map((e, n) => ({ e, n, d: dist(T.x, T.z, e.x, e.z) }))
      .filter((o) => o.n !== this.closed)
      .sort((a, b) => a.d - b.d);
    const pick = open.length > 1 ? open[1 + Math.floor(Math.random() * (open.length - 1))] : open[0];
    const f = nestFront(pick.e, 1);
    const path = getNav(false).path(T.x, T.z, f.x, f.z);
    if (!path || path.length < 2) return;
    T.mouse--;
    this.mouse = { x: T.x, z: T.z, t: this.cfg.mouseTime, path, pi: 0, footT: 0 };
    this.send(this.thiefIdx, { t: 'ev', e: 'mouse' });
  }

  // Polisin süper koşusu: kısa süre hızlanır, sonra bir süre kullanılamaz.
  boost(i) {
    if (this.phase !== 'play' || this.paused || i === this.thiefIdx) return;
    const P = this.P;
    if (P.boostCd > 0 || P.tangled > 0) return;
    P.boost = this.cfg.boostTime;
    P.boostCd = this.cfg.boostCooldown;
    this.event({ e: 'boost', x: r2(P.x), z: r2(P.z) });
  }

  catchThief() {
    const T = this.T;
    const dropped = T.carrying;
    if (dropped >= 0) this.treasures[dropped] = 0; // hazine binasına geri döner
    T.carrying = -1;
    T.hidden = -1;
    T.caught = this.cfg.caughtFreeze;
    this.catches++;
    this.event({ e: 'catch', x: r2(T.x), z: r2(T.z), tr: dropped });
  }

  respawn() {
    const T = this.T;
    const P = this.P;
    let best = 0;
    let bd = -1;
    MAP.entrances.forEach((e, i) => {
      const d = dist(e.x, e.z, P.x, P.z);
      if (d > bd) { bd = d; best = i; }
    });
    const f = nestFront(MAP.entrances[best], 1);
    T.x = f.x;
    T.z = f.z;
    T.caught = 0;
    T.hideCd = 0;
    T.protect = this.cfg.protectTime;
    // Yeni yeri, polis gerçekten görmedikçe belli olmasın.
    this.seenT = 99;
    this.visible = false;
  }

  deliver(e) {
    const T = this.T;
    const idx = T.carrying;
    this.treasures[idx] = 2;
    T.carrying = -1;
    this.deliveries++;
    this.closed = e; // bu giriş bir sonraki teslimata kadar kapalı
    this.event({ e: 'deliver', i: idx, en: e });
  }

  endRound(winner, reason) {
    const c = this.cfg;
    const thiefStars = this.deliveries;
    // Polis turu kazandıysa (yakalayarak ya da süreyle) yıldızı hedefe tamamlanır.
    const policeStars = winner === 'police' ? Math.max(this.catches, c.catchGoal) : this.catches;
    this.totals[this.thiefIdx] += thiefStars;
    this.totals[1 - this.thiefIdx] += policeStars;
    this.phase = 'roundEnd';
    this.phaseT = c.roundEndTime;
    this.inp = [{ x: 0, z: 0 }, { x: 0, z: 0 }];
    for (let i = 0; i < 2; i++) {
      const isThief = i === this.thiefIdx;
      this.lastEnd[i] = {
        t: 'round_end',
        round: this.round,
        winner,
        reason,
        youWon: (winner === 'thief') === isThief,
        stars: isThief ? thiefStars : policeStars,
        oppStars: isThief ? policeStars : thiefStars,
        total: this.totals[i],
        oppTotal: this.totals[1 - i],
        last: this.round === 2,
      };
      this.send(i, this.lastEnd[i]);
    }
  }

  endMatch() {
    this.phase = 'matchEnd';
    for (let i = 0; i < 2; i++) {
      const a = this.totals[i];
      const b = this.totals[1 - i];
      this.lastEnd[i] = {
        t: 'match_end',
        total: a,
        oppTotal: b,
        result: a > b ? 'win' : a < b ? 'lose' : 'draw',
      };
      this.send(i, this.lastEnd[i]);
    }
  }

  // Yeni maç, iki oyuncu da "Tekrar Oyna" deyince başlar.
  again(i) {
    if (this.phase !== 'matchEnd' || this.paused) return;
    this.ready[i] = true;
    if (this.ready[0] && this.ready[1]) this.startMatch();
    else this.send(1 - i, { t: 'again_wait' });
  }

  snapshot(i) {
    const c = this.cfg;
    const T = this.T;
    const P = this.P;
    const isThief = i === this.thiefIdx;
    const playing = this.phase === 'play';
    const d = dist(T.x, T.z, P.x, P.z);
    const s = {
      t: 's',
      ph: this.phase,
      pt: r2(Math.max(0, this.phaseT)),
      tl: Math.max(0, Math.ceil(this.timeLeft)),
      tr: this.treasures,
      en: this.closed,
      d: this.deliveries,
      k: this.catches,
      fp: this.foot.map((f) => [r2(f.x), r2(f.z), r2(f.age)]),
      al: this.alarms.map((a) => a.b),
      na: playing ? this.nestAl : -1,
    };
    const thiefInfo = {
      x: r2(T.x), z: r2(T.z),
      c: T.carrying, h: T.hidden,
      pr: T.protect > 0 ? 1 : 0,
      cg: T.caught > 0 ? 1 : 0,
    };
    if (isThief) {
      let sp = 0;
      if (playing && T.caught <= 0 && T.hidden < 0) sp = T.carrying >= 0 ? c.carrySpeed : c.thiefSpeed;
      s.me = {
        ...thiefInfo, sp, ht: r2(Math.max(0, T.hideT)), hc: r2(T.hideCd),
        yn: T.yarn, yc: r2(T.yarnCd), yr: playing && this.yarnReady() ? 1 : 0, mn: T.mouse,
      };
      // Oyun başlamadan önce iki taraf da birbirini görür; oyunda yalnız görüş varsa.
      s.op = !playing || this.visible
        ? { x: r2(P.x), z: r2(P.z), bo: P.boost > 0 ? 1 : 0, tg: P.tangled > 0 ? 1 : 0 }
        : null;
    } else {
      s.me = {
        x: r2(P.x), z: r2(P.z),
        sp: playing && P.tangled <= 0 ? c.policeSpeed * (P.boost > 0 ? c.boostMult : 1) : 0,
        bc: r2(P.barkCd), bo: r2(P.boost), bd: r2(P.boostCd), sc: r2(P.sniffCd), tg: r2(P.tangled),
      };
      const seen = this.visible && (T.hidden < 0 || d <= c.hideDetect);
      s.op = !playing || seen || T.caught > 0 ? thiefInfo : null;
      s.hint = this.hintT > 0 ? r2(this.hintAng) : null;
    }
    // Oyuncak fare: kedi hep görür; polis yalnız görüş alanındaysa.
    const mo = this.mouse;
    s.ms = mo && playing && (isThief || (dist(mo.x, mo.z, P.x, P.z) <= c.viewDist && losClear(mo.x, mo.z, P.x, P.z)))
      ? [r2(mo.x), r2(mo.z)] : null;
    return s;
  }
}
