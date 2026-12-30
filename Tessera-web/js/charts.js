'use strict';
/* Canvas drawing for scopes and small plots. Colours come from CSS variables so the UI theme stays in one place. */
(function (g) {
  const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  function setup(c, w, h) {
    const d = Math.min(2, window.devicePixelRatio || 1);
    c.width = Math.round(w * d); c.height = Math.round(h * d); c.style.aspectRatio = w + ' / ' + h;
    const x = c.getContext('2d'); x.setTransform(d, 0, 0, d, 0, 0); return x;
  }
  const oklch = (L, C, H) => `oklch(${L} ${C} ${H})`;

  function histogram(c, R, mode) {
    const w = 600, h = 190, x = setup(c, w, h);
    x.fillStyle = css('--scope-bg'); x.fillRect(0, 0, w, h);
    x.strokeStyle = css('--scope-grid'); x.lineWidth = 1;
    for (let i = 0; i <= 4; i++) { const px = Math.round(i / 4 * (w - 1)) + 0.5; x.beginPath(); x.moveTo(px, 0); x.lineTo(px, h); x.stroke(); }
    const series = mode === 'luma' ? [[R.hist.y, 'rgba(235,235,235,0.85)']] : [[R.hist.r, 'rgba(255,60,60,0.8)'], [R.hist.g, 'rgba(60,220,90,0.8)'], [R.hist.b, 'rgba(70,110,255,0.85)']];
    let max = 1; for (const [hh] of series) { const s = Array.from(hh).sort((a, b) => a - b); max = Math.max(max, s[Math.floor(s.length * 0.985)]); }
    x.globalCompositeOperation = mode === 'luma' ? 'source-over' : 'lighter';
    for (const [hh, col] of series) {
      x.fillStyle = col; x.beginPath(); x.moveTo(0, h);
      for (let i = 0; i < 256; i++) { const v = Math.min(1, Math.sqrt(hh[i] / max)); x.lineTo(i / 255 * w, h - v * (h - 4)); }
      x.lineTo(w, h); x.closePath(); x.fill();
    }
    x.globalCompositeOperation = 'source-over';
    x.fillStyle = css('--muted'); x.font = '11px ' + css('--mono'); x.textBaseline = 'top';
    ['0', '25', '50', '75', '100'].forEach((t, i) => { x.textAlign = i === 0 ? 'left' : i === 4 ? 'right' : 'center'; x.fillText(t, i / 4 * w + (i === 0 ? 4 : i === 4 ? -4 : 0), 4); });
  }

  function waveform(c, R) {
    const P = Analysis.PCOLS, rows = 180, w = P * 3 + 4, x = setup(c, w, rows);
    x.fillStyle = css('--scope-bg'); x.fillRect(0, 0, w, rows);
    const id = x.createImageData(w, rows), d = id.data;
    for (let i = 3; i < d.length; i += 4) d[i] = 255;
    const bg = [12, 12, 12];
    for (let i = 0; i < d.length; i += 4) { d[i] = bg[0]; d[i + 1] = bg[1]; d[i + 2] = bg[2]; }
    const chans = [[R.par.r, [255, 70, 70]], [R.par.g, [70, 230, 100]], [R.par.b, [90, 130, 255]]];
    chans.forEach(([grid, col], k) => {
      let max = 1; for (let i = 0; i < grid.length; i++) if (grid[i] > max) max = grid[i];
      const lm = Math.log(1 + max * 0.25);
      for (let r = 0; r < 256; r++) for (let cc = 0; cc < P; cc++) {
        const v = grid[r * P + cc]; if (!v) continue;
        const t = Math.min(1, Math.log(1 + v) / lm), yy = Math.min(rows - 1, Math.round(r / 255 * (rows - 1))), xx = k * (P + 2) + cc, o = (yy * w + xx) * 4;
        d[o] = Math.min(255, d[o] + col[0] * t); d[o + 1] = Math.min(255, d[o + 1] + col[1] * t); d[o + 2] = Math.min(255, d[o + 2] + col[2] * t);
      }
    });
    const tmp = document.createElement('canvas'); tmp.width = w; tmp.height = rows; tmp.getContext('2d').putImageData(id, 0, 0);
    x.imageSmoothingEnabled = false; x.drawImage(tmp, 0, 0, w, rows);
    x.strokeStyle = 'rgba(255,255,255,0.14)'; x.lineWidth = 1;
    [0, 0.25, 0.5, 0.75, 1].forEach(f => { const yy = Math.round(f * (rows - 1)) + 0.5; x.beginPath(); x.moveTo(0, yy); x.lineTo(w, yy); x.stroke(); });
  }

  function vectorscope(c, R, colMode) {
    const S = 300, cx = S / 2, rad = S / 2 - 18, x = setup(c, S, S), V = Analysis.VEC;
    x.fillStyle = css('--scope-bg'); x.fillRect(0, 0, S, S);
    /* optional colour: the same BT.709 Cb/Cr to RGB maths as the plot, so each colour sits where it would plot */
    const cbcrRGB = (cb, cr, yy) => { const r = yy + 1.5748 * cr, b = yy + 1.8556 * cb, g = (yy - 0.2126 * r - 0.0722 * b) / 0.7152, q = v => Math.max(0, Math.min(255, Math.round(v * 255))); return [q(r), q(g), q(b)]; };
    if (colMode === 'bg') {
      const img = x.getImageData(0, 0, c.width, c.height), k = c.width / S, d = img.data;
      for (let py = 0; py < c.height; py++) for (let pxl = 0; pxl < c.width; pxl++) {
        const dx = (pxl + 0.5) / k - cx, dy = (py + 0.5) / k - cx, rr = Math.hypot(dx, dy); if (rr > rad) continue;
        const col = cbcrRGB(dx / rad * 0.5, -dy / rad * 0.5, 0.5), i = (py * c.width + pxl) * 4, a = 0.34;
        d[i] = d[i] * (1 - a) + col[0] * a; d[i + 1] = d[i + 1] * (1 - a) + col[1] * a; d[i + 2] = d[i + 2] * (1 - a) + col[2] * a;
      }
      x.putImageData(img, 0, 0);
    }
    let max = 1; for (let i = 0; i < R.vec.length; i++) if (R.vec[i] > max) max = R.vec[i];
    const lm = Math.log(1 + max * 0.3), cell = (rad * 2) / V;
    for (let gy = 0; gy < V; gy++) for (let gx = 0; gx < V; gx++) {
      const v = R.vec[gy * V + gx]; if (!v) continue;
      const t = Math.min(1, Math.log(1 + v) / lm), px = cx + (gx + 0.5 - V / 2) * cell, py = cx + (gy + 0.5 - V / 2) * cell;
      if (Math.hypot(px - cx, py - cx) > rad * 1.42) continue;
      x.fillStyle = `rgba(160,235,190,${0.18 + 0.82 * t})`; x.fillRect(px - cell * 0.6, py - cell * 0.6, cell * 1.2, cell * 1.2);
    }
    if (colMode === 'rim') {
      for (let deg = 0; deg < 360; deg += 1) {
        const a0 = deg * Math.PI / 180, a1 = (deg + 1.3) * Math.PI / 180, col = cbcrRGB(Math.cos(a0) * 0.36, Math.sin(a0) * 0.36, 0.5);
        x.strokeStyle = `rgb(${col[0]},${col[1]},${col[2]})`; x.lineWidth = 7; x.beginPath(); x.arc(cx, cx, rad + 6, -a0, -a1, true); x.stroke();
      }
    }
    x.strokeStyle = 'rgba(255,255,255,0.22)'; x.lineWidth = 1;
    x.beginPath(); x.arc(cx, cx, rad, 0, 7); x.stroke(); x.beginPath(); x.arc(cx, cx, rad * 0.5, 0, 7); x.stroke();
    x.beginPath(); x.moveTo(cx - rad, cx); x.lineTo(cx + rad, cx); x.moveTo(cx, cx - rad); x.lineTo(cx, cx + rad); x.stroke();
    const ang = 123 * Math.PI / 180; x.strokeStyle = 'rgba(255,190,120,0.8)'; x.setLineDash([4, 3]);
    x.beginPath(); x.moveTo(cx, cx); x.lineTo(cx + Math.cos(ang) * rad, cx - Math.sin(ang) * rad); x.stroke(); x.setLineDash([]);
    const prim = { R: [1, 0, 0], Y: [1, 1, 0], G: [0, 1, 0], C: [0, 1, 1], B: [0, 0, 1], M: [1, 0, 1] };
    x.font = '10px ' + css('--mono'); x.textAlign = 'center'; x.textBaseline = 'middle';
    for (const k in prim) {
      const [r, gg, b] = prim[k].map(v => v * 0.75), y = 0.2126 * r + 0.7152 * gg + 0.0722 * b, cb = (b - y) / 1.8556, cr = (r - y) / 1.5748;
      const px = cx + cb / 0.5 * rad, py = cx - cr / 0.5 * rad;
      x.strokeStyle = 'rgba(255,255,255,0.55)'; x.strokeRect(px - 6, py - 6, 12, 12); x.fillStyle = 'rgba(255,255,255,0.7)'; x.fillText(k, px, py + 0.5);
    }
  }

  function hueWheel(c, R) {
    const S = 260, cx = S / 2, x = setup(c, S, S), inner = 46, outer = 98, hue = R.color.hue;
    x.clearRect(0, 0, S, S);
    x.strokeStyle = css('--line'); x.lineWidth = 1; x.beginPath(); x.arc(cx, cx, inner, 0, 7); x.stroke(); x.beginPath(); x.arc(cx, cx, outer, 0, 7); x.stroke();
    let max = 0; for (let i = 0; i < 72; i++) max = Math.max(max, hue[i]); max = max || 1;
    for (let i = 0; i < 72; i++) {
      const t = Math.sqrt(hue[i] / max), a0 = (i * 5) * Math.PI / 180, a1 = ((i + 1) * 5 - 0.6) * Math.PI / 180, r1 = inner + 2 + t * (outer - inner - 2);
      x.fillStyle = oklch(0.74, 0.14, i * 5 + 2.5); x.beginPath(); x.arc(cx, cx, inner + 2, -a0, -a1, true); x.arc(cx, cx, r1, -a1, -a0, false); x.closePath(); x.fill();
    }
    x.font = '10px ' + css('--mono'); x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = css('--muted');
    [['R', 29], ['Y', 110], ['G', 142], ['C', 195], ['B', 264], ['M', 328]].forEach(([t, h]) => { const a = h * Math.PI / 180; x.fillText(t, cx + Math.cos(a) * (outer + 12), cx - Math.sin(a) * (outer + 12)); });
  }

  /* a-b plane. series: [{name, color, shape:'circle'|'square', pts:[{a,b,L,label}]}] */
  function tintPlot(c, series) {
    let m = 0; series.forEach(s => s.pts.forEach(p => { if (p) m = Math.max(m, Math.hypot(p.a, p.b)); }));
    const range = Math.max(0.06, m * 1.25), S = 240, cx = S / 2, scale = (S / 2 - 22) / range, x = setup(c, S, S);
    x.clearRect(0, 0, S, S); x.strokeStyle = css('--line'); x.lineWidth = 1;
    [1 / 3, 2 / 3, 1].forEach(f => { x.beginPath(); x.arc(cx, cx, range * f * scale, 0, 7); x.stroke(); });
    x.beginPath(); x.moveTo(8, cx); x.lineTo(S - 8, cx); x.moveTo(cx, 8); x.lineTo(cx, S - 8); x.stroke();
    x.fillStyle = css('--muted'); x.font = '10px ' + css('--mono'); x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText('yellow', cx, 10); x.fillText('blue', cx, S - 8); x.textAlign = 'left'; x.fillText('red', S - 30, cx - 9); x.textAlign = 'right'; x.fillText('green', 38, cx - 9);
    for (const s of series) {
      const pts = s.pts.filter(Boolean);
      x.strokeStyle = s.color; x.lineWidth = 1.5; x.setLineDash(s.dash || []); x.beginPath();
      pts.forEach((p, i) => { const px = cx + p.a * scale, py = cx - p.b * scale; i ? x.lineTo(px, py) : x.moveTo(px, py); }); x.stroke(); x.setLineDash([]);
      pts.forEach(p => {
        const px = cx + p.a * scale, py = cx - p.b * scale; x.fillStyle = s.fill ? s.fill(p) : s.color; x.strokeStyle = s.color; x.lineWidth = 1.5;
        x.beginPath(); if (s.shape === 'square') x.rect(px - 5, py - 5, 10, 10); else if (s.shape === 'triangle') { x.moveTo(px, py - 6.5); x.lineTo(px + 6, py + 5); x.lineTo(px - 6, py + 5); x.closePath(); } else if (s.shape === 'diamond') { x.moveTo(px, py - 7); x.lineTo(px + 6.5, py); x.lineTo(px, py + 7); x.lineTo(px - 6.5, py); x.closePath(); } else x.arc(px, py, 5.5, 0, 7); x.fill(); x.stroke();
        if (p.label) { x.fillStyle = css('--text'); x.font = '10px ' + css('--mono'); x.textAlign = 'center'; x.fillText(p.label, px, py - 12); }
      });
    }
  }

  function lumaCurve(c, items) {
    const w = 600, h = 150, x = setup(c, w, h); x.fillStyle = css('--scope-bg'); x.fillRect(0, 0, w, h);
    x.strokeStyle = css('--scope-grid'); for (let i = 0; i <= 4; i++) { const px = Math.round(i / 4 * (w - 1)) + 0.5; x.beginPath(); x.moveTo(px, 0); x.lineTo(px, h); x.stroke(); }
    let max = 1; for (const it of items) { const s = Array.from(it.hist).sort((a, b) => a - b); max = Math.max(max, s[Math.floor(s.length * 0.985)]); }
    for (const it of items) {
      x.beginPath(); for (let i = 0; i < 256; i++) { const v = Math.min(1, Math.sqrt(it.hist[i] / max)); const px = i / 255 * w, py = h - v * (h - 4); i ? x.lineTo(px, py) : x.moveTo(px, py); }
      x.strokeStyle = it.color; x.lineWidth = 2; x.stroke(); x.lineTo(w, h); x.lineTo(0, h); x.closePath(); x.fillStyle = it.color.replace('rgb', 'rgba').replace(')', ',0.12)'); x.fill();
    }
  }

  function spark(c, hist, w, h) {
    const x = setup(c, w, h); let max = 1; const s = Array.from(hist).sort((a, b) => a - b); max = Math.max(1, s[Math.floor(s.length * 0.985)]);
    x.fillStyle = 'rgba(235,235,235,0.75)'; x.beginPath(); x.moveTo(0, h);
    for (let i = 0; i < 256; i += 2) x.lineTo(i / 255 * w, h - Math.min(1, Math.sqrt(hist[i] / max)) * (h - 1)); x.lineTo(w, h); x.closePath(); x.fill();
  }
  g.Charts = { histogram, waveform, vectorscope, hueWheel, tintPlot, lumaCurve, spark, oklch };
})(window);
