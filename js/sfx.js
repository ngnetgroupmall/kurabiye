// Ses efektleri: dosya indirmeden, tarayıcının ses üreteciyle çalınır.
export class Sfx {
  constructor() {
    this.ctx = null;
  }

  // Tarayıcılar sesi ancak ilk dokunuştan sonra açar.
  unlock() {
    try {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) this.ctx = new AC();
      }
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
    } catch { /* ses yoksa oyun sessiz devam eder */ }
  }

  tone(freq, dur, { type = 'sine', vol = 0.18, at = 0, to = null } = {}) {
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    const t0 = c.currentTime + at;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(c.destination);
    o.start(t0);
    o.stop(t0 + dur + 0.03);
  }

  noise(dur, { vol = 0.15, at = 0 } = {}) {
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    const n = Math.floor(c.sampleRate * dur);
    const buf = c.createBuffer(1, n, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    const s = c.createBufferSource();
    const g = c.createGain();
    g.gain.value = vol;
    s.buffer = buf;
    s.connect(g).connect(c.destination);
    s.start(c.currentTime + at);
  }

  // k: ses şiddeti çarpanı (uzaktaki olay daha kısık duyulur)
  play(name, k = 1) {
    if (k <= 0.02) return;
    const v = (x) => x * k;
    switch (name) {
      case 'click': this.tone(620, 0.06, { vol: v(0.12) }); break;
      case 'pick':
        this.tone(660, 0.1, { vol: v(0.16) });
        this.tone(880, 0.1, { vol: v(0.16), at: 0.09 });
        this.tone(1175, 0.16, { vol: v(0.16), at: 0.18 });
        break;
      case 'deliver':
        [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.16, { type: 'triangle', vol: v(0.2), at: i * 0.11 }));
        break;
      case 'lost':
        this.tone(392, 0.18, { type: 'triangle', vol: v(0.15) });
        this.tone(294, 0.28, { type: 'triangle', vol: v(0.15), at: 0.16 });
        break;
      case 'catch':
        this.tone(700, 0.35, { type: 'sawtooth', vol: v(0.12), to: 140 });
        this.tone(180, 0.25, { type: 'sine', vol: v(0.2), at: 0.3, to: 420 });
        break;
      case 'alarm':
        for (let i = 0; i < 4; i++) {
          this.tone(880, 0.12, { type: 'square', vol: v(0.07), at: i * 0.26 });
          this.tone(660, 0.12, { type: 'square', vol: v(0.07), at: i * 0.26 + 0.13 });
        }
        break;
      case 'sneeze':
        this.tone(500, 0.18, { vol: v(0.12), to: 900 });
        this.noise(0.22, { vol: v(0.22), at: 0.2 });
        this.tone(1100, 0.2, { vol: v(0.1), at: 0.2, to: 300 });
        break;
      case 'bark':
        this.tone(360, 0.09, { type: 'square', vol: v(0.12), to: 220 });
        this.tone(330, 0.11, { type: 'square', vol: v(0.12), at: 0.14, to: 190 });
        break;
      case 'hide': this.noise(0.16, { vol: v(0.08) }); break;
      case 'ready': // kedi ağ menzilinde
        this.tone(988, 0.07, { type: 'triangle', vol: v(0.18) });
        this.tone(1319, 0.1, { type: 'triangle', vol: v(0.18), at: 0.07 });
        break;
      case 'sniff': // koklama: iki kısa hışırtı
        this.noise(0.09, { vol: v(0.09) });
        this.noise(0.09, { vol: v(0.09), at: 0.16 });
        this.tone(520, 0.12, { type: 'triangle', vol: v(0.12), at: 0.3, to: 780 });
        break;
      case 'yarn': // yün yumağı: fırlatma ve dolanma
        this.tone(700, 0.16, { type: 'triangle', vol: v(0.16), to: 1500 });
        [520, 440, 520, 440].forEach((f, i) => this.tone(f, 0.07, { type: 'square', vol: v(0.07), at: 0.2 + i * 0.08 }));
        break;
      case 'mouse': // oyuncak fare: cik cik
        [2100, 2500, 2100].forEach((f, i) => this.tone(f, 0.06, { type: 'sine', vol: v(0.14), at: i * 0.09, to: f * 1.2 }));
        break;
      case 'bell': // yuva zili
        [1568, 1319, 1568, 1319].forEach((f, i) => this.tone(f, 0.11, { type: 'triangle', vol: v(0.16), at: i * 0.12 }));
        break;
      case 'boost': // süper koşu
        this.tone(300, 0.35, { type: 'sawtooth', vol: v(0.1), to: 1200 });
        this.noise(0.25, { vol: v(0.06) });
        break;
      case 'count': this.tone(440, 0.14, { type: 'triangle', vol: v(0.2) }); break;
      case 'go': this.tone(880, 0.4, { type: 'triangle', vol: v(0.22) }); break;
      case 'tick': this.tone(1000, 0.04, { vol: v(0.08) }); break;
      case 'win':
        [523, 659, 784, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.18, { type: 'triangle', vol: v(0.2), at: i * 0.13 }));
        break;
      case 'lose':
        [440, 392, 330].forEach((f, i) => this.tone(f, 0.26, { type: 'triangle', vol: v(0.16), at: i * 0.2 }));
        break;
      default: break;
    }
  }
}
