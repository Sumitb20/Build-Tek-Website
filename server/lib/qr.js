import zlib from 'node:zlib';

/**
 * Pure Node.js ISO/IEC 18004 QR Code Generator (Error Correction Level M, Byte Mode, Versions 1..15)
 * Zero external dependencies. Generates crisp SVG and PNG outputs locally.
 */

const ALIGNMENT_TABLE = [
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
  [6, 26, 48, 70]
];

// Level M RS blocks for Versions 1..15: tuples of [count, totalCount, dataCount, ...]
const RS_M_TABLE = [
  [1, 26, 16],
  [1, 44, 28],
  [1, 70, 44],
  [2, 50, 32],
  [2, 67, 43],
  [4, 43, 27],
  [4, 49, 31],
  [2, 60, 38, 2, 61, 39],
  [3, 58, 36, 2, 59, 37],
  [4, 69, 43, 1, 70, 44],
  [1, 80, 50, 4, 81, 51],
  [6, 58, 36, 2, 59, 37],
  [8, 59, 37, 1, 60, 38],
  [4, 64, 40, 5, 65, 41],
  [5, 65, 41, 5, 66, 42]
];

const EXP_TABLE = new Uint8Array(256);
const LOG_TABLE = new Uint8Array(256);
(() => {
  for (let i = 0; i < 8; i++) EXP_TABLE[i] = 1 << i;
  for (let i = 8; i < 256; i++) {
    EXP_TABLE[i] = EXP_TABLE[i - 4] ^ EXP_TABLE[i - 5] ^ EXP_TABLE[i - 6] ^ EXP_TABLE[i - 8];
  }
  for (let i = 0; i < 255; i++) {
    LOG_TABLE[EXP_TABLE[i]] = i;
  }
})();

function gexp(n) {
  let k = n;
  while (k < 0) k += 255;
  while (k >= 256) k -= 255;
  return EXP_TABLE[k];
}

function glog(n) {
  if (n < 1) throw new Error(`glog(${n})`);
  return LOG_TABLE[n];
}

function polyMul(p1, p2) {
  const num = new Uint8Array(p1.length + p2.length - 1);
  for (let i = 0; i < p1.length; i++) {
    for (let j = 0; j < p2.length; j++) {
      num[i + j] ^= gexp(glog(p1[i]) + glog(p2[j]));
    }
  }
  return num;
}

function getEcPoly(ecLen) {
  let a = new Uint8Array([1]);
  for (let i = 0; i < ecLen; i++) {
    a = polyMul(a, new Uint8Array([1, gexp(i)]));
  }
  return a;
}

function computeEcBytes(data, ecLen) {
  const gen = getEcPoly(ecLen);
  const work = new Uint8Array(data.length + ecLen);
  work.set(data);
  for (let i = 0; i < data.length; i++) {
    const coef = work[i];
    if (coef !== 0) {
      const factorLog = glog(coef);
      for (let j = 0; j < gen.length; j++) {
        work[i + j] ^= gexp(glog(gen[j]) + factorLog);
      }
    }
  }
  return work.slice(data.length);
}

function getRsBlocks(version) {
  const row = RS_M_TABLE[version - 1];
  const blocks = [];
  for (let i = 0; i < row.length; i += 3) {
    const count = row[i];
    const total = row[i + 1];
    const data = row[i + 2];
    for (let c = 0; c < count; c++) blocks.push({ total, data });
  }
  return blocks;
}

function selectVersion(byteLen) {
  for (let v = 1; v <= RS_M_TABLE.length; v++) {
    const blocks = getRsBlocks(v);
    const totalDataBytes = blocks.reduce((acc, b) => acc + b.data, 0);
    const countBits = v < 10 ? 8 : 16;
    const overheadBits = 4 + countBits;
    if (overheadBits + byteLen * 8 <= totalDataBytes * 8) {
      return v;
    }
  }
  throw new Error('Payload too long for QR Version 1..15 Level M');
}

