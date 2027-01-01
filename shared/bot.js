// Bilgisayar oyuncusu: tek başına oynanan oyunda karşı tarafı oynar (hem polis hem hırsız olabilir).
// Yalnız bir oyuncunun ekranında göreceği bilgiyi kullanır (game.snapshot): duvarın arkasını görmez.
import { MAP, dist, nestFront } from './map.js?v=20270101204640';
import { getNav } from './nav.js?v=20270101204640';

// Yol haritalarını önceden hazırlar (oyun başlarken, rol kartı ekrandayken çağrılır).
export function warmNav() {
  getNav(true);
}

// Polisin dolaştığı yerler (hazinelere ek olarak) ve hırsızın kaçarken seçtiği uzak noktalar.
const PATROL = [...MAP.entrances.map((e) => nestFront(e, 3.5)), { x: 0, z: -8 }];
const FLEE = [
  { x: -26, z: -20 }, { x: 26, z: -20 }, { x: -24, z: 19 }, { x: 24, z: 19 },
  { x: -26, z: -3 }, { x: 26, z: -3 }, { x: -10, z: -10 }, { x: 10, z: -10 }, { x: 0, z: 15 },
  // Dar sokakların iki ağzı: kedi içinden geçer, polis dolaşmak zorunda kalır.
  { x: -18.3, z: -1.5 }, { x: -18.3, z: 8.5 }, { x: 18.3, z: -1.5 }, { x: 18.3, z: 8.5 },
];
const ALLEY_FROM = 9; // FLEE içinde dar sokak ağızlarının başladığı sıra
const inRect = (r, x, z) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;

export class Bot {
  // game: oyun, idx: bilgisayarın oyuncu sırası, rng: rastgele sayı üreteci (sınamalar için değiştirilebilir)
  constructor(game, idx, rng = Math.random) {
    this.game = game;
    this.idx = idx;
    this.rng = rng;
    this.round = -1;
    this.reset();
  }

  reset() {
    this.path = null;
    this.pi = 0;
    this.pathT = { x: 0, z: 0 };
    this.repathT = 0;
    this.stuckT = 0;
    this.stuckAt = null;
    this.jitterT = 0;
    this.jitter = { x: 0, z: 0 };
    // Polis
    this.seenFor = 0;
    this.last = null;      // hırsızın son görüldüğü yer
    this.clue = null;      // alarm, ayak izi ya da burun ipucu
    this.patrol = null;
    this.rest = 0;
    this.checkHide = -1;
    this.netT = 0;         // kedinin ağ menzilinde kaldığı süre
    // Hırsız
    this.pol = null;       // polisin son görüldüğü yer
    this.goalTr = -1;
    this.goalEn = -1;
    this.wait = this.game.cfg.botStartWait;
    this.carried = -1;
    this.yarns = 0;        // bu turda attığı yumak
    this.mice = 0;         // bu turda saldığı oyuncak fare
    this.fleeT = 0;
    this.fleeTo = null;
    this.hideGoal = -1;
    this.lastD = 0;
    this.actT = 0;
    this.planT = 0;
    this.approach = 0;
    this.stamina = this.game.cfg.botStamina; // kovalanırken azalır
    this.tiredT = 0;                         // yorulunca bu süre boyunca yavaş koşar
  }

  // Kaçış yeri: polisin yürüyerek en geç, hırsızın en erken varacağı nokta.
  pickFlee(me, pol) {
    const mine = getNav(false).flood(me.x, me.z);
    const dMe = FLEE.map((p) => mine.at(p.x, p.z));
    const theirs = getNav(true).flood(pol.x, pol.z);
    let best = FLEE[0];
    let bs = -Infinity;
    const alley = this.rng() < this.game.cfg.botAlley; // dar sokağa her seferinde kaçmaz
    FLEE.forEach((p, i) => {
      if (i >= ALLEY_FROM && !alley) return;
      const dp = theirs.at(p.x, p.z);
      if (dMe[i] === Infinity || dMe[i] < 3) return;
      const sc = Math.min(dp, 60) * 1.25 - dMe[i] + this.rng() * 3;
      if (sc > bs) { bs = sc; best = p; }
    });
    return best;
  }

