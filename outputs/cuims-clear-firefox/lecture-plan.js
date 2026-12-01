// A course's lecture plan, as CUIMS's My Courses and Lecture Plan page hands
// it out: a PDF from Microsoft Reporting Services. No DOM and no library: the
// page streams are inflated with the browser's own DecompressionStream, the
// text operators give each string and where it sits, and the few cells we
// want are found by their headings.
//
// Kept from a plan: the course code, its credits and L-T-P split, the
// subject type (T/P/...), the course type, category, mode of assessment and
// delivery, and the assessment model (each exam's max and weighted marks).
// Nothing else (no names, outcomes or sessions).

(function (root) {
  const api = root.CuimsLecturePlan || (root.CuimsLecturePlan = {});

  const latin1 = (bytes) => {
    let text = "";
    for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return text;
  };

  // Bytes this script owns. In a Firefox content script a buffer that a
  // Response built hands back belongs to the page, and slicing it (subarray)
  // is refused ("Permission denied to access property constructor"): copy
  // it, which reads the bytes without asking for its constructor.
  function own(bytes) {
    const source = ArrayBuffer.isView(bytes) ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength) : new Uint8Array(bytes);
    const out = new Uint8Array(source.length);
    out.set(source);
    return out;
  }

  async function inflate(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate"));
    return own(await new Response(stream).arrayBuffer());
  }

  // Every Flate stream that is not an image: the pages' content.
  function contentStreams(pdf) {
    const text = latin1(pdf);
    const found = [];
    const pattern = /<<((?:[^<>]|<<[^<>]*>>)*)>>\s*stream\r?\n/g;
    let match;
    while ((match = pattern.exec(text))) {
      const dict = match[1];
      const start = match.index + match[0].length;
      const end = text.indexOf("endstream", start);
      if (end < 0) break;
      pattern.lastIndex = end;
      if (!/\/FlateDecode/.test(dict) || /\/Subtype\s*\/Image|\/DecodeParms|\/Type\s*\/XRef|\/Length1/.test(dict)) continue;
      const length = Number(dict.match(/\/Length\s+(\d+)(?!\s+\d+\s+R)/)?.[1]);
      const stop = Number.isFinite(length) && length > 0 && start + length <= end ? start + length : end;
      found.push(pdf.subarray(start, stop));
    }
    return found;
  }

  // "(Graded \\(GR\\))" -> "Graded (GR)"
  function literal(source, from) {
    let depth = 1;
    let out = "";
    let i = from;
    while (i < source.length && depth > 0) {
      const c = source[i];
      if (c === "\\") {
        const next = source[i + 1];
        const escapes = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f", "(": "(", ")": ")", "\\": "\\" };
        if (next in escapes) {
          out += escapes[next];
          i += 2;
        } else if (/[0-7]/.test(next)) {
          const octal = source.slice(i + 1, i + 4).match(/^[0-7]{1,3}/)[0];
          out += String.fromCharCode(parseInt(octal, 8));
          i += 1 + octal.length;
        } else {
          i += 2;
        }
        continue;
      }
      if (c === "(") depth += 1;
      if (c === ")") depth -= 1;
      if (depth > 0) out += c;
      i += 1;
    }
    return { text: out, end: i };
  }

  // The strings drawn in one content stream, with their position.
  function textItems(source, page = 0) {
    const items = [];
    const operands = [];
    let x = 0;
    let y = 0;
    let lineX = 0;
    let lineY = 0;
    let leading = 0;
    let size = 0;
    const show = (text) => {
      const clean = text.replace(/\s+/g, " ").trim();
      if (clean) items.push({ page, x, y, size, text: clean });
    };
    let i = 0;
    while (i < source.length) {
      const c = source[i];
      if (/\s/.test(c)) {
        i += 1;
        continue;
      }
      if (c === "%") {
        while (i < source.length && source[i] !== "\n" && source[i] !== "\r") i += 1;
        continue;
      }
      if (c === "(") {
        const read = literal(source, i + 1);
        operands.push(read.text);
        i = read.end;
        continue;
      }
      if (c === "<" && source[i + 1] !== "<") {
        // A hex string draws glyph ids in this producer's subset fonts: kept
        // as a placeholder so operator arity holds, but never shown.
        const end = source.indexOf(">", i);
        operands.push(null);
        i = end < 0 ? source.length : end + 1;
        continue;
      }
      if (c === "[") {
        const parts = [];
        i += 1;
        while (i < source.length && source[i] !== "]") {
          if (source[i] === "(") {
            const read = literal(source, i + 1);
            parts.push(read.text);
            i = read.end;
          } else if (source[i] === "<") {
            const end = source.indexOf(">", i);
            i = end < 0 ? source.length : end + 1;
          } else {
            const number = source.slice(i).match(/^-?\d*\.?\d+/);
            // A wide gap inside TJ is a space.
            if (number && Number(number[0]) < -200) parts.push(" ");
            i += number ? number[0].length : 1;
          }
        }
        operands.push(parts.join(""));
        i += 1;
        continue;
      }
      if (c === "/" || c === "<" || c === ">" || c === "{" || c === "}" || c === "]") {
        const token = source.slice(i).match(/^(\/[^\s/<>()[\]{}%]*|<<|>>|.)/)[0];
        operands.push(token);
        i += token.length;
        continue;
      }
      const token = source.slice(i).match(/^[^\s/<>()[\]{}%]+/)?.[0] || c;
      i += token.length;
      if (/^[-+]?\d*\.?\d+$/.test(token)) {
        operands.push(Number(token));
        continue;
      }
      const n = operands.map((value) => (typeof value === "number" ? value : NaN));
      const last = (k) => n[n.length - k];
      switch (token) {
        case "BT":
          x = y = lineX = lineY = 0;
          break;
        case "Tf":
          size = last(1) || size;
          break;
        case "TL":
          leading = last(1) || 0;
          break;
        case "Td":
        case "TD":
          lineX += last(2) || 0;
          lineY += last(1) || 0;
          if (token === "TD") leading = -(last(1) || 0);
          x = lineX;
          y = lineY;
          break;
        case "Tm":
          lineX = x = last(2) || 0;
          lineY = y = last(1) || 0;
          break;
        case "T*":
          lineY -= leading;
          x = lineX;
          y = lineY;
          break;
        case "Tj":
        case "TJ":
          if (typeof operands.at(-1) === "string") show(operands.at(-1));
          break;
        case "'":
        case '"':
          lineY -= leading;
          x = lineX;
          y = lineY;
          if (typeof operands.at(-1) === "string") show(operands.at(-1));
          break;
        default:
          break;
      }
      operands.length = 0;
    }
    return items;
  }

  async function readItems(bytes) {
    const pdf = own(bytes);
    if (latin1(pdf.subarray(0, 8)).indexOf("%PDF-") < 0) return [];
    const items = [];
    let page = 0;
    for (const stream of contentStreams(pdf)) {
      let inflated;
      try {
        inflated = await inflate(stream);
      } catch {
        continue;
      }
      const source = latin1(inflated);
      if (!/\bBT\b/.test(source) || !/T[jJ]\b/.test(source)) continue;
      items.push(...textItems(source, page));
      page += 1;
    }
    return items;
  }

  // ---- reading the plan's cells ----

  const same = (a, b) => Math.abs(a - b) < 1.5;
  const find = (items, text) => items.find((item) => item.text.toLowerCase() === text.toLowerCase());
  const row = (items, at) => items.filter((item) => item.page === at.page && same(item.y, at.y)).sort((a, b) => a.x - b.x);
  // The row just under a heading row: the nearest line below it, within 40pt.
  function rowBelow(items, heading) {
    const below = items.filter((item) => item.page === heading.page && item.y < heading.y - 3 && item.y > heading.y - 40);
    if (!below.length) return [];
    const top = Math.max(...below.map((item) => item.y));
    return below.filter((item) => same(item.y, top)).sort((a, b) => a.x - b.x);
  }
  const centre = (item) => item.x + item.text.length * (item.size || 8) * 0.26;

  // Headings and their values, by column: in order when the counts agree,
  // else each value to the heading whose centre is nearest.
  function columns(items, headingText) {
    const at = find(items, headingText);
    if (!at) return null;
    const heads = row(items, at);
    const values = rowBelow(items, at);
    const out = {};
    if (heads.length === values.length) heads.forEach((head, index) => (out[head.text.toLowerCase()] = values[index].text));
    else {
      for (const value of values) {
        const head = heads.reduce((best, item) => (Math.abs(centre(item) - centre(value)) < Math.abs(centre(best) - centre(value)) ? item : best), heads[0]);
        out[head.text.toLowerCase()] = value.text;
      }
    }
    return out;
  }

  const number = (text) => {
    const value = Number(String(text ?? "").replace(/[^\d.]/g, ""));
    return String(text ?? "").trim() !== "" && Number.isFinite(value) ? value : null;
  };

  function assessmentModel(items) {
    const title = find(items, "Assessment Model");
    const head = items.find((item) => title && item.page === title.page && item.text.toLowerCase() === "exam name" && item.y < title.y);
    if (!head) return [];
    const heads = row(items, head);
    const at = (name) => heads.find((item) => item.text.toLowerCase() === name);
    const cols = { name: at("exam name"), max: at("max marks"), weighted: at("weighted marks") };
    if (!cols.name || !cols.max) return [];
    const lines = [...new Set(items.filter((item) => item.page === head.page && item.y < head.y - 3).map((item) => Math.round(item.y * 10) / 10))].sort((a, b) => b - a);
    const exams = [];
    let lastY = head.y;
    for (const lineY of lines) {
      // Rows are evenly spaced; a gap twice that ends the table.
      if (lastY - lineY > 30) break;
      const cells = items.filter((item) => item.page === head.page && same(item.y, lineY));
      const near = (col) => col && cells.reduce((best, item) => (!best || Math.abs(centre(item) - centre(col)) < Math.abs(centre(best) - centre(col)) ? item : best), null);
      const name = near(cols.name);
      const max = number(near(cols.max)?.text);
      if (!name || max == null || /^\d+$/.test(name.text)) break;
      const weighted = number(near(cols.weighted)?.text);
      exams.push({ name: name.text, max, weighted: weighted ?? max });
      lastY = lineY;
      if (exams.length > 30) break;
    }
    return exams;
  }

  // Everything kept from one plan, or null when it is not one.
  function parsePlan(items) {
    const credits = columns(items, "Credit");
    if (!credits) return null;
    const codeHead = find(items, "Course Code");
    const code = codeHead ? row(items, codeHead).find((item) => item.x > codeHead.x && item !== codeHead)?.text || "" : "";
    const kind = columns(items, "Course Category") || {};
    const credit = number(credits.credit);
    if (credit == null) return null;
    return {
      code,
      credit,
      ltp: { lecture: number(credits.lecture) ?? 0, tutorial: number(credits.tutorial) ?? 0, practical: number(credits.practical) ?? 0 },
      subjectType: credits["subject type"] || "",
      courseType: kind["course type"] || "",
      category: kind["course category"] || "",
      assessment: kind["mode of assessment"] || "",
      delivery: kind["mode of delivery"] || "",
      exams: assessmentModel(items),
    };
  }

  async function readPlan(bytes) {
    return parsePlan(await readItems(bytes));
  }

  api.readItems = readItems;
  api.textItems = textItems;
  api.parsePlan = parsePlan;
  api.readPlan = readPlan;
})(globalThis);
