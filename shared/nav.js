// Bilgisayar oyuncusu için yol bulma: harita yarım metrelik karelere bölünür, A* ile yol aranır.
import { MAP, collide } from './map.js?v=20270101204640';

const CELL = 0.5;
const W = Math.round((MAP.halfW * 2) / CELL);
const H = Math.round((MAP.halfH * 2) / CELL);
const N = W * H;
const CLEAR = 0.5; // karakterin yarıçapından biraz geniş: duvarlara sürtünmeden yürüsün

const wx = (i) => -MAP.halfW + (i + 0.5) * CELL;
const wz = (j) => -MAP.halfH + (j + 0.5) * CELL;
const ci = (x) => Math.max(0, Math.min(W - 1, Math.floor((x + MAP.halfW) / CELL)));
const cj = (z) => Math.max(0, Math.min(H - 1, Math.floor((z + MAP.halfH) / CELL)));

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

export class Nav {
  // isPolice: polis dar sokaklara giremez, kedi girer.
  constructor(isPolice) {
    this.ok = new Uint8Array(N);
    for (let j = 0; j < H; j++) {
      for (let i = 0; i < W; i++) {
        const x = wx(i);
        const z = wz(j);
        const p = collide(x, z, CLEAR, isPolice);
        this.ok[j * W + i] = Math.hypot(p.x - x, p.z - z) < 0.01 ? 1 : 0;
      }
    }
    this.g = new Float32Array(N);
    this.from = new Int32Array(N);
    this.seen = new Uint32Array(N);
    this.done = new Uint32Array(N);
    this.run = 0;
    this.field = new Float32Array(N);
    this.queue = new Int32Array(N);
  }

  // Bir noktadan haritanın her karesine yürüme uzaklığı (yaklaşık, metre). Sonuç at(x, z) ile okunur.
  flood(x, z) {
    const f = this.field;
    f.fill(Infinity);
    const s = this.nearest(x, z);
    if (s < 0) return this;
    const { ok, queue } = this;
    let head = 0;
    let tail = 0;
    f[s] = 0;
    queue[tail++] = s;
    // Kareler arası uzaklıklar birbirine yakın olduğundan sıradan kuyruk yeterince doğru sonuç verir.
    while (head < tail) {
      const c = queue[head++];
      const i = c % W;
      const j = (c / W) | 0;
      for (const [di, dj] of DIRS) {
        const ni = i + di;
        const nj = j + dj;
        if (ni < 0 || ni >= W || nj < 0 || nj >= H) continue;
        const n = nj * W + ni;
        if (!ok[n]) continue;
        const diag = di !== 0 && dj !== 0;
        if (diag && (!ok[j * W + ni] || !ok[nj * W + i])) continue;
        const nd = f[c] + (diag ? Math.SQRT2 : 1) * CELL;
        if (nd < f[n] - 1e-4) {
          if (f[n] === Infinity) queue[tail++] = n;
          f[n] = nd;
        }
      }
    }
    return this;
  }

  // Son flood() sonucundan bir noktanın uzaklığı.
  at(x, z) {
    const c = this.nearest(x, z);
    return c < 0 ? Infinity : this.field[c];
  }

  walkable(x, z) {
    return this.ok[cj(z) * W + ci(x)] === 1;
  }

  // Noktaya en yakın yürünebilir kare (yoksa -1).
  nearest(x, z) {
    const i0 = ci(x);
    const j0 = cj(z);
    if (this.ok[j0 * W + i0]) return j0 * W + i0;
    let best = -1;
    let bd = Infinity;
    for (let r = 1; r <= 14; r++) {
      for (let j = j0 - r; j <= j0 + r; j++) {
        if (j < 0 || j >= H) continue;
        const edge = j === j0 - r || j === j0 + r;
        for (let i = i0 - r; i <= i0 + r; i += edge ? 1 : 2 * r) {
          if (i < 0 || i >= W || !this.ok[j * W + i]) continue;
          const d = Math.hypot(wx(i) - x, wz(j) - z);
          if (d < bd) { bd = d; best = j * W + i; }
        }
      }
      if (best >= 0 && bd <= r * CELL) break;
    }
    return best;
  }

  // İki nokta arasında düz yürünebilir mi?
  clear(ax, az, bx, bz) {
    const d = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.ceil(d / 0.2));
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      if (!this.walkable(ax + (bx - ax) * t, az + (bz - az) * t)) return false;
    }
    return true;
  }

  // a'dan b'ye yol: nokta dizisi döner (yol yoksa null). cost(x, z): o karede yürümenin ek bedeli (metre başına).
  path(ax, az, bx, bz, cost) {
    const s = this.nearest(ax, az);
    const t = this.nearest(bx, bz);
    if (s < 0 || t < 0) return null;
    if (s === t) return [{ x: wx(t % W), z: wz((t / W) | 0) }];
    const run = ++this.run;
    const { ok, g, from, seen, done } = this;
    const ti = t % W;
    const tj = (t / W) | 0;
    const h = (c) => {
      const dx = Math.abs((c % W) - ti);
      const dz = Math.abs(((c / W) | 0) - tj);
      return (dx + dz + (Math.SQRT2 - 2) * Math.min(dx, dz)) * CELL;
    };
    // Küçük ikili yığın: [f, kare]
    const heap = [];
    const push = (f, c) => {
      let k = heap.length;
      heap.push([f, c]);
      while (k > 0) {
        const p = (k - 1) >> 1;
        if (heap[p][0] <= heap[k][0]) break;
        const tmp = heap[p]; heap[p] = heap[k]; heap[k] = tmp;
        k = p;
      }
    };
    const pop = () => {
      const top = heap[0];
      const last = heap.pop();
      if (heap.length) {
        heap[0] = last;
        let k = 0;
        for (;;) {
          const l = 2 * k + 1;
          const r = l + 1;
          let m = k;
          if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
          if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
          if (m === k) break;
          const tmp = heap[m]; heap[m] = heap[k]; heap[k] = tmp;
          k = m;
        }
      }
      return top;
    };

    g[s] = 0;
    seen[s] = run;
    from[s] = -1;
    push(h(s), s);
    while (heap.length) {
      const c = pop()[1];
      if (done[c] === run) continue;
      done[c] = run;
      if (c === t) break;
      const i = c % W;
      const j = (c / W) | 0;
      for (const [di, dj] of DIRS) {
        const ni = i + di;
        const nj = j + dj;
        if (ni < 0 || ni >= W || nj < 0 || nj >= H) continue;
        const n = nj * W + ni;
        if (!ok[n] || done[n] === run) continue;
        const diag = di !== 0 && dj !== 0;
        if (diag && (!ok[j * W + ni] || !ok[nj * W + i])) continue; // köşeden kesme
        let step = (diag ? Math.SQRT2 : 1) * CELL;
        if (cost) step += cost(wx(ni), wz(nj)) * CELL;
        const ng = g[c] + step;
        if (seen[n] !== run || ng < g[n]) {
          g[n] = ng;
          seen[n] = run;
          from[n] = c;
          push(ng + h(n), n);
        }
      }
    }
    if (done[t] !== run) return null;
    const out = [];
    for (let c = t; c >= 0; c = from[c]) out.push({ x: wx(c % W), z: wz((c / W) | 0) });
    out.reverse();
    return out;
  }
}

let navs = null; // yol haritaları bir kez hazırlanır
export function getNav(isPolice) {
  if (!navs) navs = { police: new Nav(true), thief: new Nav(false) };
  return isPolice ? navs.police : navs.thief;
}