  // Her oyun adımından önce çağrılır.
  think(dt) {
    const g = this.game;
    if (g.round !== this.round) { this.round = g.round; this.reset(); }
    if (g.phase !== 'play' || g.paused) return;
    const s = g.snapshot(this.idx);
    const isPolice = this.idx !== g.thiefIdx;
    const mv = isPolice ? this.police(s, dt) : this.thief(s, dt);
    if (mv.x === 0 && mv.z === 0) this.stuckAt = null; // bilerek duruyor: takılma sayılmaz
    const k = isPolice ? g.cfg.botPolice : g.cfg.botThief * (this.tiredT > 0 ? g.cfg.botTiredSpeed : 1);
    g.input(this.idx, mv.x * k, mv.z * k);
  }

  // ---------------- Yürüme ----------------
  // Hedefe doğru birim yön döndürür (vardıysa sıfır).
  goTo(me, tx, tz, isPolice, dt, arrive = 0.5, cost = null) {
    const nav = getNav(isPolice);
    const d = dist(me.x, me.z, tx, tz);
    if (d <= arrive) { this.path = null; this.stuckAt = null; return { x: 0, z: 0 }; }

    // Takılma: bir saniyede neredeyse hiç ilerlemediyse kısa süre yana kaç, sonra yolu yeniden ara.
    this.stuckT += dt;
    if (!this.stuckAt) { this.stuckAt = { x: me.x, z: me.z }; this.stuckT = 0; }
    if (this.stuckT >= 1) {
      if (dist(me.x, me.z, this.stuckAt.x, this.stuckAt.z) < 0.25) {
        const a = this.rng() * Math.PI * 2;
        this.jitter = { x: Math.cos(a), z: Math.sin(a) };
        this.jitterT = 0.5;
        this.path = null;
      }
      this.stuckAt = { x: me.x, z: me.z };
      this.stuckT = 0;
    }
    if (this.jitterT > 0) { this.jitterT -= dt; return this.jitter; }

    this.repathT -= dt;
    if (!this.path || this.repathT <= 0 || dist(tx, tz, this.pathT.x, this.pathT.z) > 1.5) {
      this.path = nav.path(me.x, me.z, tx, tz, cost);
      this.pi = 0;
      this.pathT = { x: tx, z: tz };
      this.repathT = 0.4;
    }
    let ax = tx;
    let az = tz;
    const p = this.path;
    if (p && p.length) {
      // Yol üzerinde düz gidilebilen en uzak noktayı hedefle.
      const end = Math.min(p.length - 1, this.pi + 30);
      for (let n = end; n > this.pi; n--) {
        if (nav.clear(me.x, me.z, p[n].x, p[n].z)) { this.pi = n; break; }
      }
      while (this.pi < p.length - 1 && dist(me.x, me.z, p[this.pi].x, p[this.pi].z) < 0.35) this.pi++;
      const last = this.pi >= p.length - 1 && dist(me.x, me.z, p[p.length - 1].x, p[p.length - 1].z) < 0.6;
      if (!last) { ax = p[this.pi].x; az = p[this.pi].z; }
    }
    const m = Math.hypot(ax - me.x, az - me.z);
    if (m < 1e-6) return { x: 0, z: 0 };
    return { x: (ax - me.x) / m, z: (az - me.z) / m };
  }

