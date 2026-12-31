// A QR code writer: byte mode, error correction L, versions 1 to 40, best
// mask of the eight. Returns the modules; drawing is the caller's. No DOM.

(function (root) {
  const api = root.CuimsPhone || (root.CuimsPhone = {});
  // Level L, by version: error correction codewords per block, and blocks.
  const ECC = [0, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30];
  const BLOCKS = [0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25];

  const EXP = new Uint8Array(512);
  const LOG = new Uint8Array(256);
  for (let i = 0, x = 1; i < 255; i += 1) {
    EXP[i] = EXP[i + 255] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 256) x ^= 0x11d;
  }
  const times = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

  function rawModules(version) {
    let bits = (16 * version + 128) * version + 64;
    if (version >= 2) {
      const align = Math.floor(version / 7) + 2;
      bits -= (25 * align - 10) * align - 55;
      if (version >= 7) bits -= 36;
    }
    return bits;
  }
  const dataCodewords = (version) => Math.floor(rawModules(version) / 8) - ECC[version] * BLOCKS[version];

  function remainder(data, degree) {
    let divisor = [1];
    for (let i = 0; i < degree; i += 1) {
      const next = [...divisor, 0];
      divisor.forEach((value, j) => { next[j + 1] ^= times(value, EXP[i]); });
      divisor = next;
    }
    const out = new Uint8Array(degree);
    for (const byte of data) {
      const factor = byte ^ out[0];
      out.copyWithin(0, 1);
      out[degree - 1] = 0;
      for (let i = 0; i < degree; i += 1) out[i] ^= times(divisor[i + 1], factor);
    }
    return out;
  }

  function codewords(bytes, version) {
    const capacity = dataCodewords(version);
    const bits = [];
    const put = (value, length) => { for (let i = length - 1; i >= 0; i -= 1) bits.push((value >>> i) & 1); };
    put(4, 4);
    put(bytes.length, version < 10 ? 8 : 16);
    for (const byte of bytes) put(byte, 8);
    put(0, Math.min(4, capacity * 8 - bits.length));
    while (bits.length % 8) bits.push(0);
    const data = [];
    for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((sum, bit) => sum * 2 + bit, 0));
    for (let pad = 0xec; data.length < capacity; pad ^= 0xec ^ 0x11) data.push(pad);

    const blocks = BLOCKS[version];
    const total = Math.floor(rawModules(version) / 8);
    const short = blocks - (total % blocks);
    const shortLength = Math.floor(total / blocks) - ECC[version];
    const parts = [];
    for (let i = 0, at = 0; i < blocks; i += 1) {
      const length = shortLength + (i < short ? 0 : 1);
      const part = data.slice(at, at + length);
      at += length;
      parts.push({ part, ecc: remainder(part, ECC[version]) });
    }
    const out = [];
    for (let i = 0; i <= shortLength; i += 1) for (const { part } of parts) if (i < part.length) out.push(part[i]);
    for (let i = 0; i < ECC[version]; i += 1) for (const { ecc } of parts) out.push(ecc[i]);
    return out;
  }

  const MASKS = [
    (x, y) => (x + y) % 2, (x, y) => y % 2, (x) => x % 3, (x, y) => (x + y) % 3,
    (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2, (x, y) => ((x * y) % 2) + ((x * y) % 3),
    (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2,
  ];

  function penalty(grid) {
    const size = grid.length;
    let score = 0;
    let dark = 0;
    const finder = /(?=00001011101|10111010000)/g;
    for (const lines of [grid, grid.map((_, x) => grid.map((row) => row[x]))]) {
      for (const line of lines) {
        const text = line.join("");
        for (const run of text.match(/0{5,}|1{5,}/g) || []) score += run.length - 2;
        score += 40 * [...text.matchAll(finder)].length;
      }
    }
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        dark += grid[y][x];
        if (x && y && grid[y][x] === grid[y - 1][x] && grid[y][x] === grid[y][x - 1] && grid[y][x] === grid[y - 1][x - 1]) score += 3;
      }
    }
    return score + 10 * Math.floor(Math.abs((dark * 100) / (size * size) - 50) / 5);
  }

  function qr(text) {
    const bytes = new TextEncoder().encode(text);
    let version = 1;
    while (version <= 40 && 4 + (version < 10 ? 8 : 16) + bytes.length * 8 > dataCodewords(version) * 8) version += 1;
    if (version > 40) throw new Error("too-long");
    const size = version * 4 + 17;
    const grid = Array.from({ length: size }, () => new Array(size).fill(0));
    const fixed = Array.from({ length: size }, () => new Array(size).fill(false));
    const set = (x, y, dark) => {
      if (x < 0 || y < 0 || x >= size || y >= size) return;
      grid[y][x] = dark ? 1 : 0;
      fixed[y][x] = true;
    };

    for (let i = 0; i < size; i += 1) {
      set(6, i, i % 2 === 0);
      set(i, 6, i % 2 === 0);
    }
    for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
      for (let dy = -4; dy <= 4; dy += 1) for (let dx = -4; dx <= 4; dx += 1) {
        const ring = Math.max(Math.abs(dx), Math.abs(dy));
        set(cx + dx, cy + dy, ring !== 2 && ring !== 4);
      }
    }
    if (version > 1) {
      const count = Math.floor(version / 7) + 2;
      const step = version === 32 ? 26 : Math.ceil((version * 4 + 4) / (count * 2 - 2)) * 2;
      const spots = [6];
      for (let at = size - 7; spots.length < count; at -= step) spots.splice(1, 0, at);
      spots.forEach((cx, i) => spots.forEach((cy, j) => {
        if ((!i && !j) || (!i && j === count - 1) || (i === count - 1 && !j)) return;
        for (let dy = -2; dy <= 2; dy += 1) for (let dx = -2; dx <= 2; dx += 1) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
      }));
    }
    const format = (mask) => {
      const data = (1 << 3) | mask;
      let rest = data;
      for (let i = 0; i < 10; i += 1) rest = (rest << 1) ^ ((rest >>> 9) * 0x537);
      const bits = ((data << 10) | rest) ^ 0x5412;
      const bit = (i) => (bits >>> i) & 1;
      for (let i = 0; i <= 5; i += 1) set(8, i, bit(i));
      set(8, 7, bit(6));
      set(8, 8, bit(7));
      set(7, 8, bit(8));
      for (let i = 9; i < 15; i += 1) set(14 - i, 8, bit(i));
      for (let i = 0; i < 8; i += 1) set(size - 1 - i, 8, bit(i));
      for (let i = 8; i < 15; i += 1) set(8, size - 15 + i, bit(i));
      set(8, size - 8, 1);
    };
    format(0);
    if (version >= 7) {
      let rest = version;
      for (let i = 0; i < 12; i += 1) rest = (rest << 1) ^ ((rest >>> 11) * 0x1f25);
      const bits = (version << 12) | rest;
      for (let i = 0; i < 18; i += 1) {
        const a = size - 11 + (i % 3);
        const b = Math.floor(i / 3);
        set(a, b, (bits >>> i) & 1);
        set(b, a, (bits >>> i) & 1);
      }
    }

    const words = codewords(bytes, version);
    let i = 0;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let vert = 0; vert < size; vert += 1) {
        for (let j = 0; j < 2; j += 1) {
          const x = right - j;
          const y = ((right + 1) & 2) === 0 ? size - 1 - vert : vert;
          if (fixed[y][x] || i >= words.length * 8) continue;
          grid[y][x] = (words[i >>> 3] >>> (7 - (i & 7))) & 1;
          i += 1;
        }
      }
    }

    const flip = (mask) => {
      for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) if (!fixed[y][x] && MASKS[mask](x, y) === 0) grid[y][x] ^= 1;
    };
    let best = 0;
    let lowest = Infinity;
    for (let mask = 0; mask < 8; mask += 1) {
      flip(mask);
      format(mask);
      const score = penalty(grid);
      if (score < lowest) [lowest, best] = [score, mask];
      flip(mask);
    }
    flip(best);
    format(best);
    return grid;
  }

  // One path, one unit per module, with the quiet zone QR readers need.
  function qrSvg(text, label) {
    const grid = qr(text);
    const size = grid.length + 8;
    const path = grid.map((row, y) => row.map((dark, x) => (dark ? `M${x + 4} ${y + 4}h1v1h-1z` : "")).join("")).join("");
    return `<svg class="qr" viewBox="0 0 ${size} ${size}" role="img" aria-label="${label}" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="#fff"/><path d="${path}" fill="#000"/></svg>`;
  }

  api.qr = qr;
  api.qrSvg = qrSvg;
})(globalThis);
