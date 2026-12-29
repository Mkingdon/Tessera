'use strict';
/* Pixel analysis: tone, colour (OKLab), scopes, sharpness, subject statistics.
   All inputs are 8-bit sRGB ImageData at analysis size (long edge <= 900). */
(function (g) {
  // Zone System, 11 zones, one stop apart. Zone V = 18% grey = 46% signal.
  // Upper band edges in IRE (% signal) for zones 0..IX; zone X is above the last edge.
  const ZONE_EDGES = [9, 13, 20, 28, 39, 54, 74, 92, 96, 99];
  const ZONE_NAMES = ['0', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
  const ZONE_COLORS = ['#14001f', '#2b0a7a', '#1747c4', '#1f8fd1', '#29b6a8', '#8c8c8c', '#a8c640', '#e3d23a', '#f59a23', '#e8452c', '#ff2bd6'];
  const ZONE_LUT = new Uint8Array(256);
  for (let y = 0; y < 256; y++) {
    const ire = y / 255 * 100; let z = 0;
    while (z < 10 && ire >= ZONE_EDGES[z]) z++;
    ZONE_LUT[y] = z;
  }
  const LIN = new Float32Array(256);
  for (let i = 0; i < 256; i++) { const c = i / 255; LIN[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }

  function rgbToOK(r, g, b) {
    const lr = LIN[r], lg = LIN[g], lb = LIN[b];
    const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
    const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
    const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
    return [0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s];
  }
  function okToRGB(L, a, b) {
    const l = Math.pow(L + 0.3963377774 * a + 0.2158037573 * b, 3);
    const m = Math.pow(L - 0.1055613458 * a - 0.0638541728 * b, 3);
    const s = Math.pow(L - 0.0894841775 * a - 1.2914855480 * b, 3);
    const lin = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s];
    return lin.map(v => { v = Math.max(0, Math.min(1, v)); v = v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055; return Math.round(v * 255); });
  }
  const hex = (r, g, b) => '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');
  const deOK = (A, B) => 100 * Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]);

  function percentileFromHist(h, total, p) {
    const target = total * p; let acc = 0;
    for (let i = 0; i < h.length; i++) { acc += h[i]; if (acc >= target) return i; }
    return h.length - 1;
  }
  function median(arr) {
    if (!arr.length) return null;
    const s = Float32Array.from(arr).sort(); const n = s.length;
    return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
  }

  /* k-means on OKLab samples. S = {n, lab:Float32Array(3n), rgb:Uint8Array(3n)} */
  function kmeans(S, k, iters) {
    iters = iters || 14;
    const n = S.n; k = Math.min(k, n);
    if (n === 0) return [];
    let seed = 987654321;
    const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
    const c = new Float32Array(k * 3), d2 = new Float32Array(n).fill(Infinity);
    for (let j = 0; j < k; j++) {
      let idx;
      if (j === 0) idx = Math.floor(rnd() * n);
      else {
        let tot = 0; for (let i = 0; i < n; i++) tot += d2[i];
        let r = rnd() * tot; idx = n - 1;
        for (let i = 0; i < n; i++) { r -= d2[i]; if (r <= 0) { idx = i; break; } }
      }
      c[j * 3] = S.lab[idx * 3]; c[j * 3 + 1] = S.lab[idx * 3 + 1]; c[j * 3 + 2] = S.lab[idx * 3 + 2];
      for (let i = 0; i < n; i++) {
        const d = (S.lab[i * 3] - c[j * 3]) ** 2 + (S.lab[i * 3 + 1] - c[j * 3 + 1]) ** 2 + (S.lab[i * 3 + 2] - c[j * 3 + 2]) ** 2;
        if (d < d2[i]) d2[i] = d;
      }
    }
    const asg = new Uint16Array(n);
    for (let it = 0; it < iters; it++) {
      for (let i = 0; i < n; i++) {
        let best = 0, bd = Infinity;
        for (let j = 0; j < k; j++) {
          const d = (S.lab[i * 3] - c[j * 3]) ** 2 + (S.lab[i * 3 + 1] - c[j * 3 + 1]) ** 2 + (S.lab[i * 3 + 2] - c[j * 3 + 2]) ** 2;
          if (d < bd) { bd = d; best = j; }
        }
        asg[i] = best;
      }
      const sum = new Float64Array(k * 3), cnt = new Uint32Array(k);
      for (let i = 0; i < n; i++) { const j = asg[i]; cnt[j]++; sum[j * 3] += S.lab[i * 3]; sum[j * 3 + 1] += S.lab[i * 3 + 1]; sum[j * 3 + 2] += S.lab[i * 3 + 2]; }
      for (let j = 0; j < k; j++) if (cnt[j]) { c[j * 3] = sum[j * 3] / cnt[j]; c[j * 3 + 1] = sum[j * 3 + 1] / cnt[j]; c[j * 3 + 2] = sum[j * 3 + 2] / cnt[j]; }
    }
    const cnt = new Uint32Array(k), rs = new Float64Array(k * 3);
    for (let i = 0; i < n; i++) { const j = asg[i]; cnt[j]++; rs[j * 3] += S.rgb[i * 3]; rs[j * 3 + 1] += S.rgb[i * 3 + 1]; rs[j * 3 + 2] += S.rgb[i * 3 + 2]; }
    const out = [];
    for (let j = 0; j < k; j++) if (cnt[j]) out.push({ lab: [c[j * 3], c[j * 3 + 1], c[j * 3 + 2]], share: cnt[j] / n, rgb: [Math.round(rs[j * 3] / cnt[j]), Math.round(rs[j * 3 + 1] / cnt[j]), Math.round(rs[j * 3 + 2] / cnt[j])] });
    out.sort((a, b) => b.share - a.share);
    return out;
  }
  function finishPalette(cl, keep, mergeDE) {
    // merge near-duplicate clusters, keep the biggest `keep`
    const out = [];
    for (const c of cl) {
      const near = out.find(o => deOK(o.lab, c.lab) < mergeDE);
      if (near) { near.share += c.share; } else out.push({ lab: c.lab, share: c.share, rgb: c.rgb });
    }
    out.sort((a, b) => b.share - a.share);
    return out.slice(0, keep).map(c => {
      const C = Math.hypot(c.lab[1], c.lab[2]); let H = Math.atan2(c.lab[2], c.lab[1]) * 180 / Math.PI; if (H < 0) H += 360;
      return { hex: hex(c.rgb[0], c.rgb[1], c.rgb[2]), share: c.share, L: c.lab[0], C, H, lab: c.lab, rgb: c.rgb };
    });
  }
  function palette(S, keep) { return finishPalette(kmeans(S, 8), keep || 6, 4.5); }

  function newSamples(cap) { return { n: 0, lab: new Float32Array(cap * 3), rgb: new Uint8Array(cap * 3) }; }
  function pushSample(S, lab, r, g, b) {
    const i = S.n++; S.lab[i * 3] = lab[0]; S.lab[i * 3 + 1] = lab[1]; S.lab[i * 3 + 2] = lab[2];
    S.rgb[i * 3] = r; S.rgb[i * 3 + 1] = g; S.rgb[i * 3 + 2] = b;
  }
  function trimSamples(S) { return { n: S.n, lab: S.lab.slice(0, S.n * 3), rgb: S.rgb.slice(0, S.n * 3) }; }

  const VEC = 128, PCOLS = 128, LBINS = 1000, LOGB = 266;
  function analyzePixels(img) {
    const W = img.width, H = img.height, N = W * H, d = img.data;
    const hist = { r: new Uint32Array(256), g: new Uint32Array(256), b: new Uint32Array(256), y: new Uint32Array(256) };
    const Y8 = new Uint8Array(N), Lc = new Float32Array(N), Ac = new Float32Array(N), Bc = new Float32Array(N);
    const Lhist = new Uint32Array(LBINS + 1), logHist = new Uint32Array(LOGB);
    const vec = new Uint32Array(VEC * VEC);
    const par = { r: new Uint32Array(PCOLS * 256), g: new Uint32Array(PCOLS * 256), b: new Uint32Array(PCOLS * 256) };
    const hue = new Float32Array(72);
    let hueMass = 0, warm = 0, cool = 0, chromaSum = 0, chroma80 = 0, hiChan = 0, loChan = 0;
    const step = Math.max(1, Math.floor(N / 4500));
    const S = newSamples(Math.ceil(N / step) + 2);
    for (let i = 0, p = 0; i < N; i++, p += 4) {
      const r = d[p], gg = d[p + 1], b = d[p + 2];
      const yf = r * 0.2126 + gg * 0.7152 + b * 0.0722;
      const y = (yf + 0.5) | 0; Y8[i] = y;
      hist.r[r]++; hist.g[gg]++; hist.b[b]++; hist.y[y]++;
      if (r >= 254 || gg >= 254 || b >= 254) hiChan++;
      if (r <= 2 && gg <= 2 && b <= 2) loChan++;
      const lr = LIN[r], lg = LIN[gg], lb = LIN[b];
      let yl = 0.2126 * lr + 0.7152 * lg + 0.0722 * lb; if (yl < 1e-4) yl = 1e-4;
      let li = Math.floor((Math.log2(yl) + 13.3) / 0.05); if (li < 0) li = 0; if (li >= LOGB) li = LOGB - 1; logHist[li]++;
      const l_ = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
      const m_ = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
      const s_ = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
      const L = 0.2104542553 * l_ + 0.7936177850 * m_ - 0.0040720468 * s_;
      const a = 1.9779984951 * l_ - 2.4285922050 * m_ + 0.4505937099 * s_;
      const bb = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.8086757660 * s_;
      Lc[i] = L; Ac[i] = a; Bc[i] = bb;
      Lhist[Math.min(LBINS, Math.round(L * LBINS))]++;
      const C = Math.sqrt(a * a + bb * bb); chromaSum += C; if (C > 0.15) chroma80++;
      if (C > 0.02) {
        let h = Math.atan2(bb, a) * 180 / Math.PI; if (h < 0) h += 360;
        hue[Math.min(71, (h / 5) | 0)] += C; hueMass += C;
        if (h >= 330 || h <= 120) warm += C; else if (h >= 180 && h <= 300) cool += C;
      }
      const cb = (b - yf) / 1.8556 / 255, cr = (r - yf) / 1.5748 / 255;
      let gx = Math.floor((cb + 0.5) * VEC), gy = Math.floor((0.5 - cr) * VEC);
      gx = gx < 0 ? 0 : gx >= VEC ? VEC - 1 : gx; gy = gy < 0 ? 0 : gy >= VEC ? VEC - 1 : gy; vec[gy * VEC + gx]++;
      const col = Math.min(PCOLS - 1, ((i % W) / W * PCOLS) | 0);
      par.r[(255 - r) * PCOLS + col]++; par.g[(255 - gg) * PCOLS + col]++; par.b[(255 - b) * PCOLS + col]++;
      if (i % step === 0) pushSample(S, [L, a, bb], r, gg, b);
    }
    // tone
    const yTot = N, ym = (() => { let s = 0; for (let i = 0; i < 256; i++) s += i * hist.y[i]; return s / N; })();
    let ys = 0; for (let i = 0; i < 256; i++) ys += hist.y[i] * (i - ym) ** 2;
    const ire = v => v / 255 * 100;
    const tone = {
      mean: ire(ym), std: ire(Math.sqrt(ys / N)),
      p1: ire(percentileFromHist(hist.y, yTot, 0.01)), p5: ire(percentileFromHist(hist.y, yTot, 0.05)),
      median: ire(percentileFromHist(hist.y, yTot, 0.5)), p95: ire(percentileFromHist(hist.y, yTot, 0.95)), p99: ire(percentileFromHist(hist.y, yTot, 0.99)),
      stops: (percentileFromHist(logHist, N, 0.99) - percentileFromHist(logHist, N, 0.01)) * 0.05,
    };
    const zones = new Float32Array(11); for (let i = 0; i < 256; i++) zones[ZONE_LUT[i]] += hist.y[i] / N;
    const regions = [0, 0, 0, 0, 0]; for (let i = 0; i < 256; i++) regions[Math.min(4, (i / 51.2) | 0)] += hist.y[i] / N;
    let loY = 0, hiY = 0; for (let i = 0; i <= 2; i++) loY += hist.y[i]; for (let i = 253; i < 256; i++) hiY += hist.y[i];
    const clip = { shadow: loY / N, highlight: hiY / N, hiChan: hiChan / N, loChan: loChan / N };
    // colour
    const Lq = p => percentileFromHist(Lhist, N, p) / LBINS;
    const sm = trimSamples(S);
    const tint = (lo, hi) => {
      const A = [], B = [], LL = [];
      for (let i = 0; i < sm.n; i++) { const L = sm.lab[i * 3]; if (L >= lo && L < hi) { A.push(sm.lab[i * 3 + 1]); B.push(sm.lab[i * 3 + 2]); LL.push(L); } }
      if (A.length < 40) return null;
      return { a: median(A), b: median(B), L: median(LL), n: A.length };
    };
    const huePct = hueMass > 0 ? { warm: warm / hueMass, cool: cool / hueMass, other: 1 - (warm + cool) / hueMass } : { warm: 0, cool: 0, other: 1 };
    const Cmean = chromaSum / N;
    const color = {
      Lmed: Lq(0.5), Lp1: Lq(0.01), Lp5: Lq(0.05), Lp95: Lq(0.95), Lp99: Lq(0.99), Cmean,
      highChroma: chroma80 / N, warmShare: huePct.warm, coolShare: huePct.cool, otherShare: huePct.other,
      warmth: huePct.warm - huePct.cool, hueMass: hueMass / N,
      tints: { shadows: tint(0, 0.4), mids: tint(0.4, 0.75), highlights: tint(0.75, 1.01) },
      hue: Float32Array.from(hue, v => hueMass > 0 ? v / hueMass : 0),
    };
    return {
      W, H, hist, tone, zones, regions, clip, color, vec, par,
      palette: palette(sm, 6), samples: sm, step,
      _a: { Y8, Lc, Ac, Bc }
    };
  }

  /* Detail energy per block: RMS of the 3x3 Laplacian on luma. */
  function sharpness(Y8, W, H) {
    const bs = Math.ceil(Math.max(W, H) / 32), cols = Math.ceil(W / bs), rows = Math.ceil(H / bs);
    const acc = new Float64Array(cols * rows), cnt = new Uint32Array(cols * rows);
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      const lap = Y8[i - 1] + Y8[i + 1] + Y8[i - W] + Y8[i + W] - 4 * Y8[i];
      const bi = ((y / bs) | 0) * cols + ((x / bs) | 0);
      acc[bi] += lap * lap; cnt[bi]++;
    }
    const e = new Float32Array(cols * rows);
    for (let i = 0; i < e.length; i++) e[i] = cnt[i] ? Math.sqrt(acc[i] / cnt[i]) : 0;
    const sorted = Float32Array.from(e).sort(); const q = p => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
    return { bs, cols, rows, e, p50: q(0.5), p90: q(0.9), p95: q(0.95), max: sorted[sorted.length - 1] };
  }

  function subjectStats(P, data, mask, sharp) {
    const { W, H } = P, { Y8, Lc, Ac, Bc } = P._a, N = W * H;
    const colH = new Uint32Array(W), rowH = new Uint32Array(H);
    let cnt = 0, sw = 0, sx = 0, sy = 0;
    const sub = { L: 0, C: 0, yl: 0 }, bg = { L: 0, C: 0, yl: 0, n: 0 }, sa = [0, 0, 0], ba = [0, 0, 0];
    const blockCov = new Uint32Array(sharp.cols * sharp.rows), blockN = new Uint32Array(sharp.cols * sharp.rows);
    const step = Math.max(1, Math.floor(N / 2500));
    const SS = newSamples(Math.ceil(N / step) + 2), BS = newSamples(Math.ceil(N / step) + 2);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x, m = mask[i], p = i * 4, bi = ((y / sharp.bs) | 0) * sharp.cols + ((x / sharp.bs) | 0);
      blockN[bi]++; sx += m * x; sy += m * y; sw += m;
      const yl = 0.2126 * LIN[data[p]] + 0.7152 * LIN[data[p + 1]] + 0.0722 * LIN[data[p + 2]], C = Math.hypot(Ac[i], Bc[i]);
      if (m > 0.5) {
        cnt++; colH[x]++; rowH[y]++; blockCov[bi]++;
        sub.L += Lc[i]; sub.C += C; sub.yl += yl; sa[0] += Lc[i]; sa[1] += Ac[i]; sa[2] += Bc[i];
        if (i % step === 0) pushSample(SS, [Lc[i], Ac[i], Bc[i]], data[p], data[p + 1], data[p + 2]);
      } else {
        bg.n++; bg.L += Lc[i]; bg.C += C; bg.yl += yl; ba[0] += Lc[i]; ba[1] += Ac[i]; ba[2] += Bc[i];
        if (i % step === 0) pushSample(BS, [Lc[i], Ac[i], Bc[i]], data[p], data[p + 1], data[p + 2]);
      }
    }
    const area = cnt / N;
    const out = { area, valid: area >= 0.01 && area <= 0.85 && bg.n > 0 };
    if (!out.valid) return out;
    let c = 0, x0 = 0, x1 = W - 1; for (let x = 0; x < W; x++) { c += colH[x]; if (c >= cnt * 0.01) { x0 = x; break; } }
    c = 0; for (let x = W - 1; x >= 0; x--) { c += colH[x]; if (c >= cnt * 0.01) { x1 = x; break; } }
    let y0 = 0, y1 = H - 1; c = 0; for (let y = 0; y < H; y++) { c += rowH[y]; if (c >= cnt * 0.01) { y0 = y; break; } }
    c = 0; for (let y = H - 1; y >= 0; y--) { c += rowH[y]; if (c >= cnt * 0.01) { y1 = y; break; } }
    out.bbox = { x0: x0 / W, y0: y0 / H, x1: (x1 + 1) / W, y1: (y1 + 1) / H };
    out.cx = sx / sw / W; out.cy = sy / sw / H;
    const pts = [[1 / 3, 1 / 3], [2 / 3, 1 / 3], [1 / 3, 2 / 3], [2 / 3, 2 / 3]], names = ['upper left', 'upper right', 'lower left', 'lower right'];
    let bi = 0, bd = 9; pts.forEach((p, k) => { const dd = Math.hypot((out.cx - p[0]) * W, (out.cy - p[1]) * H) / Math.hypot(W, H); if (dd < bd) { bd = dd; bi = k; } });
    out.thirds = { dist: bd, name: names[bi] }; out.centreDist = Math.hypot((out.cx - 0.5) * W, (out.cy - 0.5) * H) / Math.hypot(W, H);
    const edge = (fn, len) => { let k = 0; for (let t = 0; t < len; t++) if (fn(t) > 0.5) k++; return k / len; };
    out.contact = { left: edge(t => mask[t * W], H) > 0.15, right: edge(t => mask[t * W + W - 1], H) > 0.15, top: edge(t => mask[t], W) > 0.15, bottom: edge(t => mask[(H - 1) * W + t], W) > 0.15 };
    const sL = sub.L / cnt, bL = bg.L / bg.n;
    out.meanL = sL; out.meanC = sub.C / cnt; out.bgL = bL; out.bgC = bg.C / bg.n;
    out.lumSep = Math.log2((sub.yl / cnt) / (bg.yl / bg.n));
    out.de = deOK([sa[0] / cnt, sa[1] / cnt, sa[2] / cnt], [ba[0] / bg.n, ba[1] / bg.n, ba[2] / bg.n]);
    let se = 0, sn = 0, be = 0, bn = 0;
    for (let b = 0; b < blockCov.length; b++) { const f = blockCov[b] / blockN[b]; if (f >= 0.5) { se += sharp.e[b]; sn++; } else if (f <= 0.1) { be += sharp.e[b]; bn++; } }
    out.subjSharp = sn ? se / sn : null; out.bgSharp = bn ? be / bn : null;
    out.sharpVsBest = sn && sharp.p95 > 0 ? (se / sn) / sharp.p95 : null;
    out.paletteS = palette(trimSamples(SS), 4); out.paletteB = palette(trimSamples(BS), 4);
    return out;
  }

  /* Overlay builders: return ImageData the same size as px. */
  const ramp = (stops, t) => {
    t = Math.max(0, Math.min(1, t)) * (stops.length - 1); const i = Math.min(stops.length - 2, Math.floor(t)), f = t - i;
    return stops[i].map((v, k) => v + (stops[i + 1][k] - v) * f);
  };
  const HEAT = [[18, 12, 40], [64, 24, 110], [160, 40, 110], [235, 100, 60], [252, 200, 80], [255, 250, 200]];
  function overlay(px, R, mode, mask) {
    const out = new ImageData(px.width, px.height), s = px.data, o = out.data, N = px.width * px.height;
    const zc = ZONE_COLORS.map(h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]);
    for (let i = 0, p = 0; i < N; i++, p += 4) {
      const r = s[p], gg = s[p + 1], b = s[p + 2]; let rr = r, g2 = gg, bb = b;
      const y = Math.round(r * 0.2126 + gg * 0.7152 + b * 0.0722);
      if (mode === 'zones') { const c = zc[ZONE_LUT[y]]; rr = c[0]; g2 = c[1]; bb = c[2]; }
      else if (mode === 'clip') {
        rr = r * 0.55; g2 = gg * 0.55; bb = b * 0.55;
        if (r >= 254 || gg >= 254 || b >= 254) { rr = 255; g2 = 40; bb = 40; }
        else if (r <= 2 && gg <= 2 && b <= 2) { rr = 40; g2 = 90; bb = 255; }
      } else if (mode === 'subject' && mask) {
        const m = Math.max(0, Math.min(1, (mask[i] - 0.3) / 0.4)), dim = 0.22, gry = y * 0.5;
        rr = r * m + (gry + r * dim * 0.4) * (1 - m) * 0.55; g2 = gg * m + (gry + gg * dim * 0.4) * (1 - m) * 0.55; bb = b * m + (gry + b * dim * 0.4) * (1 - m) * 0.55;
      } else if (mode === 'saliency' && mask) {
        const c = ramp(HEAT, mask[i]); rr = y * 0.35 + c[0] * 0.65; g2 = y * 0.35 + c[1] * 0.65; bb = y * 0.35 + c[2] * 0.65;
      }
      o[p] = rr; o[p + 1] = g2; o[p + 2] = bb; o[p + 3] = 255;
    }
    if (mode === 'sharp' && R.sharp) {
      const sh = R.sharp, W = px.width, H = px.height, top = Math.max(1, sh.p95);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const i = y * W + x, p = i * 4, v = sh.e[((y / sh.bs) | 0) * sh.cols + ((x / sh.bs) | 0)] / top, c = ramp(HEAT, Math.pow(Math.min(1, v), 0.7)), gy = s[p + 1] * 0.45;
        o[p] = gy + c[0] * 0.55; o[p + 1] = gy + c[1] * 0.55; o[p + 2] = gy + c[2] * 0.55; o[p + 3] = 255;
      }
    }
    return out;
  }

  g.Analysis = { ZONE_EDGES, ZONE_NAMES, ZONE_COLORS, ZONE_LUT, LIN, rgbToOK, okToRGB, hex, deOK, kmeans, finishPalette, palette, analyzePixels, sharpness, subjectStats, overlay, median, newSamples, pushSample, trimSamples, VEC, PCOLS };
})(window);
