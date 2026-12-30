'use strict';
/* Pipeline: file -> analysed result object. Album statistics on top of per-photo metrics. */
(function (g) {
  const MAXDIM = 900;
  let seq = 0;

  async function decode(file) {
    const url = URL.createObjectURL(file), img = new Image(); img.src = url;
    try { await img.decode(); } catch (e) { URL.revokeObjectURL(url); throw new Error('Could not read ' + file.name + ' as an image'); }
    return { img, url };
  }
  function toCanvas(img) {
    const nw = img.naturalWidth, nh = img.naturalHeight, s = Math.min(1, MAXDIM / Math.max(nw, nh));
    const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(nw * s)); c.height = Math.max(1, Math.round(nh * s));
    const x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(img, 0, 0, c.width, c.height);
    return { c, x, nw, nh };
  }
  function thumbOf(canvas, long) {
    const s = long / Math.max(canvas.width, canvas.height), t = document.createElement('canvas');
    t.width = Math.round(canvas.width * s); t.height = Math.round(canvas.height * s);
    const x = t.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(canvas, 0, 0, t.width, t.height); return t.toDataURL('image/jpeg', 0.82);
  }

  async function analyzeFile(file, opts) {
    opts = opts || {};
    const buf = await file.arrayBuffer(), meta = Exif.parse(buf), { img, url } = await decode(file), { c, x, nw, nh } = toCanvas(img);
    const px = x.getImageData(0, 0, c.width, c.height), P = Analysis.analyzePixels(px);
    const sharp = Analysis.sharpness(P._a.Y8, P.W, P.H);
    const sal = await Saliency.detect(c);
    const subject = Analysis.subjectStats(P, px.data, sal.mask, sharp); subject.engine = sal.engine; subject.ms = sal.ms;
    const mask = new Uint8Array(P.W * P.H); for (let i = 0; i < mask.length; i++) mask[i] = Math.round(sal.mask[i] * 255);
    const R = {
      id: ++seq, name: file.name, bytes: file.size, nw, nh, aw: P.W, ah: P.H, url, exif: meta.exif, icc: meta.icc, captured: Exif.captureTime(meta.exif),
      hist: P.hist, tone: P.tone, zones: P.zones, regions: P.regions, clip: P.clip, color: P.color, vec: P.vec, par: P.par, palette: P.palette, samples: P.samples,
      sharp, subject, mask, thumb: thumbOf(c, 360), px, label: opts.label || null
    };
    R.m = metricsOf(R);
    return R;
  }
  /* Re-create pixels for a stored result (album items drop them to save memory). */
  async function ensurePixels(R) {
    if (R.px) return R.px;
    const img = new Image(); img.src = R.url; await img.decode(); const { c, x } = toCanvas(img);
    R.px = x.getImageData(0, 0, c.width, c.height); return R.px;
  }

  const METRICS = [
    { k: 'bright', g: 'tone', w: 0.6, label: 'Brightness', sub: 'median L', floor: 2.0, up: 'brighter', down: 'darker' },
    { k: 'contrast', g: 'tone', label: 'Contrast', sub: 'P95 – P5 of L', floor: 3.0, up: 'more contrast', down: 'flatter' },
    { k: 'black', g: 'tone', label: 'Black point', sub: 'P1 of L', floor: 2.0, up: 'lifted blacks', down: 'deeper blacks' },
    { k: 'white', g: 'tone', label: 'White point', sub: 'P99 of L', floor: 2.5, up: 'brighter whites', down: 'dimmer whites' },
    { k: 'chroma', g: 'colour', w: 0.7, label: 'Colourfulness', sub: 'mean chroma ×100', floor: 1.2, up: 'more colourful', down: 'more muted' },
    { k: 'warmth', g: 'colour', w: 0.6, label: 'Warmth', sub: 'warm − cool hue share, %', floor: 10, up: 'warmer', down: 'cooler' },
    { k: 'shA', g: 'tint', label: 'Shadow tint a', sub: 'green ← → red', floor: 0.7, up: 'shadows redder', down: 'shadows greener' },
    { k: 'shB', g: 'tint', label: 'Shadow tint b', sub: 'blue ← → yellow', floor: 0.7, up: 'shadows yellower', down: 'shadows bluer' },
    { k: 'hiA', g: 'tint', label: 'Highlight tint a', sub: 'green ← → red', floor: 0.7, up: 'highlights redder', down: 'highlights greener' },
    { k: 'hiB', g: 'tint', label: 'Highlight tint b', sub: 'blue ← → yellow', floor: 0.7, up: 'highlights yellower', down: 'highlights bluer' },
    { k: 'palFit', g: 'palette', label: 'Palette fit', sub: 'mean ΔE to album palette', floor: 1.5, up: 'palette strays from the album', down: 'closer to album palette', w: 1.5 },
    { k: 'subjL', g: 'subject', w: 0.5, label: 'Subject brightness', sub: 'subject mean L', floor: 3.0, up: 'brighter subject', down: 'darker subject' },
    { k: 'subjC', g: 'subject', w: 0.5, label: 'Subject colour', sub: 'subject chroma ×100', floor: 1.5, up: 'more colourful subject', down: 'more muted subject' },
  ];
  const GROUPS = [{ k: 'tone', label: 'Tone' }, { k: 'colour', label: 'Colour' }, { k: 'tint', label: 'Tint' }, { k: 'palette', label: 'Palette' }, { k: 'subject', label: 'Subject' }];
  function metricsOf(R) {
    const c = R.color, t = c.tints, s = R.subject;
    return {
      bright: c.Lmed * 100, contrast: (c.Lp95 - c.Lp5) * 100, black: c.Lp1 * 100, white: c.Lp99 * 100, chroma: c.Cmean * 100, warmth: c.warmth * 100,
      shA: t.shadows ? t.shadows.a * 100 : null, shB: t.shadows ? t.shadows.b * 100 : null, hiA: t.highlights ? t.highlights.a * 100 : null, hiB: t.highlights ? t.highlights.b * 100 : null,
      palFit: null, subjL: s.valid ? s.meanL * 100 : null, subjC: s.valid ? s.meanC * 100 : null,
    };
  }

  const T_CHECK = 1.6, T_OFF = 2.4;
  /* refIds: starred photos. When present they define the target look (palette and medians); spread still comes from the whole album. */
  function albumAnalyse(list, refIds, off) {
    const refs = refIds && refIds.length ? list.filter(r => refIds.includes(r.id)) : [], base = refs.length ? refs : list;
    const out = { n: list.length, med: {}, sigma: {}, palette: [], refN: refs.length };
    if (!list.length) return out;
    let total = 0; base.forEach(r => total += Math.ceil(r.samples.n / Math.max(1, Math.floor(r.samples.n / 500))));
    const pooled = Analysis.newSamples(total);
    base.forEach(r => { const st = Math.max(1, Math.floor(r.samples.n / 500)); for (let i = 0; i < r.samples.n; i += st) Analysis.pushSample(pooled, [r.samples.lab[i * 3], r.samples.lab[i * 3 + 1], r.samples.lab[i * 3 + 2]], r.samples.rgb[i * 3], r.samples.rgb[i * 3 + 1], r.samples.rgb[i * 3 + 2]); });
    out.palette = Analysis.finishPalette(Analysis.kmeans(Analysis.trimSamples(pooled), 8), 8, 3);
    const pal = out.palette.map(p => p.lab);
    list.forEach(r => {
      const st = Math.max(1, Math.floor(r.samples.n / 500)); let sum = 0, n = 0;
      for (let i = 0; i < r.samples.n; i += st) {
        const L = r.samples.lab[i * 3], a = r.samples.lab[i * 3 + 1], b = r.samples.lab[i * 3 + 2]; let best = 1e9;
        for (const p of pal) { const d = (L - p[0]) ** 2 + (a - p[1]) ** 2 + (b - p[2]) ** 2; if (d < best) best = d; }
        sum += Math.sqrt(best); n++;
      }
      r.m.palFit = n ? sum / n * 100 : null;
    });
    for (const M of METRICS) {
      const vals = list.map(r => r.m[M.k]).filter(v => v !== null && v !== undefined), rv = base.map(r => r.m[M.k]).filter(v => v !== null && v !== undefined);
      if (!vals.length || !rv.length) { out.med[M.k] = null; out.sigma[M.k] = M.floor; continue; }
      const med = Analysis.median(vals), mad = Analysis.median(vals.map(v => Math.abs(v - med)));
      out.med[M.k] = Analysis.median(rv); out.sigma[M.k] = Math.max(1.4826 * mad, M.floor);
    }
    list.forEach(r => {
      r.z = {}; r.delta = {};
      for (const M of METRICS) {
        const v = r.m[M.k]; if (v === null || v === undefined || out.med[M.k] === null) { r.z[M.k] = null; continue; }
        const z = (v - out.med[M.k]) / out.sigma[M.k]; r.z[M.k] = Math.max(-6, Math.min(6, z)); r.delta[M.k] = v - out.med[M.k];
      }
    });
    out.small = list.length < 5;
    applyDrift(list, out, off);
    return out;
  }
  /* Drift and reasons from the stored z-scores. off: a Set of group keys to leave out. Cheap, so the group switches can call it alone. */
  function applyDrift(list, info, off) {
    const skip = off && off.size ? off : null;
    list.forEach(r => {
      let sw = 0, sz = 0;
      for (const M of METRICS) {
        if (skip && skip.has(M.g) || r.z[M.k] === null || r.z[M.k] === undefined) continue;
        const w = M.w === undefined ? 1 : M.w; sw += w; sz += w * r.z[M.k] ** 2;
      }
      r.drift = sw ? Math.sqrt(sz / sw) : 0;
      r.reasons = METRICS.filter(M => !(skip && skip.has(M.g)) && r.z[M.k] !== null && r.z[M.k] !== undefined && Math.abs(r.z[M.k]) >= 1.2 && !(M.k === 'palFit' && r.z[M.k] < 0))
        .sort((a, b) => Math.abs(r.z[b.k]) - Math.abs(r.z[a.k])).slice(0, 3)
        .map(M => ({ k: M.k, z: r.z[M.k], delta: r.delta[M.k], text: (r.z[M.k] > 0 ? M.up : M.down) }));
    });
    info.mixed = info.refN ? null : mixedOf(list, skip);
    return info;
  }
  /* Looks for an album that falls into two clear groups on brightness, colourfulness or warmth (day and night, colour and mono). */
  function mixedOf(list, skip) {
    const n = list.length; if (n < 6) return null;
    const minK = Math.max(3, Math.ceil(n * 0.2)), sd = a => { const m = a.reduce((x, y) => x + y, 0) / a.length; return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / a.length); };
    let best = null;
    for (const k of ['bright', 'chroma', 'warmth']) {
      const M = METRICS.find(m => m.k === k); if (skip && skip.has(M.g)) continue;
      const v = list.map(r => r.m[k]).filter(x => x !== null && x !== undefined).sort((a, b) => a - b); if (v.length < 6) continue;
      let cut = -1, gap = 0; for (let i = minK; i <= v.length - minK; i++) { if (v[i] - v[i - 1] > gap) { gap = v[i] - v[i - 1]; cut = i; } }
      if (cut < 0) continue;
      const A = v.slice(0, cut), B = v.slice(cut), w = Math.max(sd(A), sd(B), M.floor), sep = gap / w;
      if (sep >= 3 && (!best || sep > best.sep)) best = { k, label: M.label, a: B.length, b: A.length, sep };
    }
    return best;
  }
  function statusOf(r, sens) {
    const s = sens || 1; if (r.drift >= T_OFF / s) return 'off'; if (r.drift >= T_CHECK / s) return 'check'; return 'ok';
  }
  const fmtDelta = (v, d) => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(d === undefined ? 1 : d);

  g.Core = { analyzeFile, ensurePixels, METRICS, GROUPS, applyDrift, albumAnalyse, statusOf, fmtDelta, T_CHECK, T_OFF };
})(window);