  // ---------------- Polis ----------------
  police(s, dt) {
    const g = this.game;
    const c = g.cfg;
    const me = s.me;
    const stop = { x: 0, z: 0 };

    if (me.tg > 0) return stop; // yumağa dolandı

    if (s.op && s.op.cg) { // yakaladı: biraz dinlenir, hırsız uzaklaşsın
      this.rest = c.botRest;
      this.last = null;
      this.clue = null;
      this.checkHide = -1;
      this.seenFor = 0;
      return stop;
    }
    if (this.rest > 0) { this.rest -= dt; return stop; }

    // Yeni doğan hırsız korumalıdır: peşine düşmez, uzaktaki bir devriye noktasına yürür (hırsıza nefes payı).
    if (s.op && s.op.pr) {
      this.seenFor = 0;
      this.last = null;
      this.clue = null;
      if (!this.patrol || dist(s.op.x, s.op.z, this.patrol.x, this.patrol.z) < 14) {
        const far = MAP.treasures.filter((t) => dist(s.op.x, s.op.z, t.x, t.z) > 18);
        const t = far.length ? far[Math.floor(this.rng() * far.length)] : MAP.treasures[0];
        this.patrol = { x: t.x, z: t.z + 1.5 };
      }
      return this.goTo(me, this.patrol.x, this.patrol.z, true, dt, 1.5);
    }

    const seen = !!s.op;
    const noticed = seen && this.seenFor + dt >= c.botReact; // fark etmesi kısa bir an sürer
    if (seen) {
      this.seenFor += dt;
      if (noticed) {
        this.last = { x: s.op.x, z: s.op.z, t: 0 };
        this.checkHide = -1;
      }
    } else {
      if (this.seenFor >= c.botReact && this.last) {
        // Gözden kayboldu: yakınında saklanma yeri varsa bakmaya gidip gitmeyeceğine bir kez karar verir.
        let h = -1;
        let bd = 3;
        MAP.hides.forEach((hd, i) => {
          const d = dist(hd.x, hd.z, this.last.x, this.last.z);
          if (d < bd) { bd = d; h = i; }
        });
        if (h >= 0) {
          if (this.rng() < c.botHideCheck) this.checkHide = h;
          else this.last = null; // fark etmedi, başka yere bakar
        }
      }
      this.seenFor = 0;
      if (this.last) this.last.t += dt;
    }

    // 1) Görüyor ve fark etti: kovalar.
    if (noticed) {
      let tx = s.op.x;
      let tz = s.op.z;
      // Hırsız dar sokaktaysa giremez: sokağın hırsıza yakın ağzında bekler.
      for (const a of MAP.catOnly) {
        if (inRect(a, tx, tz)) {
          tx = (a.x0 + a.x1) / 2;
          tz = tz - a.z0 < a.z1 - tz ? a.z0 - 0.5 : a.z1 + 0.5; // ağza iyice sokulur: ağızda oyalanan kedi yakalanır
        }
      }
      const d = dist(me.x, me.z, s.op.x, s.op.z);
      // Ağ: kedi bir süre menzilde kalırsa atar. Süper koşu: orta uzaklıkta arada bir kullanır.
      this.netT = g.netReady() ? this.netT + dt : 0;
      if (c.botNet > 0 && this.netT >= c.botNet) { this.netT = 0; g.action(this.idx); }
      else if (d > c.netRange + 1 && d < 14 && me.bd === 0 && this.rng() < dt * c.botBoost) g.boost(this.idx);
      else if (d < 7 && me.bc === 0 && !g.netReady() && this.rng() < dt * 0.5) g.action(this.idx); // arada havlar
      return this.goTo(me, tx, tz, true, dt, 0.2);
    }

    // 2) Az önce gördüğü yere (ve yakınındaki saklanma yerine) bakar.
    if (this.checkHide >= 0) {
      const h = MAP.hides[this.checkHide];
      if (dist(me.x, me.z, h.x, h.z) <= 1.25 || (this.last && this.last.t > 8)) {
        this.checkHide = -1;
        this.last = null;
      } else {
        return this.goTo(me, h.x, h.z, true, dt, 1.2);
      }
    }
    if (this.last) {
      if (this.last.t > 5 || dist(me.x, me.z, this.last.x, this.last.z) < 1.2) this.last = null;
      else return this.goTo(me, this.last.x, this.last.z, true, dt, 1);
    }

    // 3) İpuçları: yuva zili, taze ayak izi, alarm, burun.
    if (s.na >= 0) {
      const f = nestFront(MAP.entrances[s.na], 1.5);
      this.clue = { x: f.x, z: f.z, t: 0 };
      if (me.bd === 0 && !c.easy && dist(me.x, me.z, f.x, f.z) < 20) g.boost(this.idx);
    } else if (s.fp.length) {
      let best = s.fp[0];
      for (const f of s.fp) if (f[2] < best[2]) best = f;
      this.clue = { x: best[0], z: best[1], t: 0 };
    } else if (s.al.length) {
      // Alarm çalan binanın hazinesi ile yuva arasına doğru koşar.
      let tr = null;
      let bd = Infinity;
      for (const t of MAP.treasures) {
        if (t.b !== s.al[0]) continue;
        const d = dist(me.x, me.z, t.x, t.z);
        if (d < bd) { bd = d; tr = t; }
      }
      if (tr) {
        // Hazineye en yakın açık yuvaya doğru bir miktar ilerler.
        let nest = null;
        let nd = Infinity;
        MAP.entrances.forEach((e, i) => {
          const d = dist(tr.x, tr.z, e.x, e.z);
          if (i !== s.en && d < nd) { nd = d; nest = e; }
        });
        const k = c.easy || !nest ? 0 : 0.35;
        this.clue = { x: tr.x + ((nest ? nest.x : tr.x) - tr.x) * k, z: tr.z + ((nest ? nest.z : tr.z) - tr.z) * k, t: 0 };
      }
    } else if (s.hint !== null && s.hint !== undefined) {
      const x = Math.max(-26, Math.min(26, me.x + Math.cos(s.hint) * 12));
      const z = Math.max(-20, Math.min(19, me.z + Math.sin(s.hint) * 12));
      if (!this.clue || this.clue.t > 2) this.clue = { x, z, t: 0 };
    }
    if (this.clue) {
      this.clue.t += dt;
      if (this.clue.t > 7 || dist(me.x, me.z, this.clue.x, this.clue.z) < 1.5) this.clue = null;
      else return this.goTo(me, this.clue.x, this.clue.z, true, dt, 1.2);
    }

    // 4) Devriye: yerinde duran hazineler ve yuvanın önü.
    if (!this.patrol || dist(me.x, me.z, this.patrol.x, this.patrol.z) < 2.5) {
      const spots = PATROL.slice();
      MAP.treasures.forEach((t, i) => { if (s.tr[i] === 0) spots.push({ x: t.x, z: t.z + 1.5 }); });
      const far = spots.filter((p) => dist(me.x, me.z, p.x, p.z) > 6);
      const list = far.length ? far : spots;
      this.patrol = list[Math.floor(this.rng() * list.length)];
    }
    return this.goTo(me, this.patrol.x, this.patrol.z, true, dt, 1.5);
  }

