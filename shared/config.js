// Oyunun bütün denge değerleri burada. Sunucu ve telefon aynı dosyayı kullanır.
// Uzunluklar metre, süreler saniye.

const NORMAL = {
  tickHz: 20,            // sunucunun saniyedeki hesap sayısı

  roundTime: 150,        // bir turun süresi
  deliverGoal: 3,        // hırsızın kazanması için taşıması gereken hazine
  catchGoal: 3,          // polisin kazanması için gereken yakalama

  thiefSpeed: 5.0,
  policeSpeed: 5.2,      // ilk sınamalarda oynanacak değer
  carrySpeed: 4.5,       // hazine taşıyan hırsız (yük ağır: polis izini sürüp yetişebilsin)

  radius: 0.45,          // karakterin çarpışma yarıçapı
  catchDist: 1.2,
  netRange: 4.5,         // polis bu mesafeden ağ atıp yakalayabilir (kedi görünüyorsa)
  netAuto: 0,            // kedi bu kadar saniye menzilde kalırsa ağ kendiliğinden atılır (0: kapalı)
  boostTime: 2,          // polisin süper koşusunun süresi
  boostMult: 1.4,        // süper koşuda hız katı
  boostCooldown: 10,     // süper koşunun yeniden kullanılabilmesi için bekleme
  viewDist: 18,          // bu mesafeden uzaktaki rakip görünmez

  yarnCount: 3,          // kedinin bir turdaki yün yumağı sayısı
  yarnRange: 7,          // köpek bu mesafedeyse (ve görünüyorsa) yumak atılabilir
  yarnTime: 2,           // yumağa dolanan köpeğin kıpırdayamadığı süre
  yarnCooldown: 5,       // iki yumak arasındaki bekleme
  mouseCount: 2,         // kedinin bir turdaki oyuncak faresi
  mouseTime: 6,          // farenin koşup sahte iz bıraktığı süre
  nestAlarm: 13,         // hazine taşıyan kedi yuvaya bu kadar yaklaşınca yuvanın zili çalar (polis görür)

  autoPickup: false,     // kolay modda hazine dokununca alınır
  pickReach: 1.6,
  deliverReach: 1.8,

  hideMax: 5,            // en fazla saklanma süresi
  hideCooldown: 8,       // tekrar saklanabilmek için bekleme
  hideReach: 1.6,        // saklanma yerine ne kadar yakın olmalı
  hideDetect: 2.0,       // polis bu kadar yaklaşınca saklanan kediyi görür
  hideMinStay: 0.5,      // yanlışlıkla hemen çıkmayı önler

  alarmTime: 4,
  footInterval: 0.4,
  footLife: 4,           // hazine taşıyan kedinin ayak izlerinin kalma süresi

  protectTime: 3,        // yeniden doğuşta yakalanamama süresi
  caughtFreeze: 1.4,     // yakalanma animasyonu süresi
  barkCooldown: 1.2,

  hintAfter: 15,         // polis bu kadar süre ipucu alamazsa burnu yön gösterir
  hintTime: 3,
  sniffCooldown: 6,      // polisin "Kokla" düğmesinin beklemesi
  sniffTime: 4,          // koklayınca yönün ekranda kalma süresi

  introTime: 7,          // rol kartı + 3-2-1
  roundEndTime: 7,
  pauseMax: 30,          // kopan ya da uygulamadan çıkan oyuncuyu bekleme süresi
  inputTimeout: 0.5,     // telefon bu kadar süre girdi yenilemezse karakter durur

  // Tek başına oyunda bilgisayar oyuncusu
  botPolice: 1,          // bilgisayar polisin hızı (kendi hızının katı)
  botThief: 0.9,         // bilgisayar hırsızın hızı (oyalanma süreleri aşağıda)
  botStamina: 3,         // hırsız yakından kovalanırken bu kadar saniye sonra yorulur
  botTiredTime: 4,       // yorulunca yavaş koştuğu süre
  botTiredSpeed: 0.5,    // yorgunken hızının katı
  botAlley: 0.35,        // kaçarken dar sokağı düşünme olasılığı
  botFlee: 7,            // hırsız, üstüne gelen polis bu kadar yaklaşınca kaçar
  botStartWait: 2,       // hırsızın tur başında beklemesi
  botPickWait: 1.5,      // hırsızın hazineyi alınca oyalanması
  botReact: 0.35,        // polisin hırsızı görünce kovalamaya başlama gecikmesi
  botRest: 2.5,          // polisin yakaladıktan sonra dinlenmesi
  botWait: 7,            // hırsızın teslimattan sonra oyalanması
  botHideCheck: 0.6,     // polisin, hırsızın kaybolduğu yerdeki saklanma yerine bakma olasılığı
  botHideUse: 0.5,       // hırsızın fırsat bulunca saklanma olasılığı
  botYarn: 1,            // bilgisayar hırsızın bir turda atabileceği yumak sayısı (çoğu çocuk polisi zorlar)
  botMouse: 1,           // bilgisayar hırsızın bir turda salabileceği oyuncak fare
  botNet: 0.7,           // bilgisayar polis, kedi bu kadar saniye ağ menzilinde kalırsa ağ atar (0: atmaz)
  botBoost: 0.5,         // bilgisayar polisin kovalarken süper koşuyu kullanma sıklığı (saniyede olasılık)
};

