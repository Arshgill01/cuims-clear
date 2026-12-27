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
  // Bumped when the reader learns to read plans better: a plan read by an
  // older one is offered for reading again.
  const READER = 2;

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
    const digits = String(text ?? "").replace(/[^\d.]/g, "");
    if (!digits) return null;
    const value = Number(digits);
    return Number.isFinite(value) ? value : null;
  };

  // A cell that is only a number: "60", "7.5" ("Worksheet/Projects 1" is a
  // name, not a 1).
  const amount = (text) => (/^\d+(?:\.\d+)?$/.test(String(text ?? "").trim()) ? Number(String(text).trim()) : null);
  // Every page carries a header ("LECTURE PLAN", "Printed on …", y ≈ 756)
  // and a footer ("Page 3 of 5", who uploaded and approved it, y ≈ 37) on a
  // 792pt page: not part of any table, and a table running to the foot of a
  // page must not end at the footer's gap.
  const inBody = (item) => item.y > 60 && item.y < 745;
  const lineYs = (items, page, below) => [...new Set(items.filter((item) => item.page === page && inBody(item) && item.y < below).map((item) => Math.round(item.y * 10) / 10))].sort((a, b) => b - a);

  // The table under "Assessment Model": Sr No, Exam Name, Max Marks,
  // Weighted Marks. Each cell goes to the heading nearest it. A name too long
  // for its cell wraps onto a line of its own, with the marks on the first
  // line: that line joins the name above it. A table that runs to the foot of
  // a page goes on at the top of the next, under its headings again or not.
  function assessmentModel(items) {
    const title = find(items, "Assessment Model");
    const head = items.find((item) => title && item.page === title.page && item.text.toLowerCase() === "exam name" && item.y < title.y);
    if (!head) return [];
    let heads = row(items, head);
    const exams = [];
    let page = head.page;
    let lastY = head.y;
    let lastExamY = null;
    let pending = "";
    for (let pages = 0; pages < 4; pages += 1) {
      const fresh = page !== head.page;
      let ended = false;
      let sawRow = false;
      for (const lineY of lineYs(items, page, lastY - 3)) {
        // Rows are evenly spaced; a gap twice that ends the table.
        if (!(fresh && !sawRow) && lastY - lineY > 30) {
          ended = !fresh || exams.length > 0;
          break;
        }
        const cells = items.filter((item) => item.page === page && inBody(item) && same(item.y, lineY)).sort((a, b) => a.x - b.x);
        if (cells.some((cell) => cell.text.toLowerCase() === "exam name")) {
          heads = cells;
          lastY = lineY;
          sawRow = true;
          continue;
        }
        const by = {};
        for (const cell of cells) {
          const nearest = heads.reduce((best, item) => (Math.abs(centre(item) - centre(cell)) < Math.abs(centre(best) - centre(cell)) ? item : best), heads[0]);
          (by[nearest.text.toLowerCase()] ||= []).push(cell.text);
        }
        const name = (by["exam name"] || []).join(" ");
        const max = amount(by["max marks"]?.[0]);
        const weighted = amount(by["weighted marks"]?.[0]);
        const serial = by["sr no"]?.[0];
        const stray = Object.keys(by).some((key) => !["sr no", "exam name", "max marks", "weighted marks"].includes(key));
        if (stray || (serial != null && amount(serial) == null)) {
          ended = true;
          break;
        }
        if (name && max != null) {
          exams.push({ name: `${pending} ${name}`.trim(), max, weighted: weighted ?? max });
          pending = "";
          lastExamY = lineY;
        } else if (name && !by["max marks"] && !by["weighted marks"]) {
          // A wrapped name: its second line, close under the row above;
          // else the start of the next row's name.
          if (lastExamY != null && lastExamY - lineY < 14 && !pending) exams[exams.length - 1].name += ` ${name}`;
          else if (fresh && !sawRow) {
            ended = true;
            break;
          } else pending = `${pending} ${name}`.trim();
        } else if (!name && serial == null) {
          ended = true;
          break;
        }
        sawRow = true;
        lastY = lineY;
        if (exams.length > 40) break;
      }
      if (ended || !exams.length || !items.some((item) => item.page === page + 1)) break;
      page += 1;
      lastY = Infinity;
      lastExamY = null;
      pending = "";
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
      reader: READER,
    };
  }

  async function readPlan(bytes) {
    return parsePlan(await readItems(bytes));
  }

  api.readItems = readItems;
  api.textItems = textItems;
  api.parsePlan = parsePlan;
  api.readPlan = readPlan;
  api.READER = READER;
})(globalThis);
