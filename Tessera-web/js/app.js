'use strict';
(function () {
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const pct = (v, d) => (v * 100).toFixed(d || 0) + '%';
  const MAXC = 4, CMPC = ['rgb(110,168,254)', 'rgb(255,170,70)', 'rgb(120,210,150)', 'rgb(235,120,200)'], CMPS = ['circle', 'square', 'triangle', 'diamond'], LET = 'ABCD';
  const ZN = Analysis.ZONE_NAMES, tick = () => new Promise(r => setTimeout(r, 0));
  const S = { mode: 'photo', cur: null, view: 'orig', scope: 'hist', histMode: 'rgb', guides: {}, album: [], info: null, sens: 1, sort: 'name', sel: [], tab: 'grid', focus: null, multi: false, stars: new Set(), busy: false, dragId: null };

  function toast(msg) {
    const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; document.body.appendChild(t); setTimeout(() => t.remove(), 1800);
  }
  async function copy(text) { try { await navigator.clipboard.writeText(text); toast('Copied ' + text); } catch (e) { toast(text); } }

  /* ---------- about ---------- */
  const VERSION = '1.0';
  document.title = 'Tessera ' + VERSION; $('verTag').textContent = 'v' + VERSION; $('aboutVer').textContent = VERSION;
  const dlg = $('aboutDlg');
  $('aboutBtn').onclick = () => { if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', ''); };
  $('aboutClose').onclick = () => dlg.close();
  dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });

  /* ---------- engine status ---------- */
  Saliency.onState((st, err) => {
    $('engineDot').className = 'dot ' + (st === 'ready' ? 'ready' : st === 'failed' ? 'failed' : 'loading');
    $('engineText').textContent = st === 'ready' ? 'Subject model: U²-Netp, on-device' : st === 'failed' ? 'Subject model unavailable, using colour-contrast fallback' : 'Subject model: loading';
    $('engine').title = st === 'failed' && err ? String(err.message || err) : 'Subject detection engine';
  });

  /* ---------- mode switching ---------- */
  function setMode(m) {
    S.mode = m;
    $('photoView').hidden = m !== 'photo'; $('albumView').hidden = m !== 'album';
    $('tab-photo').setAttribute('aria-selected', m === 'photo'); $('tab-album').setAttribute('aria-selected', m === 'album');
    if (m === 'photo') showFocus().then(() => requestAnimationFrame(fitFrame));
    else renderAlbum();
  }
  $('tab-photo').onclick = () => setMode('photo'); $('tab-album').onclick = () => setMode('album');

  /* ---------- photo mode ---------- */
  /* One shared library: the Photo tab analyses S.focus, the photo most recently picked in the album. */
  let focusTok = 0;
  async function showFocus() {
    const tok = ++focusTok, R = getR(S.focus) || null;
    if (S.cur && S.cur !== R) { S.cur._f = null; if (S.cur.px && getR(S.cur.id)) S.cur.px = null; }
    if (!R) { S.cur = null; $('photoView').classList.add('empty'); $('film').hidden = true; $('nav').hidden = true; $('fname').textContent = ''; $('starBtn').hidden = true; return; }
    if (S.cur !== R) PR.pt = null;
    if (S.cur !== R) { try { await Core.ensurePixels(R); } catch (e) { toast('Could not reopen ' + R.name); console.error(e); return; } if (tok !== focusTok) return; R._f = null; S.view = 'orig'; syncSeg('viewSeg', 'v', 'orig'); }
    S.cur = R; $('photoView').classList.remove('empty'); renderPhoto(); renderFilm();
  }
  function setFocus(id) { S.focus = id; if (!S.multi) S.sel = [id]; if (S.mode === 'photo') showFocus(); }
  function stepFocus(d) { const n = S.album.length; if (n < 2) return; const i = Math.max(0, S.album.findIndex(r => r.id === S.focus)); setFocus(S.album[(i + d + n) % n].id); }
  function renderFilm() {
    const n = S.album.length, f = $('film'); f.hidden = n < 2; $('nav').hidden = n < 2; if (n < 2) return;
    f.innerHTML = S.album.map(r => `<button data-f="${r.id}" aria-current="${r.id === S.focus}" title="${esc(r.name)}"><img src="${r.thumb}" alt="${esc(r.name)}" draggable="false">${S.stars.has(r.id) ? '<span class="fs" title="Reference photo">★</span>' : ''}<span class="sd ${stat(r)}"></span></button>`).join('');
    const cur = f.querySelector('[aria-current="true"]'); if (cur) { const l = cur.offsetLeft - f.clientWidth / 2 + cur.offsetWidth / 2; f.scrollLeft = Math.max(0, l); }
    requestAnimationFrame(fitFrame);
  }
  $('film').addEventListener('wheel', e => { const f = $('film'); if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && f.scrollWidth > f.clientWidth) { f.scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false });
  $('film').addEventListener('click', e => { const b = e.target.closest('[data-f]'); if (b) setFocus(+b.dataset.f); });
  $('starBtn').onclick = () => { if (S.cur) toggleStar(S.cur.id); };
  $('prevP').onclick = () => stepFocus(-1); $('nextP').onclick = () => stepFocus(1);
  window.addEventListener('keydown', e => {
    if (S.mode !== 'photo' || dlg.open || e.altKey || e.ctrlKey || e.metaKey || /^(INPUT|SELECT|TEXTAREA)$/.test((e.target.tagName || ''))) return;
    if (e.key === 'ArrowLeft') { e.preventDefault(); stepFocus(-1); } else if (e.key === 'ArrowRight') { e.preventDefault(); stepFocus(1); }
  });
  function maskF(R) { if (!R._f) { R._f = new Float32Array(R.mask.length); for (let i = 0; i < R.mask.length; i++) R._f[i] = R.mask[i] / 255; } return R._f; }
  function syncSeg(id, key, val) { document.querySelectorAll('#' + id + ' button').forEach(b => b.setAttribute('aria-pressed', b.dataset[key] === val)); }

  function fitFrame() {
    const R = S.cur; if (!R) return; const vp = $('viewport'), cw = vp.clientWidth - 22, ch = vp.clientHeight - 22; if (cw < 10 || ch < 10) return;
    const s = Math.min(cw / R.aw, ch / R.ah), f = $('frame'); f.style.width = Math.floor(R.aw * s) + 'px'; f.style.height = Math.floor(R.ah * s) + 'px';
  }
  function renderView() {
    const R = S.cur, cv = $('view'); cv.width = R.aw; cv.height = R.ah; fitFrame();
    const ctx = cv.getContext('2d');
    ctx.putImageData(S.view === 'orig' ? R.px : Analysis.overlay(R.px, R, S.view, maskF(R)), 0, 0);
    renderGuides(); renderLegend();
  }
  function renderGuides() {
    const R = S.cur, g = S.guides, ln = (x1, y1, x2, y2, c, d) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c || 'rgba(255,255,255,.75)'}" stroke-width="1.3" vector-effect="non-scaling-stroke" ${d ? 'stroke-dasharray="6 5"' : ''}/>`;
    let out = '';
    if (g.thirds) out += ln(333.3, 0, 333.3, 1000) + ln(666.7, 0, 666.7, 1000) + ln(0, 333.3, 1000, 333.3) + ln(0, 666.7, 1000, 666.7);
    if (g.golden) out += ln(381.97, 0, 381.97, 1000, 'rgba(255,210,120,.85)') + ln(618.03, 0, 618.03, 1000, 'rgba(255,210,120,.85)') + ln(0, 381.97, 1000, 381.97, 'rgba(255,210,120,.85)') + ln(0, 618.03, 1000, 618.03, 'rgba(255,210,120,.85)');
    if (g.diag) out += ln(0, 0, 1000, 1000, null, true) + ln(1000, 0, 0, 1000, null, true);
    const s = R.subject;
    if (g.subject && s.valid) {
      const b = s.bbox, c = '#6ea8fe';
      out += `<rect x="${b.x0 * 1000}" y="${b.y0 * 1000}" width="${(b.x1 - b.x0) * 1000}" height="${(b.y1 - b.y0) * 1000}" fill="none" stroke="${c}" stroke-width="2" vector-effect="non-scaling-stroke"/>`;
      out += ln(s.cx * 1000 - 18, s.cy * 1000, s.cx * 1000 + 18, s.cy * 1000, c) + ln(s.cx * 1000, s.cy * 1000 - 18, s.cx * 1000, s.cy * 1000 + 18, c);
    }
    $('guides').innerHTML = out;
  }
  function renderLegend() {
    const R = S.cur, el = $('legend'), v = S.view;
    if (v === 'orig') { el.innerHTML = `<span>${R.aw}×${R.ah} analysed${R.nw !== R.aw ? ' (downsized from ' + R.nw + '×' + R.nh + ')' : ''}</span>`; return; }
    if (v === 'zones') { el.innerHTML = '<div class="zchips">' + ZN.map((n, i) => `<span class="zchip" style="background:${Analysis.ZONE_COLORS[i]}" title="Zone ${n}: ${i === 0 ? 0 : Analysis.ZONE_EDGES[i - 1]}–${i === 10 ? 100 : Analysis.ZONE_EDGES[i]} IRE">${n}<small>${pct(R.zones[i], R.zones[i] < 0.1 ? 1 : 0)}</small></span>`).join('') + '</div>'; return; }
    if (v === 'clip') { el.innerHTML = `<span style="color:#ff6a6a">■ any channel ≥ 254 (${pct(R.clip.hiChan, 2)})</span><span style="color:#6a8cff">■ all channels ≤ 2 (${pct(R.clip.loChan, 2)})</span>`; return; }
    if (v === 'subject') { el.innerHTML = `<span>${R.subject.valid ? 'Subject kept in colour, background dimmed and desaturated.' : 'No distinct subject found, so the whole frame is shown dimmed or intact as the mask dictates.'} Engine: ${R.subject.engine === 'model' ? 'U²-Netp' : 'colour-contrast fallback'}.</span>`; return; }
    if (v === 'saliency') { el.innerHTML = '<span>Low</span><div class="grad"></div><span>High saliency</span>'; return; }
    if (v === 'sharp') { el.innerHTML = '<span>Soft</span><div class="grad"></div><span>Sharp, relative to this frame’s sharpest 5%</span>'; }
  }

  function renderPhoto() {
    const R = S.cur; if (!R) return;
    const n = S.album.length, i = S.album.indexOf(R), st = stat(R), rn = S.info ? S.info.refN : 0, starred = S.stars.has(R.id);
    $('fname').innerHTML = `${n > 1 ? (i + 1) + ' of ' + n + ' · ' : ''}${esc(R.name)}${n >= 5 || rn ? ` <span class="pill ${st}" title="Distance from ${rn ? 'your reference look (starred photos)' : 'this album’s typical look'}. See the Album tab.">${statLabel[st]} ${R.drift.toFixed(1)}</span>` : ''}`;
    const sb = $('starBtn'); sb.hidden = false; sb.setAttribute('aria-pressed', starred); sb.textContent = (starred ? '★' : '☆') + ' Reference';
    renderView(); renderInsights(); renderScope(); renderTone(); renderColor(); renderSubject(); renderSharp(); renderExif();
    probeSoon();
  }

  /* ---------- naming helpers ---------- */
  function hueName(h) { const t = [[29, 'red'], [55, 'orange'], [100, 'yellow'], [142, 'green'], [190, 'teal'], [255, 'blue'], [295, 'violet'], [330, 'magenta']]; let best = 'red', bd = 999; for (const [a, n] of t) { const d = Math.min(Math.abs(h - a), 360 - Math.abs(h - a)); if (d < bd) { bd = d; best = n; } } return best; }
  function tintName(t) { if (!t) return 'n/a'; const C = Math.hypot(t.a, t.b); if (C < 0.006) return 'neutral'; let h = Math.atan2(t.b, t.a) * 180 / Math.PI; if (h < 0) h += 360; return hueName(h); }
  const rgbCss = (L, a, b) => { const c = Analysis.okToRGB(L, a, b); return `rgb(${c[0]},${c[1]},${c[2]})`; };

  /* ---------- insights ---------- */
  function renderInsights() {
    const R = S.cur, t = R.tone, c = R.color, cl = R.clip, s = R.subject, L = [];
    const key = t.median < 30 ? 'Low-key' : t.median > 62 ? 'High-key' : 'Mid-key';
    const zs = Array.from(R.zones).map((v, i) => [v, i]).sort((a, b) => b[0] - a[0]), top = [zs[0][1], zs[1][1]].sort((a, b) => a - b);
    L.push({ t: `${key}: median ${t.median.toFixed(0)} IRE, most tone in zones ${ZN[top[0]]} and ${ZN[top[1]]} (${pct(zs[0][0] + zs[1][0])} of pixels).` });
    if (cl.highlight > 0.05 || cl.hiChan > 0.05) L.push({ c: 'bad', t: `Heavy highlight clipping: ${pct(Math.max(cl.highlight, cl.hiChan), 1)} of pixels at or near white.` });
    else if (cl.highlight > 0.005 || cl.hiChan > 0.01) L.push({ c: 'warn', t: `Some highlight clipping: ${pct(Math.max(cl.highlight, cl.hiChan), 1)} of pixels at or near white.` });
    if (cl.shadow > 0.05) L.push({ c: 'bad', t: `Heavy shadow crushing: ${pct(cl.shadow, 1)} of pixels at or near black.` });
    else if (cl.shadow > 0.005) L.push({ c: 'warn', t: `Some crushed shadows: ${pct(cl.shadow, 1)} of pixels at or near black.` });
    if (cl.highlight <= 0.005 && cl.shadow <= 0.005 && cl.hiChan <= 0.01) L.push({ c: 'good', t: 'No meaningful clipping at either end.' });
    if (t.p99 < 88) L.push({ t: `No bright whites: P99 sits at ${t.p99.toFixed(0)} IRE.` });
    if (t.p1 > 10) L.push({ t: `Blacks are lifted: P1 sits at ${t.p1.toFixed(0)} IRE.` });
    const ch = c.Cmean * 100, lev = ch < 4 ? 'muted' : ch > 11 ? 'saturated' : 'moderately colourful', w = c.warmth * 100, wl = w > 25 ? 'warm-leaning' : w < -25 ? 'cool-leaning' : 'balanced between warm and cool';
    L.push({ t: `Colour is ${lev} and ${wl} (warmth index ${w > 0 ? '+' : ''}${w.toFixed(0)}).` });
    const sh = c.tints.shadows, hi = c.tints.highlights;
    if (sh && hi && Analysis.deOK([0, sh.a, sh.b], [0, hi.a, hi.b]) > 2.5) L.push({ t: `Split tone: shadows lean ${tintName(sh)}, highlights lean ${tintName(hi)}.` });
    if (s.valid) {
      const pos = s.centreDist < 0.07 ? 'centred' : s.thirds.dist < 0.09 ? `on the ${s.thirds.name} thirds point` : `off the thirds points (nearest: ${s.thirds.name})`;
      L.push({ t: `Subject fills ${pct(s.area)} of the frame and sits ${pos}.` });
      if (Math.abs(s.lumSep) >= 0.5) L.push({ t: `Subject is ${Math.abs(s.lumSep).toFixed(1)} stops ${s.lumSep > 0 ? 'brighter' : 'darker'} than its surroundings.` });
      else L.push({ t: 'Subject and background are close in brightness, so separation relies on colour or sharpness.' });
      if (s.sharpVsBest !== null && s.sharpVsBest < 0.45) L.push({ c: 'warn', t: 'Most fine detail sits outside the subject. That is either a focus miss or textured surroundings, so check the sharpness map.' });
      const edges = Object.keys(s.contact).filter(k => s.contact[k]);
      if (edges.length) L.push({ c: 'warn', t: `Subject touches the ${edges.join(' and ')} edge of the frame.` });
    } else L.push({ t: s.area > 0.85 ? 'Scene-wide content: no single subject stands out.' : 'No distinct subject found.' });
    $('insights').innerHTML = L.map(x => `<li class="${x.c || ''}">${esc(x.t)}</li>`).join('');
  }

  /* ---------- scopes ---------- */
  function renderScope() {
    const R = S.cur, c = $('scope'), note = $('scopeNote');
    $('histSeg').hidden = S.scope !== 'hist';
    if (S.scope === 'hist') { Charts.histogram(c, R, S.histMode); note.textContent = 'sRGB signal levels, 0–100 IRE left to right. Square-root height scale so small counts stay visible.'; }
    else if (S.scope === 'wave') { Charts.waveform(c, R); note.textContent = 'Each channel’s level (vertical) at each horizontal position of the frame, red, green and blue left to right.'; }
    else { Charts.vectorscope(c, R); note.textContent = 'BT.709 chroma. Boxes are 75% colour targets. The dashed line is the skin-tone line.'; }
  }
  function dl(el, rows) { el.innerHTML = rows.filter(Boolean).map(([k, v, u]) => `<div><dt>${esc(k)}</dt><dd>${v}${u ? ` <small>${esc(u)}</small>` : ''}</dd></div>`).join(''); }
  function renderTone() {
    const R = S.cur, t = R.tone, cl = R.clip;
    dl($('toneStats'), [['Median', t.median.toFixed(0), 'IRE'], ['Black point (P1)', t.p1.toFixed(0), 'IRE'], ['White point (P99)', t.p99.toFixed(0), 'IRE'], ['Spread (P5–P95)', (t.p95 - t.p5).toFixed(0), 'IRE'], ['Scene range (P1–P99)', t.stops.toFixed(1), 'stops'], ['Contrast (σ of luma)', t.std.toFixed(0), 'IRE']]);
    const max = Math.max(...R.zones, 0.0001);
    $('zbars').innerHTML = ZN.map((n, i) => { const v = R.zones[i], h = Math.max(2, Math.sqrt(v / max) * 66); return `<div class="zb" title="Zone ${n}: ${i === 0 ? 0 : Analysis.ZONE_EDGES[i - 1]}–${i === 10 ? 100 : Analysis.ZONE_EDGES[i]} IRE, ${pct(v, 1)}"><b>${v >= 0.01 ? Math.round(v * 100) : ''}</b><i style="height:${h}px;background:${Analysis.ZONE_COLORS[i]}"></i><span>${n}</span></div>`; }).join('');
    const names = ['Blacks', 'Shadows', 'Exposure', 'Highlights', 'Whites'], bgs = ['#0a0a0a', '#3b3b3b', '#777', '#b5b5b5', '#eee'], fg = ['#ccc', '#eee', '#111', '#111', '#111'];
    $('regions').innerHTML = R.regions.map((v, i) => `<span style="width:${v * 100}%;background:${bgs[i]};color:${fg[i]}">${v >= 0.06 ? Math.round(v * 100) : ''}</span>`).join('');
    $('rlabels').innerHTML = R.regions.map((v, i) => `<span style="width:${v * 100}%">${v >= 0.1 ? names[i] : ''}</span>`).join('');
    const bits = [`Highlights ≥ 253: ${pct(cl.highlight, 2)}`, `Shadows ≤ 2: ${pct(cl.shadow, 2)}`, `Any channel ≥ 254: ${pct(cl.hiChan, 2)}`];
    $('clipNote').textContent = bits.join('  ·  ');
  }

  /* ---------- colour ---------- */
  function swatchHTML(p, i) { return `<button class="sw" data-hex="${p.hex}" title="Copy ${p.hex}"><i style="background:${p.hex}"></i><div><b>${p.hex}</b> ${pct(p.share)}<br>L ${(p.L * 100).toFixed(0)} · C ${(p.C * 100).toFixed(0)} · H ${p.H.toFixed(0)}°</div></button>`; }
  const stripHTML = pal => `<div class="strip">${pal.map(p => `<i style="width:${p.share * 100}%;background:${p.hex}" title="${p.hex} ${pct(p.share)}"></i>`).join('')}</div>`;
  function renderColor() {
    const R = S.cur, c = R.color;
    $('palette').innerHTML = R.palette.map(swatchHTML).join('');
    Charts.hueWheel($('wheel'), R);
    $('warmBar').innerHTML = `<i style="width:${c.warmShare * 100}%;background:#d9824a" title="Warm hues ${pct(c.warmShare)}"></i><i style="width:${c.otherShare * 100}%;background:#6d6d6d" title="Other hues ${pct(c.otherShare)}"></i><i style="width:${c.coolShare * 100}%;background:#4a86d9" title="Cool hues ${pct(c.coolShare)}"></i>`;
    document.querySelectorAll('#warmBar i').forEach(i => { i.style.display = 'block'; i.style.height = '100%'; });
    $('warmBar').style.display = 'flex';
    dl($('colorStats'), [['Warm / cool', `${pct(c.warmShare)} / ${pct(c.coolShare)}`], ['Warmth index', (c.warmth > 0 ? '+' : '') + (c.warmth * 100).toFixed(0)], ['Mean chroma', (c.Cmean * 100).toFixed(1)], ['High-chroma pixels', pct(c.highChroma, 1), 'C > 15']]);
    const t = c.tints, series = [{ color: '#d0d0d0', pts: [['S', t.shadows], ['M', t.mids], ['H', t.highlights]].map(([l, x]) => x && { a: x.a, b: x.b, L: x.L, label: l }), fill: p => rgbCss(0.62, p.a * 3, p.b * 3) }];
    Charts.tintPlot($('tint'), series);
    $('tintKv').innerHTML = [['Shadows', t.shadows], ['Mids', t.mids], ['Highlights', t.highlights]].map(([n, x]) => `<dt>${n}</dt><dd>${x ? `${tintName(x)}<br>a ${(x.a * 100).toFixed(1)}  b ${(x.b * 100).toFixed(1)}` : 'n/a'}</dd>`).join('');
  }

  /* ---------- subject / sharpness / exif ---------- */
  function renderSubject() {
    const R = S.cur, s = R.subject, eng = s.engine === 'model' ? `Detected with U²-Netp on-device (${s.ms} ms).` : 'Model unavailable here, so this is a colour-contrast estimate. Expect rougher masks.';
    $('subjEngine').textContent = eng;
    if (!s.valid) { $('subjStats').innerHTML = `<div style="grid-column:1/-1"><dd style="font-family:var(--sans);font-size:13.5px">${s.area > 0.85 ? 'The selected area covers most of the frame, so there is no distinct subject to measure.' : 'No distinct subject found (selected area ' + pct(s.area, 1) + ' of the frame).'}</dd></div>`; $('subjPal').innerHTML = ''; return; }
    const edges = Object.keys(s.contact).filter(k => s.contact[k]), b = s.bbox;
    dl($('subjStats'), [
      ['Size', pct(s.area), 'of frame'], ['Box', `${((b.x1 - b.x0) * 100).toFixed(0)}×${((b.y1 - b.y0) * 100).toFixed(0)}`, '% of frame'],
      ['Centre', `${(s.cx * 100).toFixed(0)}, ${(s.cy * 100).toFixed(0)}`, '% x, y'], ['Nearest third', s.thirds.name, (s.thirds.dist * 100).toFixed(0) + '% of diagonal away'],
      ['Brightness vs background', (s.lumSep > 0 ? '+' : '') + s.lumSep.toFixed(1), 'stops'], ['Colour difference', s.de.toFixed(0), 'ΔE'],
      ['Sharpness vs sharpest', s.sharpVsBest === null ? 'n/a' : Math.round(s.sharpVsBest * 100) + '%', 'subject ÷ frame P95'], ['Frame contact', edges.length ? edges.join(', ') : 'none']]);
    $('subjPal').innerHTML = `<div class="note">Subject palette</div>${stripHTML(s.paletteS)}<div class="note">Background palette</div>${stripHTML(s.paletteB)}`;
  }
  function sharpLabel(p95) { return p95 < 4 ? 'soft' : p95 < 12 ? 'slightly soft' : p95 < 30 ? 'moderate' : 'crisp'; }
  function renderSharp() {
    const R = S.cur, sh = R.sharp, s = R.subject;
    dl($('sharpStats'), [['Detail energy (P95)', sh.p95.toFixed(1), sharpLabel(sh.p95)], ['Median block', sh.p50.toFixed(1)], s.valid && s.subjSharp !== null ? ['Subject area', s.subjSharp.toFixed(1)] : null, s.valid && s.bgSharp !== null ? ['Background', s.bgSharp.toFixed(1)] : null, s.valid && s.subjSharp && s.bgSharp ? ['Subject ÷ background', (s.subjSharp / Math.max(0.1, s.bgSharp)).toFixed(1) + '×'] : null]);
  }
  function renderExif() {
    const R = S.cur, rows = Exif.describe(R.exif);
    rows.push(['File', esc(R.name)], ['Size', `${(R.bytes / 1048576).toFixed(2)} MB`], ['Pixels', `${R.nw}×${R.nh}`]);
    $('exifKv').innerHTML = rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${typeof v === 'string' && v.includes('&amp;') ? v : esc(v)}</dd>`).join('');
    const icc = R.icc, ok = !icc || /srgb/i.test(icc);
    $('iccNote').textContent = icc ? (ok ? `Embedded profile: ${icc}.` : `Embedded profile is ${icc}, not sRGB. Colour numbers here assume sRGB, so treat them as approximate.`) : 'No embedded colour profile. Analysed as sRGB.';
  }

  /* ---------- probe: where does the pixel under the cursor sit on the scopes? ---------- */
  const PR = { on: false, size: 5, pt: null, raf: 0 };
  ['scope', 'wheel', 'tint'].forEach(id => { const cv = $(id), w = document.createElement('div'); w.className = 'ovw'; cv.parentNode.insertBefore(w, cv); w.appendChild(cv); const ov = document.createElement('canvas'); ov.className = 'ov'; ov.setAttribute('aria-hidden', 'true'); w.appendChild(ov); cv._ov = ov; });
  function ovCtx(cv) {
    const ov = cv._ov, ar = (cv.style.aspectRatio || '').split('/').map(parseFloat), w = ar[0] || cv.width || 1, h = ar[1] || cv.height || 1;
    if (ov.width !== cv.width || ov.height !== cv.height) { ov.width = cv.width; ov.height = cv.height; }
    const x = ov.getContext('2d'); x.setTransform((cv.width || 1) / w, 0, 0, (cv.height || 1) / h, 0, 0); x.clearRect(0, 0, w, h); return { x, w, h };
  }
  function samplePoint(R, fx, fy) {
    const W = R.aw, H = R.ah, k = PR.size, d = R.px.data, cx = Math.min(W - 1, Math.max(0, Math.floor(fx * W))), cy = Math.min(H - 1, Math.max(0, Math.floor(fy * H)));
    const x0 = Math.max(0, Math.min(W - k, cx - (k >> 1))), y0 = Math.max(0, Math.min(H - k, cy - (k >> 1))), x1 = Math.min(W - 1, x0 + k - 1), y1 = Math.min(H - 1, y0 + k - 1);
    let sr = 0, sg = 0, sb = 0, n = 0;
    for (let y = y0; y <= y1; y++) for (let xx = x0; xx <= x1; xx++) { const p = (y * W + xx) * 4; sr += d[p]; sg += d[p + 1]; sb += d[p + 2]; n++; }
    const r = Math.round(sr / n), g = Math.round(sg / n), b = Math.round(sb / n), yf = r * 0.2126 + g * 0.7152 + b * 0.0722, Y = Math.min(255, (yf + 0.5) | 0);
    const lab = Analysis.rgbToOK(r, g, b), C = Math.hypot(lab[1], lab[2]); let h = Math.atan2(lab[2], lab[1]) * 180 / Math.PI; if (h < 0) h += 360;
    const sh = R.sharp, bi = Math.floor(cy / sh.bs) * sh.cols + Math.floor(cx / sh.bs), idx = cy * W + cx;
    return { fx, fy, cx, cy, k, w: x1 - x0 + 1, r, g, b, Y, ire: Y / 255 * 100, lab, C, h, zone: Analysis.ZONE_LUT[Y], region: Math.min(4, (Y / 51.2) | 0), cb: (b - yf) / 1.8556 / 255, cr: (r - yf) / 1.5748 / 255,
      col: Math.min(Analysis.PCOLS - 1, Math.floor(cx / W * Analysis.PCOLS)), detail: sh.e[bi] || 0, inside: R.subject.valid ? R.mask[idx] > 127 : null };
  }
  function mark(x, px, py, col, r) { x.lineWidth = 3; x.strokeStyle = 'rgba(0,0,0,.85)'; x.beginPath(); x.arc(px, py, r, 0, 7); x.stroke(); x.lineWidth = 1.6; x.strokeStyle = col || '#fff'; x.beginPath(); x.arc(px, py, r, 0, 7); x.stroke(); }
  function vline(x, px, h, col) { x.lineWidth = 3; x.strokeStyle = 'rgba(0,0,0,.7)'; x.beginPath(); x.moveTo(px, 0); x.lineTo(px, h); x.stroke(); x.lineWidth = 1.5; x.strokeStyle = col; x.beginPath(); x.moveTo(px, 0); x.lineTo(px, h); x.stroke(); }
  function probeClear() {
    ['scope', 'wheel', 'tint'].forEach(id => ovCtx($(id)));
    document.querySelectorAll('#zbars .zb.hot, #regions span.hot, #palette .sw.hot').forEach(e => e.classList.remove('hot'));
    $('pRing').hidden = true;
    $('pSw').style.background = '#222'; $('pVals').innerHTML = '<span class="muted">Move over the photo. On touch, press and drag.</span>';
  }
  function probeDraw() {
    const R = S.cur; if (!PR.on || !R || !PR.pt || !R.px) { probeClear(); return; }
    const P = samplePoint(R, PR.pt[0], PR.pt[1]), hex = Analysis.hex(P.r, P.g, P.b);
    /* scope overlay */
    { const { x, w, h } = ovCtx($('scope'));
      if (S.scope === 'hist') {
        if (S.histMode === 'luma') vline(x, P.Y / 255 * w, h, '#fff');
        else { vline(x, P.r / 255 * w, h, '#ff5a5a'); vline(x, P.g / 255 * w, h, '#4ee27a'); vline(x, P.b / 255 * w, h, '#6f8dff'); }
      } else if (S.scope === 'wave') {
        const PC = Analysis.PCOLS, rows = h; [[P.r, '#ff5a5a'], [P.g, '#4ee27a'], [P.b, '#6f8dff']].forEach(([v, c], k) => {
          const xx = k * (PC + 2) + P.col + 0.5, yy = (255 - v) / 255 * (rows - 1);
          x.lineWidth = 1; x.strokeStyle = 'rgba(255,255,255,.35)'; x.beginPath(); x.moveTo(xx, 0); x.lineTo(xx, rows); x.stroke(); mark(x, xx, yy, c, 4.5);
        });
      } else {
        const Sz = w, cx = Sz / 2, rad = Sz / 2 - 18, px = cx + P.cb / 0.5 * rad, py = cx - P.cr / 0.5 * rad;
        x.lineWidth = 1; x.strokeStyle = 'rgba(255,255,255,.35)'; x.beginPath(); x.moveTo(cx, cx); x.lineTo(px, py); x.stroke(); mark(x, px, py, '#ffd36b', 6); x.fillStyle = hex; x.beginPath(); x.arc(px, py, 3, 0, 7); x.fill();
      }
    }
    /* hue wheel */
    { const { x, w } = ovCtx($('wheel')), cx = w / 2, inner = 46, outer = 98;
      if (P.C < 0.02) { x.fillStyle = '#ddd'; x.font = '11px ui-monospace, monospace'; x.textAlign = 'center'; x.fillText('neutral', cx, cx + 4); }
      else { const a = P.h * Math.PI / 180, c = Math.cos(a), s = -Math.sin(a), rr = Math.min(outer, inner + 2 + Math.sqrt(Math.min(1, P.C / 0.2)) * (outer - inner - 2));
        x.lineWidth = 4; x.strokeStyle = 'rgba(0,0,0,.8)'; x.beginPath(); x.moveTo(cx + c * (inner - 4), cx + s * (inner - 4)); x.lineTo(cx + c * (outer + 5), cx + s * (outer + 5)); x.stroke();
        x.lineWidth = 2; x.strokeStyle = '#fff'; x.beginPath(); x.moveTo(cx + c * (inner - 4), cx + s * (inner - 4)); x.lineTo(cx + c * (outer + 5), cx + s * (outer + 5)); x.stroke();
        x.fillStyle = hex; mark(x, cx + c * rr, cx + s * rr, '#fff', 5); x.beginPath(); x.arc(cx + c * rr, cx + s * rr, 3.5, 0, 7); x.fill(); }
    }
    /* tint plane, same scale as the plot */
    { const { x, w } = ovCtx($('tint')), cx = w / 2, t = R.color.tints; let m = 0; [t.shadows, t.mids, t.highlights].forEach(q => { if (q) m = Math.max(m, Math.hypot(q.a, q.b)); });
      const range = Math.max(0.06, m * 1.25), sc = (w / 2 - 22) / range; let px = cx + P.lab[1] * sc, py = cx - P.lab[2] * sc; const d = Math.hypot(px - cx, py - cx), lim = w / 2 - 6, clipped = d > lim;
      if (clipped) { px = cx + (px - cx) / d * lim; py = cx + (py - cx) / d * lim; }
      x.lineWidth = 1; x.strokeStyle = 'rgba(255,255,255,.35)'; x.beginPath(); x.moveTo(cx, cx); x.lineTo(px, py); x.stroke(); mark(x, px, py, clipped ? '#ffd36b' : '#fff', 6); x.fillStyle = hex; x.beginPath(); x.arc(px, py, 3.2, 0, 7); x.fill();
    }
    /* highlights in the panel */
    document.querySelectorAll('#zbars .zb.hot, #regions span.hot, #palette .sw.hot').forEach(e => e.classList.remove('hot'));
    const zb = $('zbars').children[P.zone]; if (zb) zb.classList.add('hot');
    const rg = $('regions').children[P.region]; if (rg) rg.classList.add('hot');
    let best = -1, bd = 1e9; R.palette.forEach((p, i) => { const dd = Analysis.deOK(p.lab, P.lab); if (dd < bd) { bd = dd; best = i; } }); const sw = $('palette').children[best]; if (sw) sw.classList.add('hot');
    /* ring on the photo */
    const fr = $('frame'), ring = $('pRing'), sc = fr.clientWidth / R.aw, side = Math.max(11, P.w * sc); ring.hidden = false; ring.style.width = side + 'px'; ring.style.height = side + 'px'; ring.style.left = (P.fx * fr.clientWidth) + 'px'; ring.style.top = (P.fy * fr.clientHeight) + 'px';
    /* readout strip */
    const rel = R.sharp.p95 > 0 ? Math.round(P.detail / R.sharp.p95 * 100) : 0, tn = P.C < 0.02 ? 'neutral' : hueName(P.h);
    $('pSw').style.background = hex;
    $('pVals').innerHTML = `<span><b>${hex.toUpperCase()}</b> <span class="muted">RGB</span> ${P.r} ${P.g} ${P.b}</span><span><span class="muted">IRE</span> ${P.ire.toFixed(0)} · <span class="muted">Zone</span> ${ZN[P.zone]}</span><span><span class="muted">L</span> ${(P.lab[0] * 100).toFixed(0)} <span class="muted">C</span> ${(P.C * 100).toFixed(0)} <span class="muted">H</span> ${P.C < 0.02 ? '–' : P.h.toFixed(0) + '°'} ${tn}</span><span><span class="muted">Detail</span> ${P.detail.toFixed(1)} (${rel}% of sharpest)</span>${P.inside === null ? '' : `<span><span class="muted">Subject</span> ${P.inside ? 'inside' : 'outside'}</span>`}<span class="muted">${P.w}×${P.w} px patch, x ${(P.fx * 100).toFixed(0)}% y ${(P.fy * 100).toFixed(0)}%</span>`;
  }
  const probeSoon = () => { if (!PR.raf) PR.raf = requestAnimationFrame(() => { PR.raf = 0; probeDraw(); }); };
  function probeSet(e) { if (!PR.on || !S.cur) return; const r = $('view').getBoundingClientRect(); PR.pt = [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))]; probeSoon(); }
  $('view').addEventListener('pointermove', probeSet);
  $('view').addEventListener('pointerdown', e => { probeSet(e); if (e.pointerType !== 'mouse' && e.target.setPointerCapture) { try { e.target.setPointerCapture(e.pointerId); } catch (x) { /* ignore */ } } });
  $('view').addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') { PR.pt = null; probeSoon(); } });
  function setProbe(on) {
    PR.on = on; $('probeBtn').setAttribute('aria-pressed', on); $('probeBar').hidden = !on; $('view').classList.toggle('probing', on);
    if (!on) PR.pt = null; probeDraw(); requestAnimationFrame(() => { fitFrame(); probeDraw(); });
  }
  $('probeBtn').onclick = () => setProbe(!PR.on);
  document.querySelectorAll('#probeSz button').forEach(b => b.onclick = () => { PR.size = +b.dataset.p; syncSeg('probeSz', 'p', String(PR.size)); probeSoon(); });
  window.addEventListener('keydown', e => { if (S.mode === 'photo' && !dlg.open && S.cur && (e.key === 'p' || e.key === 'P') && !e.altKey && !e.ctrlKey && !e.metaKey && !/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName || '')) setProbe(!PR.on); });

  /* ---------- photo mode events ---------- */
  document.querySelectorAll('#viewSeg button').forEach(b => b.onclick = () => { if (!S.cur) return; S.view = b.dataset.v; syncSeg('viewSeg', 'v', S.view); renderView(); });
  document.querySelectorAll('#guideChips button').forEach(b => b.onclick = () => { S.guides[b.dataset.g] = !S.guides[b.dataset.g]; b.setAttribute('aria-pressed', !!S.guides[b.dataset.g]); if (S.cur) renderGuides(); });
  document.querySelectorAll('#scopeSeg button').forEach(b => b.onclick = () => { S.scope = b.dataset.s; syncSeg('scopeSeg', 's', S.scope); if (S.cur) { renderScope(); probeSoon(); } });
  document.querySelectorAll('#histSeg button').forEach(b => b.onclick = () => { S.histMode = b.dataset.m; syncSeg('histSeg', 'm', S.histMode); if (S.cur) { renderScope(); probeSoon(); } });
  $('showSharp').onclick = () => { if (!S.cur) return; S.view = 'sharp'; syncSeg('viewSeg', 'v', 'sharp'); renderView(); $('viewport').scrollIntoView({ block: 'nearest', behavior: 'smooth' }); };
  $('panel').addEventListener('click', e => { const b = e.target.closest('[data-hex]'); if (b) copy(b.dataset.hex); });
  $('file1').onchange = e => { addFiles(e.target.files); e.target.value = ''; };
  window.addEventListener('resize', fitFrame);

  /* ---------- album mode ---------- */
  const albumBody = $('albumBody'), getR = id => S.album.find(r => r.id === id);
  function setStatus(t) { $('albumStatus').textContent = t || ''; }
  async function addFiles(files) {
    let list = [...files].filter(f => /^image\//.test(f.type) || /\.(jpe?g|png|webp)$/i.test(f.name));
    if (!list.length) { toast('No image files found'); return; }
    const dup = f => S.album.find(r => r.name === f.name && r.bytes === f.size), first = list.map(dup).find(Boolean);
    list = list.filter(f => !dup(f)); if (first) { S.focus = first.id; if (!S.multi) S.sel = [first.id]; toast(list.length ? 'Skipped photos already in the album' : first.name + ' is already in the album'); }
    const room = 40 - S.album.length; if (list.length > room) { toast('Album mode is tuned for about 30 photos, capped at 40'); list = list.slice(0, Math.max(0, room)); }
    if (!list.length) { if (first) { refreshAlbum(); if (S.mode === 'photo') showFocus(); } return; }
    let firstNew = true;
    for (let i = 0; i < list.length; i++) {
      const msg = `Analysing ${i + 1} of ${list.length}…`; setStatus(msg); if (S.mode === 'photo' && firstNew) { $('busyText').textContent = msg + ' ' + list[i].name; $('busy').classList.add('on'); } await tick();
      try {
        const R = await Core.analyzeFile(list[i]); S.album.push(R);
        if (firstNew) { firstNew = false; S.focus = R.id; $('busy').classList.remove('on'); refreshAlbum(); if (S.mode === 'photo') await showFocus(); R.px = R === S.cur ? R.px : null; }
        else R.px = null;
      } catch (e) { toast(e.message); }
    }
    $('busy').classList.remove('on'); setStatus(''); refreshAlbum(); if (S.mode === 'photo') renderPhoto();
  }
  function sortAlbum() {
    if (S.sort === 'name') S.album.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    else if (S.sort === 'time') S.album.sort((a, b) => (a.captured ?? 1e18) - (b.captured ?? 1e18) || a.name.localeCompare(b.name, undefined, { numeric: true }));
  }
  function refreshAlbum() {
    S.stars.forEach(id => { if (!getR(id)) S.stars.delete(id); });
    S.info = Core.albumAnalyse(S.album, [...S.stars]); sortAlbum(); S.sel = S.sel.filter(id => getR(id));
    if (!getR(S.focus)) S.focus = S.album.length ? S.album[0].id : null;
    if (!S.multi) S.sel = S.focus ? [S.focus] : [];
    $('resetRef').hidden = !S.stars.size;
    renderAlbum(); renderFilm();
    if (S.mode === 'photo' && S.cur && S.cur === getR(S.focus)) renderPhoto();
  }
  const stat = r => Core.statusOf(r, S.sens), statLabel = { ok: 'OK', check: 'Check', off: 'Off' };

  function renderAlbum() {
    if (!S.album.length) { albumBody.innerHTML = `<div class="empty">No photos yet. Use Add photos, or drop up to about 30 JPEGs anywhere on this page.</div>`; return; }
    const n = S.album.length, counts = { ok: 0, check: 0, off: 0 }; S.album.forEach(r => counts[stat(r)]++);
    const info = S.info, M = info.med, fmt = (k, d) => M[k] === null || M[k] === undefined ? 'n/a' : M[k].toFixed(d === undefined ? 1 : d);
    const rn = info.refN, lead = rn ? 'reference' : 'album';
    let html = `<section class="card sum"><div style="display:flex;flex-direction:column;gap:8px"><h2>${rn ? 'Reference palette <span class="tag">★ ' + rn + ' starred</span>' : 'Album palette'}</h2>
      <div class="strip" style="height:30px">${info.palette.map(p => `<i style="width:${p.share * 100}%;background:${p.hex}" title="${p.hex} ${pct(p.share)}"></i>`).join('')}</div>
      <p class="note">${rn ? `Pooled from your ${rn} starred photo${rn > 1 ? 's' : ''}. Every photo is measured against this reference look, in units of the album’s normal spread. Scene content still moves these numbers, so treat a flag as a prompt to look.` : `Pooled from every photo. Flags measure distance from this album’s own typical look, not from a target look. Star the photos whose colour you like most (★ on a card) to make them the reference look instead. Scene content also moves these numbers: a blue-sky frame reads cooler than a portrait even with identical grading, so treat a flag as a prompt to look.${info.small ? ' With fewer than 5 photos the typical look is unreliable.' : ''}`}</p>${rn ? '<div class="refnote"><button class="btn" data-resetref>Reset reference</button></div>' : ''}</div>
      <div style="display:flex;flex-direction:column;gap:8px"><h2>${n} photo${n > 1 ? 's' : ''}: <span style="color:var(--ok)">${counts.ok} OK</span> · <span style="color:var(--warn)">${counts.check} check</span> · <span style="color:var(--bad)">${counts.off} off</span></h2>
      <p class="note" style="margin:0">${rn ? 'Reference look (median of starred photos)' : 'Album median'}</p><dl class="stats" style="grid-template-columns:repeat(4,1fr)"><div><dt>Brightness</dt><dd>${fmt('bright')}</dd></div><div><dt>Contrast</dt><dd>${fmt('contrast')}</dd></div><div><dt>Chroma</dt><dd>${fmt('chroma')}</dd></div><div><dt>Warmth</dt><dd>${fmt('warmth', 0)}</dd></div></dl></div></section>
      <div class="seg" id="albumTabs" style="align-self:flex-start" role="group" aria-label="Album view"><button data-t="grid" aria-pressed="${S.tab === 'grid'}">Overview</button><button data-t="seq" aria-pressed="${S.tab === 'seq'}">Sequence</button><button data-t="cmp" aria-pressed="${S.tab === 'cmp'}">Compare${S.multi && S.sel.length > 1 ? ' (' + S.sel.length + ')' : ''}</button></div>`;
    html += S.tab === 'grid' ? gridHTML() : S.tab === 'seq' ? seqHTML() : cmpHTML();
    if (S.tab !== 'cmp') html += detailHTML();
    albumBody.innerHTML = html;
    albumBody.querySelectorAll('canvas[data-spark]').forEach(c => Charts.spark(c, getR(+c.dataset.spark).hist.y, 160, 22));
    const lc = $('cmpCurve'); if (lc && S.sel.length >= 2) Charts.lumaCurve(lc, S.sel.map((id, i) => ({ hist: getR(id).hist.y, color: CMPC[i] })));
    const tp = $('cmpTint'); if (tp && S.sel.length >= 2) Charts.tintPlot(tp, S.sel.map((id, i) => { const R = getR(id); return { color: CMPC[i], shape: CMPS[i], pts: [['S', R.color.tints.shadows], ['M', R.color.tints.mids], ['H', R.color.tints.highlights]].map(([l, x]) => x && { a: x.a, b: x.b, label: l }) }; }));
  }
  function cardHTML(r, i) {
    const st = stat(r), ab = S.sel.indexOf(r.id), drift = r.drift.toFixed(1), starred = S.stars.has(r.id);
    return `<div class="cardp ${ab >= 0 ? 'sel' : ''}" data-id="${r.id}" draggable="true" tabindex="0" role="button" aria-label="${esc(r.name)}, ${statLabel[st]}">
      <span class="idx">${i + 1}</span>${S.multi && ab >= 0 ? `<span class="ab">${LET[ab]}</span>` : ''}<button class="rm" data-rm="${r.id}" title="Remove from album" aria-label="Remove ${esc(r.name)}">×</button>
      <div class="im"><img src="${r.thumb}" alt="" draggable="false"></div>${stripHTML(r.palette)}<canvas data-spark="${r.id}"></canvas>
      <div class="row"><span class="lft"><button class="star ${starred ? 'on' : ''}" data-star="${r.id}" aria-pressed="${starred}" title="${starred ? 'Remove from the reference look' : 'Star as a reference photo'}" aria-label="${starred ? 'Unstar' : 'Star'} ${esc(r.name)}">${starred ? '★' : '☆'}</button><span class="nm" title="${esc(r.name)}">${esc(r.name)}</span></span><span class="pill ${st}" title="Drift ${drift} from the ${S.info.refN ? 'reference look' : 'album median'}">${statLabel[st]} ${drift}</span></div></div>`;
  }
  const gridHTML = () => `<div class="grid" id="grid">${S.album.map(cardHTML).join('')}</div>`;

  function detailHTML() {
    if (!S.sel.length) return `<section class="card"><p class="note">Click a photo to see why it was flagged. Turn on Compare mode to pick 2 to 4 photos side by side.</p></section>`;
    const r = getR(S.sel.includes(S.focus) ? S.focus : S.sel[S.sel.length - 1]), st = stat(r), vs = S.info.refN ? 'reference' : 'album', starred = S.stars.has(r.id);
    const reasons = r.reasons.length ? r.reasons.map(x => `<li>${esc(x.text)} <span class="mono muted">(${Core.fmtDelta(x.delta)} vs ${vs}, ${x.z > 0 ? '+' : '−'}${Math.abs(x.z).toFixed(1)} SD)</span></li>`).join('') : `<li>Close to the ${vs} on every measure.</li>`;
    return `<section class="card"><div class="card-head"><h2>${S.multi ? LET[S.sel.indexOf(r.id)] + ': ' : ''}${esc(r.name)} <span class="pill ${st}">${statLabel[st]} · drift ${r.drift.toFixed(2)}</span></h2>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" data-star="${r.id}" aria-pressed="${starred}">${starred ? '★ Reference photo' : '☆ Star as reference'}</button><button class="btn" data-open="${r.id}">Open in photo view</button>${S.multi && S.sel.length > 1 ? `<button class="btn primary" data-go="cmp">Compare ${S.sel.length}</button>` : ''}${S.multi ? '<button class="btn" data-clearsel>Clear selection</button>' : ''}</div></div>
      <ul class="insights">${reasons}</ul>${stripHTML(r.palette)}</section>`;
  }

  /* sequence view */
  function seqChart(title, sub, vals, med, sig, thresholds, dp) {
    const W = 360, H = 118, ml = 30, mr = 8, mt = 8, mb = 16, n = vals.length, defined = vals.filter(v => v !== null);
    if (!defined.length) return '';
    let lo = Math.min(...defined, med - sig), hi = Math.max(...defined, med + sig); if (thresholds) { lo = Math.min(lo, 0); hi = Math.max(hi, thresholds[1] * 1.05); }
    const pad = (hi - lo) * 0.12 || 1; lo -= pad; hi += pad;
    const X = i => ml + (n === 1 ? (W - ml - mr) / 2 : i / (n - 1) * (W - ml - mr)), Y = v => mt + (1 - (v - lo) / (hi - lo)) * (H - mt - mb);
    let g = '';
    if (thresholds) {
      g += `<line x1="${ml}" x2="${W - mr}" y1="${Y(thresholds[0])}" y2="${Y(thresholds[0])}" stroke="var(--warn)" stroke-dasharray="4 3" opacity=".7"/><line x1="${ml}" x2="${W - mr}" y1="${Y(thresholds[1])}" y2="${Y(thresholds[1])}" stroke="var(--bad)" stroke-dasharray="4 3" opacity=".7"/>`;
      g += `<text x="${W - mr}" y="${Y(thresholds[0]) - 3}" text-anchor="end" font-size="9" fill="var(--warn)">check</text><text x="${W - mr}" y="${Y(thresholds[1]) - 3}" text-anchor="end" font-size="9" fill="var(--bad)">off</text>`;
    } else {
      g += `<rect x="${ml}" y="${Y(med + sig)}" width="${W - ml - mr}" height="${Math.max(1, Y(med - sig) - Y(med + sig))}" fill="rgba(110,168,254,.13)"/><line x1="${ml}" x2="${W - mr}" y1="${Y(med)}" y2="${Y(med)}" stroke="var(--accent)" stroke-dasharray="4 3" opacity=".8"/>`;
    }
    const pts = vals.map((v, i) => v === null ? null : [X(i), Y(v), v, i]).filter(Boolean);
    g += `<polyline fill="none" stroke="var(--line-2)" stroke-width="1.4" points="${pts.map(p => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ')}"/>`;
    g += pts.map(p => { const r = S.album[p[3]], st = stat(r), col = st === 'off' ? 'var(--bad)' : st === 'check' ? 'var(--warn)' : 'var(--text)', sel = S.sel.includes(r.id); return `<circle data-id="${r.id}" cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="${sel ? 6 : 4}" fill="${col}" stroke="${sel ? 'var(--accent)' : 'var(--panel)'}" stroke-width="${sel ? 2.5 : 1.5}" style="cursor:pointer"><title>${esc(r.name)}: ${p[2].toFixed(dp)}</title></circle>`; }).join('');
    g += `<text x="${ml - 4}" y="${Y(hi - pad) + 3}" text-anchor="end" font-size="9" fill="var(--muted)">${(hi - pad).toFixed(dp > 1 ? 1 : 0)}</text><text x="${ml - 4}" y="${Y(lo + pad) + 3}" text-anchor="end" font-size="9" fill="var(--muted)">${(lo + pad).toFixed(dp > 1 ? 1 : 0)}</text><text x="${ml}" y="${H - 3}" font-size="9" fill="var(--muted)">1</text><text x="${W - mr}" y="${H - 3}" text-anchor="end" font-size="9" fill="var(--muted)">${n}</text>`;
    return `<div class="seqc"><h3>${esc(title)}<span>${esc(sub)}</span></h3><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)} across the running order">${g}</svg></div>`;
  }
  function seqHTML() {
    const I = S.info, charts = [['Brightness', 'median L', 'bright', 1], ['Contrast', 'P95 – P5 of L', 'contrast', 1], ['Colourfulness', 'mean chroma ×100', 'chroma', 1], ['Warmth', 'warm − cool share, %', 'warmth', 0], ['Shadow tint b', 'blue ← → yellow', 'shB', 1], ['Highlight tint b', 'blue ← → yellow', 'hiB', 1], ['Palette fit', 'ΔE to album palette', 'palFit', 1]];
    let h = `<p class="note">Running order left to right. Shaded band: the ${S.info.refN ? 'reference look' : 'album median'} ± one robust spread. Red and amber points are flagged photos.</p><div class="seqgrid">`;
    h += seqChart('Drift', 'combined distance', S.album.map(r => r.drift), 0, 1, [Core.T_CHECK / S.sens, Core.T_OFF / S.sens], 2);
    for (const [t, s, k, dp] of charts) h += seqChart(t, s, S.album.map(r => r.m[k]), I.med[k], I.sigma[k], null, dp);
    h += '</div>';
    const n = S.album.length;
    h += `<section class="card"><h2>Palette ribbon</h2><div class="thumbs">${S.album.map(r => `<div><img src="${r.thumb}" alt=""></div>`).join('')}</div><div class="ribbon" id="ribbon">${S.album.map(r => { const tot = r.palette.reduce((a, p) => a + p.share, 0) || 1; return `<button data-id="${r.id}" class="${S.sel.includes(r.id) ? 'sel' : ''}" title="${esc(r.name)}">${r.palette.map(p => `<i style="height:${p.share / tot * 100}%;background:${p.hex}"></i>`).join('')}</button>`; }).join('')}</div>
      <p class="note">Each column is one photo in running order; colour heights show palette share. A consistent album reads as continuous bands.</p></section>`;
    return h;
  }

  /* compare view */
  function palDist(A, B) {
    const one = (X, Y) => X.reduce((s, p) => s + p.share * Math.min(...Y.map(q => Analysis.deOK(p.lab, q.lab))), 0) / (X.reduce((s, p) => s + p.share, 0) || 1);
    return (one(A, B) + one(B, A)) / 2;
  }
  function cmpHTML() {
    if (S.sel.length < 2) return `<div class="empty">Compare mode is on. Pick 2 to 4 photos in the Overview or Sequence view (${S.sel.length} picked), then return here.</div>`;
    const L = S.sel.map(getR), n = L.length, mean = r => { const p = r.palette; return [0, 1, 2].map(k => p.reduce((s, x) => s + x.lab[k] * x.share, 0)); };
    const word = pd => pd < 6 ? 'close' : pd < 12 ? 'noticeably different' : 'clearly different';
    let palHTML;
    if (n === 2) { const pd = palDist(L[0].palette, L[1].palette), md = Analysis.deOK(mean(L[0]), mean(L[1])); palHTML = `<p style="margin:0">ΔE <b class="mono">${pd.toFixed(1)}</b> between palettes (${word(pd)}); mean colours differ by <b class="mono">${md.toFixed(1)}</b>.</p>`; }
    else {
      let worst = [0, 1, -1]; const rows = L.map((a, i) => `<tr><td><b style="color:${CMPC[i]}">${LET[i]}</b></td>${L.map((b, j) => { if (i === j) return '<td class="mono muted">·</td>'; const d = palDist(a.palette, b.palette); if (d > worst[2]) worst = [i, j, d]; return `<td class="mono">${d.toFixed(1)}</td>`; }).join('')}</tr>`).join('');
      palHTML = `<table class="t"><thead><tr><th></th>${L.map((_, i) => `<th class="c" style="color:${CMPC[i]}">${LET[i]}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table><p style="margin:0">Widest pair: <b>${LET[worst[0]]}</b> and <b>${LET[worst[1]]}</b>, ΔE <b class="mono">${worst[2].toFixed(1)}</b> (${word(worst[2])}).</p>`;
    }
    const rows = Core.METRICS.map(M => {
      const v = L.map(r => r.m[M.k]); if (v.some(x => x === null || x === undefined)) return '';
      const range = Math.max(...v) - Math.min(...v), d = n === 2 ? v[1] - v[0] : range, hit = range >= S.info.sigma[M.k];
      return `<tr><td>${M.label}<small>${M.sub}</small></td>${v.map(x => `<td class="mono">${x.toFixed(1)}</td>`).join('')}<td class="mono ${hit ? 'hit' : ''}">${n === 2 ? Core.fmtDelta(d) : range.toFixed(1)}</td></tr>`;
    }).join('');
    const side = (R, i) => `<div style="display:flex;flex-direction:column;gap:6px;min-width:0"><div class="cimg"><img src="${R.url}" alt="${esc(R.name)}"></div><div class="row" style="display:flex;justify-content:space-between;gap:8px"><b style="color:${CMPC[i]}">${LET[i]}${S.stars.has(R.id) ? ' ★' : ''}</b><span class="nm mono muted" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(R.name)}</span><span class="pill ${stat(R)}">${statLabel[stat(R)]} ${R.drift.toFixed(1)}</span></div>${stripHTML(R.palette)}</div>`;
    return `<div class="cmp n${n}">${L.map(side).join('')}</div>
      <div class="cmp"><section class="card"><h2>Luma distribution</h2><canvas id="cmpCurve" class="scope"></canvas><div class="legendrow">${L.map((_, i) => `<span><i style="background:${CMPC[i]}"></i>${LET[i]}</span>`).join('')}</div>
        <h2>Palette distance</h2>${palHTML}<p class="note">Palette distance is the share-weighted nearest-colour ΔE in OKLab ×100, averaged both ways. Under about 6 reads as the same family. These bands are rules of thumb.</p></section>
        <section class="card"><h2>Tonal tint (S, M, H)</h2><div class="cols2"><canvas id="cmpTint"></canvas><div class="note">${L.map((_, i) => `${['Circles', 'Squares', 'Triangles', 'Diamonds'][i]}: ${LET[i]}`).join('. ')}. Each point is the median colour of shadows, mids and highlights. Matching grades overlap.</div></div></section></div>
      <section class="card"><h2>Measures</h2><div style="overflow-x:auto"><table class="t"><thead><tr><th>Measure</th>${L.map((_, i) => `<th class="c" style="color:${CMPC[i]}">${LET[i]}</th>`).join('')}<th>${n === 2 ? 'B − A' : 'Range'}</th></tr></thead><tbody>${rows}</tbody></table></div><p class="note">Amber: difference larger than the album’s typical spread for that measure.</p></section>`;
  }

  /* album events (delegated) */
  albumBody.addEventListener('click', e => {
    const t = e.target;
    const tab = t.closest('#albumTabs button'); if (tab) { S.tab = tab.dataset.t; if (S.tab === 'cmp' && !S.multi) setMulti(true); else renderAlbum(); return; }
    const sr = t.closest('[data-star]'); if (sr) { toggleStar(+sr.dataset.star); e.stopPropagation(); return; }
    if (t.closest('[data-resetref]')) { resetRef(); return; }
    const rm = t.closest('[data-rm]'); if (rm) { const id = +rm.dataset.rm; S.stars.delete(id); const i = S.album.findIndex(r => r.id === id); S.album = S.album.filter(r => r.id !== id); if (S.focus === id) S.focus = S.album.length ? S.album[Math.min(i, S.album.length - 1)].id : null; refreshAlbum(); e.stopPropagation(); return; }
    const op = t.closest('[data-open]'); if (op) { openInPhoto(getR(+op.dataset.open)); return; }
    if (t.closest('[data-go]')) { S.tab = 'cmp'; renderAlbum(); return; }
    if (t.closest('[data-clearsel]')) { S.sel = []; renderAlbum(); renderFilm(); return; }
    const hit = t.closest('.cardp, circle[data-id], #ribbon button'); if (hit) { const id = +(hit.dataset.id); pick(id); }
  });
  albumBody.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.classList.contains('cardp')) { e.preventDefault(); pick(+e.target.dataset.id); } });
  function pick(id) {
    if (!S.multi) { S.sel = [id]; S.focus = id; }
    else {
      const i = S.sel.indexOf(id);
      if (i >= 0) { S.sel.splice(i, 1); if (S.sel.length) S.focus = S.sel[S.sel.length - 1]; }
      else { if (S.sel.length >= MAXC) { toast('Compare mode holds up to ' + MAXC + ' photos. Deselect one first.'); return; } S.sel.push(id); S.focus = id; }
    }
    renderAlbum(); renderFilm();
  }
  function setMulti(on) {
    S.multi = on; $('multiBtn').setAttribute('aria-pressed', on);
    if (!on) { S.sel = S.focus ? [S.focus] : []; if (S.tab === 'cmp') S.tab = 'grid'; }
    renderAlbum();
  }
  function toggleStar(id) { if (S.stars.has(id)) S.stars.delete(id); else S.stars.add(id); refreshAlbum(); }
  function resetRef() { S.stars.clear(); refreshAlbum(); toast('Reference look reset. Measuring against the whole album.'); }
  function openInPhoto(R) { if (!R) return; S.focus = R.id; setMode('photo'); }
  albumBody.addEventListener('dragstart', e => { const c = e.target.closest('.cardp'); if (!c) return; S.dragId = +c.dataset.id; c.classList.add('drag'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', 'card'); });
  albumBody.addEventListener('dragend', () => { S.dragId = null; albumBody.querySelectorAll('.drag').forEach(c => c.classList.remove('drag')); });
  albumBody.addEventListener('dragover', e => { if (S.dragId && e.target.closest('.cardp')) e.preventDefault(); });
  albumBody.addEventListener('drop', e => {
    if (!S.dragId) return; const c = e.target.closest('.cardp'); if (!c) return; e.preventDefault(); e.stopPropagation();
    const from = S.album.findIndex(r => r.id === S.dragId), to = S.album.findIndex(r => r.id === +c.dataset.id); if (from < 0 || to < 0 || from === to) return;
    const [m] = S.album.splice(from, 1); S.album.splice(to, 0, m); S.sort = 'manual'; $('sortSel').value = 'manual'; S.dragId = null; renderAlbum(); renderFilm();
  });
  $('fileAlbum').onchange = e => { addFiles(e.target.files); e.target.value = ''; };
  $('multiBtn').onclick = () => setMulti(!S.multi);
  $('resetRef').onclick = resetRef;
  $('clearAlbum').onclick = () => { S.album = []; S.stars.clear(); $('resetRef').hidden = true; S.sel = []; S.info = null; S.focus = null; S.cur = null; renderAlbum(); renderFilm(); $('photoView').classList.add('empty'); $('fname').textContent = ''; };
  $('sortSel').onchange = e => { S.sort = e.target.value; if (S.album.length) { sortAlbum(); renderAlbum(); renderFilm(); } };
  $('sens').oninput = e => { S.sens = +e.target.value; $('sensVal').textContent = S.sens.toFixed(1); if (S.album.length) { renderAlbum(); renderFilm(); } };

  /* ---------- global drop ---------- */
  let dragDepth = 0;
  const hasFiles = e => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
  window.addEventListener('dragenter', e => { if (hasFiles(e)) { dragDepth++; (S.mode === 'photo' ? $('dropbar') : albumBody).classList.add('drop-over'); } });
  window.addEventListener('dragleave', e => { if (hasFiles(e) && --dragDepth <= 0) { dragDepth = 0; $('dropbar').classList.remove('drop-over'); albumBody.classList.remove('drop-over'); } });
  window.addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
  window.addEventListener('drop', e => {
    if (!hasFiles(e)) return; e.preventDefault(); dragDepth = 0; $('dropbar').classList.remove('drop-over'); albumBody.classList.remove('drop-over');
    const files = [...e.dataTransfer.files]; if (!files.length) return;
    addFiles(files);
  });

  /* ---------- start ---------- */
  Saliency.init();
  renderAlbum();
  window.__app = { VERSION, S, setMode, renderAlbum, addFiles, setFocus, setMulti, toggleStar, resetRef };
})();