  // ---------------- Hırsız ----------------
  thief(s, dt) {
    const g = this.game;
    const c = g.cfg;
    const me = s.me;
    const stop = { x: 0, z: 0 };
    this.actT = Math.max(0, this.actT - dt);

    if (me.cg) { // yakalandı: plan baştan
      this.stamina = c.botStamina;
      this.tiredT = 0;
      this.goalTr = -1;
      this.goalEn = -1;
      this.fleeT = 0;
      this.hideGoal = -1;
      this.pol = null;
      this.wait = 0.4;
      return stop;
    }
    if (s.d !== this.lastD) { // teslim etti: kısa bir nefes
      this.lastD = s.d;
      this.goalEn = -1;
      this.wait = c.botWait;
    }
    if (me.c !== this.carried) { // hazineyi yeni aldı: etrafına bakınır
      if (me.c >= 0) this.wait = c.botPickWait;
      this.carried = me.c;
    }

    // Polis üstüne mi geliyor? (yerinde bekleyen polisten kaçmaz, etrafından dolaşır)
    let coming = false;
    if (s.op) {
      const prev = this.pol;
      if (prev && prev.t === 0 && dt > 0) {
        const m = dist(me.x, me.z, s.op.x, s.op.z) || 1;
        const v = ((s.op.x - prev.x) * (me.x - s.op.x) + (s.op.z - prev.z) * (me.z - s.op.z)) / (m * dt);
        this.approach = this.approach * 0.8 + v * 0.2;
      }
      coming = this.approach > 1.5;
      this.pol = { x: s.op.x, z: s.op.z, t: 0 };
    } else if (this.pol) {
      this.approach = 0;
      this.pol.t += dt;
      if (this.pol.t > 4) this.pol = null;
    }
    const pol = this.pol;
    const pd = pol ? dist(me.x, me.z, pol.x, pol.z) : Infinity;
    // Yorulma: polis yakından kovalarken nefesi tükenir, bir süre yavaş koşar (çocuk yakalayabilsin).
    if (this.tiredT > 0) {
      this.tiredT -= dt;
    } else if (s.op && pd < 10 && me.h < 0) {
      this.stamina -= dt;
      if (this.stamina <= 0) { this.tiredT = c.botTiredTime; this.stamina = c.botStamina; }
    } else {
      this.stamina = Math.min(c.botStamina, this.stamina + dt * 0.5);
    }
    // Polisin yakınından geçen yollar pahalıdır: yol kendiliğinden uzaktan dolaşır.
    const cost = pol ? (x, z) => {
      const d = Math.hypot(x - pol.x, z - pol.z);
      return d < 12 ? 6 * (1 - d / 12) : 0;
    } : null;

    // Yün yumağı: polis iyice yaklaşıp üstüne geliyorsa atar (turda en çok botYarn kez; yorgunken atmaz).
    if (me.yr && this.yarns < c.botYarn && this.tiredT <= 0 && s.op && pd < g.cfg.netRange + 1.2 && coming) {
      g.yarn(this.idx);
      this.yarns++;
    }

    // Oyuncak fare: hazine taşırken polis yakınlardaysa salar; sahte iz polisi başka yuvaya çeker.
    if (me.c >= 0 && me.mn > 0 && !s.ms && this.mice < c.botMouse && pol && pd < 18 && pd > c.netRange + 2) {
      g.mouseGo(this.idx);
      this.mice++;
    }

    // Saklanıyorken: tehlike geçene ya da hapşırmaya az kalana kadar bekler.
    if (me.h >= 0) {
      this.hideGoal = -1;
      const safe = !pol || pol.t > 1.5 || pd > 11;
      if (me.ht > 0.9 && !safe) return stop;
      const h = MAP.hides[me.h];
      const away = pol ? { x: h.x - pol.x, z: h.z - pol.z } : { x: 0, z: 1 };
      const m = Math.hypot(away.x, away.z) || 1;
      return { x: (away.x / m) * 1.5, z: (away.z / m) * 1.5 }; // güçlü itiş: saklandığı yerden çıkar
    }

    if (this.wait > 0) { this.wait -= dt; if (pd > 6) return stop; this.wait = 0; }

    // Polis yakın ve görüyor: kaç. Hazine elindeyse ve giriş polisten yakınsa teslimata koşar.
    let dash = false;
    if (me.c >= 0 && this.goalEn >= 0 && this.goalEn !== s.en) {
      const e = MAP.entrances[this.goalEn];
      dash = dist(me.x, me.z, e.x, e.z) - c.deliverReach < pd - 1.5;
    }
    if (s.op && (pd < 4 || (pd < c.botFlee && coming)) && !me.pr && !dash && this.fleeT <= 0) {
      this.fleeTo = this.pickFlee(me, pol);
      this.fleeT = 1.5;
      this.hideGoal = -1;
      this.goalTr = -1; // tehlike geçince hedefini yeniden seçer
      this.goalEn = -1;
    }
    if (this.fleeT > 0) {
      this.fleeT -= dt;
      if (!pol || pd > c.botFlee + 4 || dist(me.x, me.z, this.fleeTo.x, this.fleeTo.z) < 1.5) this.fleeT = 0;
      else return this.goTo(me, this.fleeTo.x, this.fleeTo.z, false, dt, 1, cost);
    }

    // Polis ortadayken hedefini arada bir gözden geçirir (polisin beklediği hazineye yürümesin).
    this.planT -= dt;
    if (pol && this.planT <= 0) {
      this.planT = 1.5;
      const t = this.goalTr >= 0 ? MAP.treasures[this.goalTr] : this.goalEn >= 0 ? MAP.entrances[this.goalEn] : null;
      if (t && dist(pol.x, pol.z, t.x, t.z) < 8) { this.goalTr = -1; this.goalEn = -1; }
    }

    // Polis az önce gözden kayboldu ve yakında saklanma yeri var: saklan.
    if (this.hideGoal < 0 && pol && !s.op && pol.t < 1.2 && pd < 12 && me.hc === 0) {
      let h = -1;
      let bd = 4;
      MAP.hides.forEach((hd, i) => {
        const d = dist(me.x, me.z, hd.x, hd.z);
        if (d < bd && dist(pol.x, pol.z, hd.x, hd.z) > d + 3) { bd = d; h = i; }
      });
      if (h >= 0 && this.rng() < c.botHideUse) this.hideGoal = h;
    }
    if (this.hideGoal >= 0) {
      const h = MAP.hides[this.hideGoal];
      if (s.op || !pol || me.hc > 0) {
        this.hideGoal = -1; // görüldü ya da gerek kalmadı
      } else if (dist(me.x, me.z, h.x, h.z) <= c.hideReach - 0.2) {
        // Yakında alınabilecek hazine varsa düğme onu alır; o zaman saklanmaktan vazgeç.
        if (me.c < 0 && !c.autoPickup && g.nearTreasure(c.pickReach) >= 0) this.hideGoal = -1;
        else if (this.actT <= 0) { g.action(this.idx); this.actT = 0.4; }
        return stop;
      } else {
        return this.goTo(me, h.x, h.z, false, dt, c.hideReach - 0.3, cost);
      }
    }

    // Hazine taşımıyorsa: hedef hazine.
    if (me.c < 0) {
      if (this.goalTr < 0 || s.tr[this.goalTr] !== 0) {
        let best = -1;
        let bs = Infinity;
        MAP.treasures.forEach((t, i) => {
          if (s.tr[i] !== 0) return;
          let sc = dist(me.x, me.z, t.x, t.z) + this.rng() * 8;
          if (pol) {
            const dp = dist(pol.x, pol.z, t.x, t.z);
            sc += (dp < 8 ? 40 : 0) - 0.8 * dp;
          }
          if (sc < bs) { bs = sc; best = i; }
        });
        this.goalTr = best;
      }
      if (this.goalTr < 0) return stop;
      const t = MAP.treasures[this.goalTr];
      const d = dist(me.x, me.z, t.x, t.z);
      if (!c.autoPickup && d <= c.pickReach - 0.3 && this.actT <= 0) {
        g.action(this.idx);
        this.actT = 0.4;
      }
      return this.goTo(me, t.x, t.z, false, dt, 0.4, cost);
    }

    // Hazine taşıyorsa: açık girişlerden uygun olanı.
    this.goalTr = -1;
    if (this.goalEn < 0 || this.goalEn === s.en) {
      let best = -1;
      let bs = Infinity;
      MAP.entrances.forEach((e, i) => {
        if (i === s.en) return;
        let sc = dist(me.x, me.z, e.x, e.z) + this.rng() * 4;
        if (pol) {
          const dp = dist(pol.x, pol.z, e.x, e.z);
          sc += (dp < 8 ? 30 : 0) - 0.8 * dp;
        }
        if (sc < bs) { bs = sc; best = i; }
      });
      this.goalEn = best;
    }
    const e = nestFront(MAP.entrances[this.goalEn], 0.3);
    return this.goTo(me, e.x, e.z, false, dt, 0.3, cost);
  }
}