function buildCodewords(bytes, version) {
  const blocks = getRsBlocks(version);
  const totalDataBytes = blocks.reduce((acc, b) => acc + b.data, 0);
  const bitBuf = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) {
      bitBuf.push((val >>> i) & 1);
    }
  };

  // Mode: Byte (0100)
  pushBits(0b0100, 4);
  pushBits(bytes.length, version < 10 ? 8 : 16);
  for (const b of bytes) pushBits(b, 8);

  const capBits = totalDataBytes * 8;
  const termLen = Math.min(4, capBits - bitBuf.length);
  pushBits(0, termLen);
  while (bitBuf.length % 8 !== 0) bitBuf.push(0);

  const dataBytes = [];
  for (let i = 0; i < bitBuf.length; i += 8) {
    let byte = 0;
    for (let b = 0; b < 8; b++) byte = (byte << 1) | bitBuf[i + b];
    dataBytes.push(byte);
  }
  let padFlip = 0;
  while (dataBytes.length < totalDataBytes) {
    dataBytes.push(padFlip % 2 === 0 ? 0xec : 0x11);
    padFlip++;
  }

  // Split & interleave RS blocks
  let offset = 0;
  let maxDc = 0;
  let maxEc = 0;
  const dcBlocks = [];
  const ecBlocks = [];
  for (const blk of blocks) {
    const slice = Uint8Array.from(dataBytes.slice(offset, offset + blk.data));
    offset += blk.data;
    const ecCount = blk.total - blk.data;
    const ec = computeEcBytes(slice, ecCount);
    dcBlocks.push(slice);
    ecBlocks.push(ec);
    if (slice.length > maxDc) maxDc = slice.length;
    if (ec.length > maxEc) maxEc = ec.length;
  }

  const finalCodewords = [];
  for (let i = 0; i < maxDc; i++) {
    for (const d of dcBlocks) {
      if (i < d.length) finalCodewords.push(d[i]);
    }
  }
  for (let i = 0; i < maxEc; i++) {
    for (const e of ecBlocks) {
      if (i < e.length) finalCodewords.push(e[i]);
    }
  }
  return Uint8Array.from(finalCodewords);
}

function getBchDigit(data) {
  let digit = 0;
  let d = data;
  while (d !== 0) {
    digit++;
    d >>>= 1;
  }
  return digit;
}

const G15 = (1 << 10) | (1 << 8) | (1 << 5) | (1 << 4) | (1 << 2) | (1 << 1) | 1;
const G15_MASK = (1 << 14) | (1 << 12) | (1 << 10) | (1 << 4) | (1 << 1);
const G18 =
  (1 << 12) | (1 << 11) | (1 << 10) | (1 << 9) | (1 << 8) | (1 << 5) | (1 << 2) | 1;

function getFormatInfo(maskPattern) {
  // Error Correction Level M indicator bits = 00
  const data = (0b00 << 3) | maskPattern;
  let d = data << 10;
  while (getBchDigit(d) - getBchDigit(G15) >= 0) {
    d ^= G15 << (getBchDigit(d) - getBchDigit(G15));
  }
  return ((data << 10) | d) ^ G15_MASK;
}

function getVersionInfo(version) {
  let d = version << 12;
  while (getBchDigit(d) - getBchDigit(G18) >= 0) {
    d ^= G18 << (getBchDigit(d) - getBchDigit(G18));
  }
  return (version << 12) | d;
}

function createMatrix(version) {
  const size = version * 4 + 17;
  // -1 = empty, 0 = light, 1 = dark
  const m = Array.from({ length: size }, () => new Int8Array(size).fill(-1));

  const placeFinder = (r0, c0) => {
    for (let r = -1; r <= 7; r++) {
      if (r0 + r < 0 || r0 + r >= size) continue;
      for (let c = -1; c <= 7; c++) {
        if (c0 + c < 0 || c0 + c >= size) continue;
        const dark =
          (r >= 0 && r <= 6 && (c === 0 || c === 6)) ||
          (c >= 0 && c <= 6 && (r === 0 || r === 6)) ||
          (r >= 2 && r <= 4 && c >= 2 && c <= 4);
        m[r0 + r][c0 + c] = dark ? 1 : 0;
      }
    }
  };

  placeFinder(0, 0);
  placeFinder(size - 7, 0);
  placeFinder(0, size - 7);

  // Alignment patterns
  const pos = ALIGNMENT_TABLE[version - 1] || [];
  for (let i = 0; i < pos.length; i++) {
    for (let j = 0; j < pos.length; j++) {
      const r = pos[i];
      const c = pos[j];
      if (m[r][c] !== -1) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dark = Math.abs(dr) === 2 || Math.abs(dc) === 2 || (dr === 0 && dc === 0);
          m[r + dr][c + dc] = dark ? 1 : 0;
        }
      }
    }
  }

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    if (m[i][6] === -1) m[i][6] = i % 2 === 0 ? 1 : 0;
    if (m[6][i] === -1) m[6][i] = i % 2 === 0 ? 1 : 0;
  }

  // Reserve format info areas & dark module
  m[size - 8][8] = 1;
  for (let i = 0; i < 15; i++) {
    if (i < 6) {
      m[i][8] = 0;
      m[8][size - 1 - i] = 0;
    } else if (i < 8) {
      m[i + 1][8] = 0;
      m[8][size - 1 - i] = 0;
    } else if (i === 8) {
      m[size - 7][8] = 0;
      m[8][7] = 0;
    } else {
      m[size - 15 + i][8] = 0;
      m[8][14 - i] = 0;
    }
  }

  // Reserve version info if V >= 7
  if (version >= 7) {
    for (let i = 0; i < 18; i++) {
      const r = Math.floor(i / 3);
      const c = (i % 3) + size - 11;
      m[r][c] = 0;
      m[c][r] = 0;
    }
  }

  return m;
}

