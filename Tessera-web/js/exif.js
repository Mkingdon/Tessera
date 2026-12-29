'use strict';
/* Minimal JPEG EXIF + ICC profile reader. Returns plain objects; never throws. */
(function (g) {
  const TYPE_SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };

  function readIFD(v, tiff, ifdOff, little, want, out) {
    if (ifdOff <= 0 || tiff + ifdOff + 2 > v.byteLength) return;
    const n = v.getUint16(tiff + ifdOff, little);
    for (let k = 0; k < n; k++) {
      const e = tiff + ifdOff + 2 + k * 12;
      if (e + 12 > v.byteLength) break;
      const tag = v.getUint16(e, little), type = v.getUint16(e + 2, little), count = v.getUint32(e + 4, little);
      const sz = (TYPE_SIZE[type] || 1) * count;
      const vo = sz <= 4 ? e + 8 : tiff + v.getUint32(e + 8, little);
      if (vo + sz > v.byteLength) continue;
      if (tag === 0x8769 || tag === 0x8825) { out.__sub = out.__sub || []; out.__sub.push(v.getUint32(e + 8, little)); continue; }
      if (!(tag in want)) continue;
      let val;
      if (type === 2) { let s = ''; for (let i = 0; i < count; i++) { const c = v.getUint8(vo + i); if (!c) break; s += String.fromCharCode(c); } val = s.trim(); }
      else if (type === 3) { val = []; for (let i = 0; i < count; i++) val.push(v.getUint16(vo + i * 2, little)); if (val.length === 1) val = val[0]; }
      else if (type === 4) { val = []; for (let i = 0; i < count; i++) val.push(v.getUint32(vo + i * 4, little)); if (val.length === 1) val = val[0]; }
      else if (type === 5 || type === 10) {
        val = []; for (let i = 0; i < count; i++) {
          const a = type === 5 ? v.getUint32(vo + i * 8, little) : v.getInt32(vo + i * 8, little), b = v.getUint32(vo + i * 8 + 4, little);
          val.push(b ? a / b : 0);
        } if (val.length === 1) val = val[0];
      } else continue;
      out[want[tag]] = val;
    }
  }

  const WANT = { 0x010F: 'make', 0x0110: 'model', 0x0132: 'dateTime', 0x829A: 'exposureTime', 0x829D: 'fNumber', 0x8827: 'iso', 0x9003: 'dateOriginal', 0x9204: 'exposureBias', 0x920A: 'focalLength', 0xA405: 'focalLength35', 0xA434: 'lens', 0xA433: 'lensMake', 0xA432: 'lensSpec', 0xA001: 'colorSpace', 0x8822: 'program', 0xA403: 'whiteBalance', 0x9207: 'metering' };

  function iccName(v, start, len) {
    try {
      const tagCount = v.getUint32(start + 128);
      for (let i = 0; i < tagCount; i++) {
        const t = start + 132 + i * 12, sig = String.fromCharCode(v.getUint8(t), v.getUint8(t + 1), v.getUint8(t + 2), v.getUint8(t + 3));
        if (sig !== 'desc') continue;
        const off = start + v.getUint32(t + 4), type = String.fromCharCode(v.getUint8(off), v.getUint8(off + 1), v.getUint8(off + 2), v.getUint8(off + 3));
        if (type === 'desc') { const l = v.getUint32(off + 8); let s = ''; for (let k = 0; k < l - 1; k++) s += String.fromCharCode(v.getUint8(off + 12 + k)); return s; }
        if (type === 'mluc') { const l = v.getUint32(off + 20), o2 = v.getUint32(off + 24); let s = ''; for (let k = 0; k < l; k += 2) s += String.fromCharCode(v.getUint16(off + o2 + k)); return s; }
      }
    } catch (e) { /* ignore */ }
    return null;
  }

  function parse(buf) {
    const res = { exif: {}, icc: null };
    try {
      const v = new DataView(buf);
      if (v.getUint16(0) !== 0xFFD8) return res;
      let off = 2;
      while (off + 4 < v.byteLength) {
        const marker = v.getUint16(off), len = v.getUint16(off + 2);
        if (marker === 0xFFDA || marker < 0xFF00) break;
        if (marker === 0xFFE1 && v.getUint32(off + 4) === 0x45786966) {
          const tiff = off + 10, little = v.getUint16(tiff) === 0x4949, ifd0 = v.getUint32(tiff + 4, little);
          readIFD(v, tiff, ifd0, little, WANT, res.exif);
          (res.exif.__sub || []).slice().forEach(o => readIFD(v, tiff, o, little, WANT, res.exif));
          delete res.exif.__sub;
        } else if (marker === 0xFFE2 && !res.icc && v.getUint32(off + 4) === 0x4943435F) {
          res.icc = iccName(v, off + 18, len - 16);
        }
        off += 2 + len;
      }
    } catch (e) { /* ignore */ }
    return res;
  }

  function fmtShutter(t) { if (!t) return null; return t >= 1 ? t.toFixed(1) + ' s' : '1/' + Math.round(1 / t) + ' s'; }
  function describe(ex) {
    const rows = [];
    const add = (k, v) => { if (v !== undefined && v !== null && v !== '') rows.push([k, v]); };
    add('Camera', [ex.make, ex.model].filter(Boolean).join(' ').replace(/(\w+) \1/i, '$1'));
    add('Lens', ex.lens);
    add('Focal length', ex.focalLength ? Math.round(ex.focalLength) + ' mm' + (ex.focalLength35 && Math.round(ex.focalLength35) !== Math.round(ex.focalLength) ? ' (' + ex.focalLength35 + ' mm eq.)' : '') : null);
    add('Aperture', ex.fNumber ? 'f/' + (Math.round(ex.fNumber * 10) / 10) : null);
    add('Shutter', fmtShutter(ex.exposureTime));
    add('ISO', ex.iso);
    add('Exp. bias', ex.exposureBias !== undefined ? (ex.exposureBias > 0 ? '+' : '') + (Math.round(ex.exposureBias * 100) / 100) + ' EV' : null);
    add('Captured', ex.dateOriginal || ex.dateTime);
    return rows;
  }
  function captureTime(ex) {
    const s = ex.dateOriginal || ex.dateTime; if (!s) return null;
    const m = /(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)/.exec(s); return m ? Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : null;
  }
  g.Exif = { parse, describe, captureTime };
})(window);