const EASY = {
  roundTime: 180,
  deliverGoal: 2,
  catchGoal: 2,
  thiefSpeed: 5.0 * 0.85,
  policeSpeed: 5.2 * 0.85,
  carrySpeed: 5.0 * 0.85, // kolay modda taşıma cezası yok
  autoPickup: true,
  pickReach: 2.0,         // küçükler için hazineye değmek yeterli olsun
  hideMax: 6,
  netRange: 6,
  netAuto: 1,
  sniffCooldown: 4,
  boostCooldown: 8,

  botPolice: 0.9,
  botThief: 0.65,
  botStamina: 3,
  botTiredTime: 4,
  botAlley: 0,
  botFlee: 5,
  botStartWait: 3,
  botPickWait: 3,
  botReact: 0.8,
  botRest: 4,
  botWait: 9,
  botHideCheck: 0.2,
  botHideUse: 0.3,
  botNet: 0,              // kolayda ağ zaten kendiliğinden atılır
  botBoost: 0,
  yarnRange: 8.5,
  yarnTime: 2.5,
};

export function makeCfg(easy) {
  return easy ? { ...NORMAL, ...EASY, easy: true } : { ...NORMAL, easy: false };
}

// ---------------- Kendini ayarlayan zorluk (tek başına oyun) ----------------
// Seviye -3 (en kolay) ile +3 (en zor) arasındadır; 0 yukarıdaki değerlerdir.
// Çocuk bir turu kazanınca yarım basamak artar, kaybedince bir basamak düşer:
// böylece çocuk üç turdan yaklaşık ikisini kazanacak yere oturur.
export const LEVEL_MIN = -3;
export const LEVEL_MAX = 3;
export function clampLevel(v) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(LEVEL_MIN, Math.min(LEVEL_MAX, Math.round(n * 2) / 2)) : 0;
}
export function nextLevel(level, won) {
  return clampLevel(clampLevel(level) + (won ? 0.5 : -1));
}
const lim = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
// cfg: oyunun temel ayarı, role: ÇOCUĞUN rolü, level: çocuğun o roldeki seviyesi.
// Yalnız bilgisayar oyuncunun ayarlarını döndürür; oyunun kuralları değişmez.
export function levelCfg(cfg, role, level) {
  const L = clampLevel(level);
  if (L === 0) return {};
  if (role === 'police') { // karşıda bilgisayar kedi
    return {
      botThief: lim(cfg.botThief * (1 + 0.07 * L), 0.4, 1),
      botWait: Math.max(1, cfg.botWait - 1.5 * L),
      botPickWait: Math.max(0.3, cfg.botPickWait - 0.4 * L),
      botStartWait: Math.max(0.5, cfg.botStartWait - 0.4 * L),
      botStamina: Math.max(1.5, cfg.botStamina + 0.7 * L),
      botTiredTime: Math.max(1.5, cfg.botTiredTime - 0.5 * L),
      botHideUse: lim(cfg.botHideUse + 0.1 * L, 0, 0.9),
      botYarn: L >= 2 ? cfg.botYarn + 1 : L <= -2 ? 0 : cfg.botYarn,
      botMouse: L <= -2 ? 0 : cfg.botMouse,
    };
  }
  return { // karşıda bilgisayar polis
    botPolice: lim(cfg.botPolice * (1 + 0.07 * L), 0.4, 1),
    botReact: lim(cfg.botReact * (1 - 0.2 * L), 0.1, 2),
    botRest: Math.max(0.8, cfg.botRest - 0.5 * L),
    botNet: cfg.botNet > 0 ? lim(cfg.botNet - 0.12 * L, 0.25, 1.5) : 0,
    botBoost: Math.max(0, cfg.botBoost + 0.2 * L),
    botHideCheck: lim(cfg.botHideCheck + 0.1 * L, 0, 0.95),
  };
}