function applyFormatAndVersion(m, version, maskPattern) {
  const size = m.length;
  const fmt = getFormatInfo(maskPattern);
  for (let i = 0; i < 15; i++) {
    const bit = ((fmt >>> i) & 1) === 1 ? 1 : 0;
    if (i < 6) m[i][8] = bit;
    else if (i < 8) m[i + 1][8] = bit;
    else m[size - 15 + i][8] = bit;

    if (i < 8) m[8][size - i - 1] = bit;
    else if (i < 9) m[8][15 - i - 1 + 1] = bit;
    else m[8][15 - i - 1] = bit;
  }
  m[size - 8][8] = 1;

  if (version >= 7) {
    const vInfo = getVersionInfo(version);
    for (let i = 0; i < 18; i++) {
      const bit = ((vInfo >>> i) & 1) === 1 ? 1 : 0;
      const r = Math.floor(i / 3);
      const c = (i % 3) + size - 11;
      m[r][c] = bit;
      m[c][r] = bit;
    }
  }
}

function maskBit(maskPattern, i, j) {
  switch (maskPattern) {
    case 0: return (i + j) % 2 === 0;
    case 1: return i % 2 === 0;
    case 2: return j % 3 === 0;
    case 3: return (i + j) % 3 === 0;
    case 4: return (Math.floor(i / 2) + Math.floor(j / 3)) % 2 === 0;
    case 5: return ((i * j) % 2) + ((i * j) % 3) === 0;
    case 6: return (((i * j) % 2) + ((i * j) % 3)) % 2 === 0;
    case 7: return (((i * j) % 3) + ((i + j) % 2)) % 2 === 0;
    default: return false;
  }
}

function placeData(m, codewords, maskPattern) {
  const size = m.length;
  let inc = -1;
  let row = size - 1;
  let bitIdx = 7;
  let byteIdx = 0;

  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    while (true) {
      for (let c = 0; c < 2; c++) {
        const x = col - c;
        if (m[row][x] === -1) {
          let dark = false;
          if (byteIdx < codewords.length) {
            dark = ((codewords[byteIdx] >>> bitIdx) & 1) === 1;
          }
          if (maskBit(maskPattern, row, x)) dark = !dark;
          m[row][x] = dark ? 1 : 0;
          bitIdx--;
          if (bitIdx === -1) {
            byteIdx++;
            bitIdx = 7;
          }
        }
      }
      row += inc;
      if (row < 0 || row >= size) {
        row -= inc;
        inc = -inc;
        break;
      }
    }
  }
}

