(function () {
  "use strict";

  // ISO/IEC 18004 Level L parameters for Versions 1..14:
  // [ecPerBlock, blocksG1, dataPerBlockG1, blocksG2, dataPerBlockG2]
  const VERSION_PARAMS_L = [
    null,
    [7, 1, 19, 0, 0],
    [10, 1, 34, 0, 0],
    [15, 1, 55, 0, 0],
    [20, 1, 80, 0, 0],
    [26, 1, 108, 0, 0],
    [18, 2, 68, 0, 0],
    [20, 2, 78, 0, 0],
    [24, 2, 97, 0, 0],
    [30, 2, 116, 0, 0],
    [18, 2, 68, 2, 69],
    [20, 4, 81, 0, 0],
    [24, 2, 92, 2, 93],
    [26, 4, 107, 0, 0],
    [30, 3, 115, 1, 116],
  ];

  const ALIGN_POS = [
    null,
    [],
    [6, 18],
    [6, 22],
    [6, 26],
    [6, 30],
    [6, 34],
    [6, 22, 38],
    [6, 24, 42],
    [6, 26, 46],
    [6, 28, 50],
    [6, 30, 54],
    [6, 32, 58],
    [6, 34, 62],
    [6, 26, 46, 66],
  ];

  // GF(256) with primitive polynomial 0x11D
  const GF_EXP = new Uint8Array(512);
  const GF_LOG = new Uint8Array(256);
  (function initGF() {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      GF_EXP[i] = x;
      GF_LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) {
      GF_EXP[i] = GF_EXP[i - 255];
    }
  })();

  function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return GF_EXP[GF_LOG[a] + GF_LOG[b]];
  }

  function rsGeneratorPoly(degree) {
    let poly = new Uint8Array([1]);
    for (let i = 0; i < degree; i++) {
      const next = new Uint8Array(poly.length + 1);
      const factor = GF_EXP[i];
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], factor);
      }
      poly = next;
    }
    return poly;
  }

  function rsComputeEC(data, ecCount) {
    const gen = rsGeneratorPoly(ecCount);
    const buf = new Uint8Array(data.length + ecCount);
    buf.set(data, 0);
    for (let i = 0; i < data.length; i++) {
      const coef = buf[i];
      if (coef !== 0) {
        for (let j = 0; j < gen.length; j++) {
          buf[i + j] ^= gfMul(gen[j], coef);
        }
      }
    }
    return buf.slice(data.length);
  }

  function chooseVersion(byteLen) {
    for (let v = 1; v < VERSION_PARAMS_L.length; v++) {
      const [, b1, d1, b2, d2] = VERSION_PARAMS_L[v];
      const totalData = b1 * d1 + b2 * d2;
      const countBits = v <= 9 ? 8 : 16;
      const maxBytes = Math.floor((totalData * 8 - 4 - countBits) / 8);
      if (byteLen <= maxBytes) return v;
    }
    throw new Error("QR payload too long (max 458 bytes)");
  }

  function encodeDataCodewords(bytes, version) {
    const [, b1, d1, b2, d2] = VERSION_PARAMS_L[version];
    const totalData = b1 * d1 + b2 * d2;
    const countBits = version <= 9 ? 8 : 16;

    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i--) {
        bits.push((val >>> i) & 1);
      }
    };

    // Byte mode indicator = 0100
    pushBits(0b0100, 4);
    pushBits(bytes.length, countBits);
    for (let i = 0; i < bytes.length; i++) {
      pushBits(bytes[i], 8);
    }

    const totalBits = totalData * 8;
    const term = Math.min(4, totalBits - bits.length);
    pushBits(0, term);

    while (bits.length % 8 !== 0) bits.push(0);

    const codewords = new Uint8Array(totalData);
    const byteCount = bits.length / 8;
    for (let i = 0; i < byteCount; i++) {
      let val = 0;
      for (let b = 0; b < 8; b++) {
        val = (val << 1) | bits[i * 8 + b];
      }
      codewords[i] = val;
    }

    const pads = [0xec, 0x11];
    for (let i = byteCount; i < totalData; i++) {
      codewords[i] = pads[(i - byteCount) & 1];
    }

    return codewords;
  }

  function interleaveBlocks(dataCodewords, version) {
    const [ecLen, b1, d1, b2, d2] = VERSION_PARAMS_L[version];
    const dataBlocks = [];
    const ecBlocks = [];
    let offset = 0;

    for (let i = 0; i < b1; i++) {
      const blk = dataCodewords.slice(offset, offset + d1);
      offset += d1;
      dataBlocks.push(blk);
      ecBlocks.push(rsComputeEC(blk, ecLen));
    }
    for (let i = 0; i < b2; i++) {
      const blk = dataCodewords.slice(offset, offset + d2);
      offset += d2;
      dataBlocks.push(blk);
      ecBlocks.push(rsComputeEC(blk, ecLen));
    }

    const maxDataLen = Math.max(d1, d2);
    const result = [];
    for (let i = 0; i < maxDataLen; i++) {
      for (let b = 0; b < dataBlocks.length; b++) {
        if (i < dataBlocks[b].length) result.push(dataBlocks[b][i]);
      }
    }
    for (let i = 0; i < ecLen; i++) {
      for (let b = 0; b < ecBlocks.length; b++) {
        result.push(ecBlocks[b][i]);
      }
    }
    return result;
  }

  function bchFormatInfo(mask) {
    // Level L = 01 (2 bits), mask = 3 bits
    const data = (0b01 << 3) | mask;
    let rem = data << 10;
    const poly = 0b10100110111;
    for (let i = 14; i >= 10; i--) {
      if ((rem >>> i) & 1) {
        rem ^= poly << (i - 10);
      }
    }
    return ((data << 10) | rem) ^ 0x5412;
  }

  function bchVersionInfo(version) {
    let rem = version << 12;
    const poly = 0b1111100100101;
    for (let i = 17; i >= 12; i--) {
      if ((rem >>> i) & 1) {
        rem ^= poly << (i - 12);
      }
    }
    return (version << 12) | rem;
  }

  function createMatrix(size) {
    const modules = Array.from({ length: size }, () => new Uint8Array(size));
    const isFunc = Array.from({ length: size }, () => new Uint8Array(size));
    const set = (r, c, dark, func = true) => {
      if (r < 0 || c < 0 || r >= size || c >= size) return;
      modules[r][c] = dark ? 1 : 0;
      if (func) isFunc[r][c] = 1;
    };
    return { size, modules, isFunc, set };
  }

  function placeFinder(mat, top, left) {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = top + dr;
        const c = left + dc;
        if (r < 0 || c < 0 || r >= mat.size || c >= mat.size) continue;
        const inBox = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const border = dr === 0 || dr === 6 || dc === 0 || dc === 6;
        const center = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        mat.set(r, c, inBox && (border || center), true);
      }
    }
  }

  function placeAlignment(mat, cr, cc) {
    for (let dr = -2; dr <= 2; dr++) {
      for (let dc = -2; dc <= 2; dc++) {
        const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
        mat.set(cr + dr, cc + dc, dark, true);
      }
    }
  }

  function placeFunctionPatterns(mat, version) {
    const s = mat.size;
    placeFinder(mat, 0, 0);
    placeFinder(mat, 0, s - 7);
    placeFinder(mat, s - 7, 0);

    // Timing patterns
    for (let i = 8; i < s - 8; i++) {
      const dark = i % 2 === 0;
      if (!mat.isFunc[6][i]) mat.set(6, i, dark, true);
      if (!mat.isFunc[i][6]) mat.set(i, 6, dark, true);
    }

    // Dark module
    mat.set(s - 8, 8, true, true);

    // Alignment patterns
    const pos = ALIGN_POS[version];
    for (let i = 0; i < pos.length; i++) {
      for (let j = 0; j < pos.length; j++) {
        const r = pos[i];
        const c = pos[j];
        if (mat.isFunc[r][c]) continue;
        placeAlignment(mat, r, c);
      }
    }

    // Reserve format info cells
    for (let i = 0; i <= 8; i++) {
      if (i !== 6) {
        mat.set(8, i, false, true);
        mat.set(i, 8, false, true);
      }
    }
    for (let i = 0; i < 8; i++) {
      mat.set(8, s - 1 - i, false, true);
      mat.set(s - 1 - i, 8, false, true);
    }

    // Version info (>= 7)
    if (version >= 7) {
      const vBits = bchVersionInfo(version);
      for (let i = 0; i < 18; i++) {
        const dark = ((vBits >>> i) & 1) === 1;
        const a = s - 11 + (i % 3);
        const b = Math.floor(i / 3);
        mat.set(b, a, dark, true);
        mat.set(a, b, dark, true);
      }
    }
  }

  function placeDataBits(mat, codewords) {
    const s = mat.size;
    let bitIdx = 0;
    const totalBits = codewords.length * 8;
    let upward = true;

    for (let col = s - 1; col >= 1; col -= 2) {
      if (col === 6) col--;
      for (let step = 0; step < s; step++) {
        const r = upward ? s - 1 - step : step;
        for (let dc = 0; dc < 2; dc++) {
          const c = col - dc;
          if (mat.isFunc[r][c]) continue;
          let dark = false;
          if (bitIdx < totalBits) {
            const cw = codewords[bitIdx >>> 3];
            dark = ((cw >>> (7 - (bitIdx & 7))) & 1) === 1;
            bitIdx++;
          }
          mat.modules[r][c] = dark ? 1 : 0;
        }
      }
      upward = !upward;
    }
  }

  function maskBit(mask, r, c) {
    switch (mask) {
      case 0: return (r + c) % 2 === 0;
      case 1: return r % 2 === 0;
      case 2: return c % 3 === 0;
      case 3: return (r + c) % 3 === 0;
      case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
      case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
      case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
      case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
      default: return false;
    }
  }

  function applyFormatInfo(modules, size, mask) {
    const bits = bchFormatInfo(mask);
    // Bit 14 (MSB) down to 0
    for (let i = 0; i <= 5; i++) modules[8][i] = (bits >>> (14 - i)) & 1;
    modules[8][7] = (bits >>> 8) & 1;
    modules[8][8] = (bits >>> 7) & 1;
    modules[7][8] = (bits >>> 6) & 1;
    for (let i = 0; i <= 5; i++) modules[5 - i][8] = (bits >>> (5 - i)) & 1;

    for (let i = 0; i <= 6; i++) modules[size - 1 - i][8] = (bits >>> (14 - i)) & 1;
    for (let i = 0; i <= 7; i++) modules[8][size - 8 + i] = (bits >>> (7 - i)) & 1;
  }

  function penaltyScore(modules, size) {
    let score = 0;
    // Rule 1: runs of 5+ in rows and cols
    for (let r = 0; r < size; r++) {
      let runLen = 1;
      for (let c = 1; c < size; c++) {
        if (modules[r][c] === modules[r][c - 1]) {
          runLen++;
        } else {
          if (runLen >= 5) score += 3 + (runLen - 5);
          runLen = 1;
        }
      }
      if (runLen >= 5) score += 3 + (runLen - 5);
    }
    for (let c = 0; c < size; c++) {
      let runLen = 1;
      for (let r = 1; r < size; r++) {
        if (modules[r][c] === modules[r - 1][c]) {
          runLen++;
        } else {
          if (runLen >= 5) score += 3 + (runLen - 5);
          runLen = 1;
        }
      }
      if (runLen >= 5) score += 3 + (runLen - 5);
    }

    // Rule 2: 2x2 blocks
    for (let r = 0; r < size - 1; r++) {
      for (let c = 0; c < size - 1; c++) {
        const v = modules[r][c];
        if (v === modules[r][c + 1] && v === modules[r + 1][c] && v === modules[r + 1][c + 1]) {
          score += 3;
        }
      }
    }

    // Rule 3: finder-like patterns
    const p1 = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0];
    const p2 = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];
    for (let r = 0; r < size; r++) {
      for (let c = 0; c <= size - 11; c++) {
        let m1 = true;
        let m2 = true;
        for (let k = 0; k < 11; k++) {
          const v = modules[r][c + k];
          if (v !== p1[k]) m1 = false;
          if (v !== p2[k]) m2 = false;
        }
        if (m1 || m2) score += 40;
      }
    }
    for (let c = 0; c < size; c++) {
      for (let r = 0; r <= size - 11; r++) {
        let m1 = true;
        let m2 = true;
        for (let k = 0; k < 11; k++) {
          const v = modules[r + k][c];
          if (v !== p1[k]) m1 = false;
          if (v !== p2[k]) m2 = false;
        }
        if (m1 || m2) score += 40;
      }
    }

    // Rule 4: dark ratio
    let darkCount = 0;
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) darkCount += modules[r][c];
    }
    const pct = (darkCount * 100) / (size * size);
    score += Math.floor(Math.abs(pct - 50) / 5) * 10;

    return score;
  }

  function encodeMatrix(text) {
    const bytes = new TextEncoder().encode(String(text));
    const version = chooseVersion(bytes.length);
    const size = version * 4 + 17;
    const dataCw = encodeDataCodewords(bytes, version);
    const finalCw = interleaveBlocks(dataCw, version);

    const base = createMatrix(size);
    placeFunctionPatterns(base, version);
    placeDataBits(base, finalCw);

    let bestModules = null;
    let bestScore = Infinity;

    for (let mask = 0; mask < 8; mask++) {
      const candidate = base.modules.map((row) => row.slice());
      for (let r = 0; r < size; r++) {
        for (let c = 0; c < size; c++) {
          if (!base.isFunc[r][c] && maskBit(mask, r, c)) {
            candidate[r][c] ^= 1;
          }
        }
      }
      applyFormatInfo(candidate, size, mask);
      const s = penaltyScore(candidate, size);
      if (s < bestScore) {
        bestScore = s;
        bestModules = candidate;
      }
    }

    return { size, version, modules: bestModules };
  }

  function toSvg(text, pxSize) {
    const { size, modules } = encodeMatrix(text);
    const quiet = 4;
    const total = size + quiet * 2;
    const renderSize = pxSize || 220;
    let pathData = "";
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (modules[r][c]) {
          pathData += `M${c + quiet},${r + quiet}h1v1h-1z`;
        }
      }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="${renderSize}" height="${renderSize}" shape-rendering="crispEdges" role="img" aria-label="QR-код для подключения телефона"><rect width="${total}" height="${total}" fill="#FFFFFF"/><path d="${pathData}" fill="#111111"/></svg>`;
  }

  window.OporaQR = { encodeMatrix, toSvg };
})();
