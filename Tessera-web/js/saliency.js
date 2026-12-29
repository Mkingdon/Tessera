'use strict';
/* Subject / saliency detection.
   Primary: U2-Netp salient-object model through ONNX Runtime Web (wasm, on-device).
   Fallback: colour-contrast saliency (frequency-tuned) with a centre prior, if the model cannot load. */
(function (g) {
  let session = null, state = 'idle', error = null, listeners = [], inputName = null, outputName = null, loadPromise = null;
  const setState = (s, e) => { state = s; error = e || null; listeners.forEach(f => f(s, e)); };

  function init() {
    if (loadPromise) return loadPromise;
    loadPromise = (async () => {
      setState('loading');
      try {
        if (!g.ort) throw new Error('ONNX runtime script did not load');
        const base = new URL('.', document.baseURI).href, E = g.__EMB;
        ort.env.wasm.numThreads = 1;
        ort.env.wasm.proxy = false;
        // Single-file build: the runtime and model are embedded in the page itself (no network, works from file://).
        ort.env.wasm.wasmPaths = E ? { mjs: E.mjsUrl(), wasm: E.wasmUrl() } : base + 'vendor/';
        // The model ships as base64 text because binary .onnx files cannot be hosted with the page.
        const b64 = E ? E.model() : await (await fetch(base + 'models/u2netp.b64.txt')).text(), bin = atob(b64.trim()), bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        session = await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
        inputName = session.inputNames[0]; outputName = session.outputNames[0];
        setState('ready');
      } catch (e) { console.warn('Subject model unavailable:', e); setState('failed', e); }
    })();
    return loadPromise;
  }

  function scaledCanvas(src, w, h) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, w, h); return { c, x };
  }
  function resizeMask(small, sw, sh, W, H) {
    const a = document.createElement('canvas'); a.width = sw; a.height = sh;
    const ax = a.getContext('2d'); const id = ax.createImageData(sw, sh);
    for (let i = 0; i < sw * sh; i++) { const v = Math.max(0, Math.min(255, Math.round(small[i] * 255))); id.data[i * 4] = v; id.data[i * 4 + 1] = v; id.data[i * 4 + 2] = v; id.data[i * 4 + 3] = 255; }
    ax.putImageData(id, 0, 0);
    const b = document.createElement('canvas'); b.width = W; b.height = H; const bx = b.getContext('2d', { willReadFrequently: true }); bx.imageSmoothingQuality = 'high'; bx.drawImage(a, 0, 0, W, H);
    const d = bx.getImageData(0, 0, W, H).data, out = new Float32Array(W * H);
    for (let i = 0; i < W * H; i++) out[i] = d[i * 4] / 255;
    return out;
  }

  async function runModel(canvas) {
    const S = 320, { x } = scaledCanvas(canvas, S, S), d = x.getImageData(0, 0, S, S).data;
    let mx = 1; for (let i = 0; i < d.length; i += 4) { if (d[i] > mx) mx = d[i]; if (d[i + 1] > mx) mx = d[i + 1]; if (d[i + 2] > mx) mx = d[i + 2]; }
    const mean = [0.485, 0.456, 0.406], std = [0.229, 0.224, 0.225], t = new Float32Array(3 * S * S);
    for (let i = 0; i < S * S; i++) for (let c = 0; c < 3; c++) t[c * S * S + i] = (d[i * 4 + c] / mx - mean[c]) / std[c];
    const res = await session.run({ [inputName]: new ort.Tensor('float32', t, [1, 3, S, S]) });
    const o = res[outputName].data; let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < o.length; i++) { if (o[i] < lo) lo = o[i]; if (o[i] > hi) hi = o[i]; }
    const small = new Float32Array(S * S); for (let i = 0; i < o.length; i++) small[i] = (o[i] - lo) / (hi - lo || 1);
    return resizeMask(small, S, S, canvas.width, canvas.height);
  }

  function fallback(canvas) {
    const W = canvas.width, H = canvas.height, s = 160 / Math.max(W, H), w = Math.max(8, Math.round(W * s)), h = Math.max(8, Math.round(H * s));
    const { x } = scaledCanvas(canvas, w, h), d = x.getImageData(0, 0, w, h).data, n = w * h;
    const L = new Float32Array(n), A = new Float32Array(n), B = new Float32Array(n); let mL = 0, mA = 0, mB = 0;
    for (let i = 0; i < n; i++) { const o = Analysis.rgbToOK(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]); L[i] = o[0]; A[i] = o[1]; B[i] = o[2]; mL += o[0]; mA += o[1]; mB += o[2]; }
    mL /= n; mA /= n; mB /= n;
    const blur = (src) => {
      let cur = src; for (let pass = 0; pass < 2; pass++) {
        const tmp = new Float32Array(n), out = new Float32Array(n), r = 2;
        for (let y = 0; y < h; y++) for (let xx = 0; xx < w; xx++) { let a = 0, c = 0; for (let k = -r; k <= r; k++) { const px = xx + k; if (px >= 0 && px < w) { a += cur[y * w + px]; c++; } } tmp[y * w + xx] = a / c; }
        for (let y = 0; y < h; y++) for (let xx = 0; xx < w; xx++) { let a = 0, c = 0; for (let k = -r; k <= r; k++) { const py = y + k; if (py >= 0 && py < h) { a += tmp[py * w + xx]; c++; } } out[y * w + xx] = a / c; }
        cur = out;
      } return cur;
    };
    const bL = blur(L), bA = blur(A), bB = blur(B), sal = new Float32Array(n); let mx = 0;
    for (let y = 0; y < h; y++) for (let xx = 0; xx < w; xx++) {
      const i = y * w + xx, cx = (xx / w - 0.5), cy = (y / h - 0.5), centre = Math.exp(-(cx * cx + cy * cy) / (2 * 0.3 * 0.3));
      sal[i] = Math.hypot(bL[i] - mL, bA[i] - mA, bB[i] - mB) * (0.4 + 0.6 * centre); if (sal[i] > mx) mx = sal[i];
    }
    for (let i = 0; i < n; i++) sal[i] /= mx || 1;
    // Otsu threshold, then soft-map around it
    const hist = new Float64Array(64); for (let i = 0; i < n; i++) hist[Math.min(63, (sal[i] * 64) | 0)]++;
    let sum = 0; for (let i = 0; i < 64; i++) sum += i * hist[i];
    let wB = 0, sB = 0, best = 0, thr = 32; for (let i = 0; i < 64; i++) { wB += hist[i]; if (!wB) continue; const wF = n - wB; if (!wF) break; sB += i * hist[i]; const mB2 = sB / wB, mF = (sum - sB) / wF, v = wB * wF * (mB2 - mF) ** 2; if (v > best) { best = v; thr = i; } }
    const t = (thr + 1) / 64, small = new Float32Array(n);
    for (let i = 0; i < n; i++) { const u = (sal[i] - t * 0.75) / (t * 0.5); small[i] = Math.max(0, Math.min(1, u)); }
    return resizeMask(small, w, h, W, H);
  }

  async function detect(canvas) {
    if (state === 'idle' || state === 'loading') await init();
    if (state === 'ready') {
      try { const t0 = performance.now(); const mask = await runModel(canvas); return { mask, engine: 'model', ms: Math.round(performance.now() - t0) }; }
      catch (e) { console.warn('Model run failed, using fallback', e); }
    }
    return { mask: fallback(canvas), engine: 'fallback', ms: 0 };
  }
  g.Saliency = { init, detect, onState: f => { listeners.push(f); f(state, error); }, get state() { return state; }, get error() { return error; } };
})(window);