function scorePenalty(m) {
  const n = m.length;
  let penalty = 0;

  // Rule 1: runs of >= 5 same-color modules
  for (let r = 0; r < n; r++) {
    let runColor = m[r][0];
    let runLen = 1;
    for (let c = 1; c < n; c++) {
      if (m[r][c] === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = m[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }
  for (let c = 0; c < n; c++) {
    let runColor = m[0][c];
    let runLen = 1;
    for (let r = 1; r < n; r++) {
      if (m[r][c] === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = m[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }

  // Rule 2: 2x2 blocks
  for (let r = 0; r < n - 1; r++) {
    for (let c = 0; c < n - 1; c++) {
      const v = m[r][c];
      if (v === m[r][c + 1] && v === m[r + 1][c] && v === m[r + 1][c + 1]) {
        penalty += 3;
      }
    }
  }

  // Rule 3: finder-like 1:1:3:1:1 patterns
  const matchPattern = (arr) =>
    arr[0] === 1 && arr[1] === 0 && arr[2] === 1 && arr[3] === 1 && arr[4] === 1 && arr[5] === 0 && arr[6] === 1;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c <= n - 11; c++) {
      const row = m[r];
      const hasA =
        row[c] === 0 && row[c + 1] === 0 && row[c + 2] === 0 && row[c + 3] === 0 &&
        matchPattern([row[c + 4], row[c + 5], row[c + 6], row[c + 7], row[c + 8], row[c + 9], row[c + 10]]);
      const hasB =
        matchPattern([row[c], row[c + 1], row[c + 2], row[c + 3], row[c + 4], row[c + 5], row[c + 6]]) &&
        row[c + 7] === 0 && row[c + 8] === 0 && row[c + 9] === 0 && row[c + 10] === 0;
      if (hasA || hasB) penalty += 40;
    }
  }
  for (let c = 0; c < n; c++) {
    for (let r = 0; r <= n - 11; r++) {
      const hasA =
        m[r][c] === 0 && m[r + 1][c] === 0 && m[r + 2][c] === 0 && m[r + 3][c] === 0 &&
        matchPattern([m[r + 4][c], m[r + 5][c], m[r + 6][c], m[r + 7][c], m[r + 8][c], m[r + 9][c], m[r + 10][c]]);
      const hasB =
        matchPattern([m[r][c], m[r + 1][c], m[r + 2][c], m[r + 3][c], m[r + 4][c], m[r + 5][c], m[r + 6][c]]) &&
        m[r + 7][c] === 0 && m[r + 8][c] === 0 && m[r + 9][c] === 0 && m[r + 10][c] === 0;
      if (hasA || hasB) penalty += 40;
    }
  }

  // Rule 4: dark ratio
  let darkCount = 0;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (m[r][c] === 1) darkCount++;
    }
  }
  const ratio = Math.abs((darkCount * 100) / (n * n) - 50) / 5;
  penalty += Math.floor(ratio) * 10;
  return penalty;
}

export function generateQrMatrix(text) {
  const bytes = Buffer.from(String(text), 'utf8');
  const version = selectVersion(bytes.length);
  const codewords = buildCodewords(bytes, version);

  let bestPenalty = Infinity;
  let bestMatrix = null;

  for (let mask = 0; mask < 8; mask++) {
    const m = createMatrix(version);
    placeData(m, codewords, mask);
    applyFormatAndVersion(m, version, mask);
    const penalty = scorePenalty(m);
    if (penalty < bestPenalty) {
      bestPenalty = penalty;
      bestMatrix = m;
    }
  }
  return bestMatrix;
}

export function renderQrSvg(text, { margin = 4, size = 360, darkColor = '#060b14', lightColor = '#ffffff' } = {}) {
  const matrix = generateQrMatrix(text);
  const n = matrix.length;
  const totalModules = n + margin * 2;
  const rects = [];
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (matrix[r][c] === 1) {
        rects.push(`<rect x="${c + margin}" y="${r + margin}" width="1" height="1"/>`);
      }
    }
  }
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalModules} ${totalModules}" width="${size}" height="${size}" shape-rendering="crispEdges">`,
    `<rect width="100%" height="100%" fill="${lightColor}"/>`,
    `<g fill="${darkColor}">`,
    rects.join(''),
    '</g>',
    '</svg>'
  ].join('\n');
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  const body = Buffer.concat([typeBuf, data]);
  crcBuf.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([lenBuf, body, crcBuf]);
}

export function renderQrPng(text, { margin = 4, scale = 10 } = {}) {
  const matrix = generateQrMatrix(text);
  const n = matrix.length;
  const imgSize = (n + margin * 2) * scale;

  // Grayscale 8-bit PNG (color type 0)
  const raw = Buffer.alloc(imgSize * (imgSize + 1));
  for (let y = 0; y < imgSize; y++) {
    const rowStart = y * (imgSize + 1);
    raw[rowStart] = 0; // filter None
    const mr = Math.floor(y / scale) - margin;
    for (let x = 0; x < imgSize; x++) {
      const mc = Math.floor(x / scale) - margin;
      const isDark = mr >= 0 && mr < n && mc >= 0 && mc < n && matrix[mr][mc] === 1;
      raw[rowStart + 1 + x] = isDark ? 0 : 255;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(imgSize, 0);
  ihdr.writeUInt32BE(imgSize, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 0; // grayscale
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

