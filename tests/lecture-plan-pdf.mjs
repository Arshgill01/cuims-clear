// A lecture plan PDF shaped like the ones CUIMS's My Courses page hands out
// (Microsoft Reporting Services: Flate content streams, one BT/Td/Tj per
// cell), with invented values. Used by the lecture-plan and My Courses tests.
import { deflateSync } from "node:zlib";

const esc = (text) => String(text).replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
const cell = (x, y, text, font = "F3", size = 7.999) => `BT /${font} ${size} Tf 0 0 0 rg 452.718 TL ${x} ${y} Td (${esc(text)}) Tj T* ET\r\n`;

// `exams`: [name, max, weighted]; a "\n" in a name wraps it onto a second
// line under the first, which holds the marks. `splitAt` moves the rows from
// that index to the top of a third page (`repeatHeader` heads them again).
export function lecturePlanPdf({ code = "24ABT-101", credit = "4.00", ltp = [3, 1, 0], subjectType = "T", courseType = "Major Core", category = "Graded (GR)", assessment = "Theory Examination (ET)", delivery = "Theory (TH)", exams = [["External Theory", 60, 60], ["Assignment/PBL", 10, 10], ["Mid-Semester Test-1", 20, 10], ["Surprise Test", 12, 4]], splitAt = null, repeatHeader = false } = {}) {
  const heads = ["Lecture", "Tutorial", "Practical", "Self Study", "Skilling", "TC", "TGT", "TGP", "Studio", "Credit", "Subject Type"];
  const xs = [30.7, 82.6, 132.6, 182.8, 246.2, 300, 329, 358.8, 394.3, 452, 500.2];
  const values = [...ltp.map(String), "0", "0", "0", "0", "0", "0", credit, subjectType];
  let page1 = "\r\nq 18.0 72.9 576 658.4 re W n\r\n";
  page1 += cell(36, 760, "Institute/Department") + cell(220, 760, "INVENTED INSTITUTE");
  page1 += cell(36, 730, "Master Subject Coordinator Name:") + cell(220, 730, "A. Teacher");
  page1 += cell(36, 663.066, "Course Name", "F5") + cell(220, 663.066, "Invented Course", "F5") + cell(294.12, 663.066, "Course Code", "F5") + cell(428.76, 663.066, code, "F5");
  heads.forEach((head, index) => (page1 += cell(xs[index], 625.986, head, "F3", 9.999)));
  values.forEach((value, index) => (page1 += cell(xs[index] + 10, 609.498, value, "F3", 9.999)));
  page1 += cell(64.7, 579.258, "Course Type") + cell(196.6, 579.258, "Course Category") + cell(328.7, 579.258, "Mode of Assessment") + cell(466.1, 579.258, "Mode of Delivery");
  page1 += cell(68.6, 552.978, courseType) + cell(205.5, 552.978, category) + cell(319.8, 552.978, assessment) + cell(476.7, 552.978, delivery);
  // A subset font's glyph ids, and a TJ array with kerning: read past, not shown.
  page1 += "BT /F9 8 Tf 40 500 Td <00480065006C> Tj ET\r\nBT /F3 8 Tf 40 480 Td [(PE) -40 (O1)] TJ ET\r\nQ\r\n";
  const header = (y) => cell(74.8, y, "Sr No") + cell(190.9, y, "Exam Name") + cell(324.9, y, "Max Marks") + cell(452.7, y, "Weighted Marks");
  const rows = (list, first, top) => {
    let out = "";
    let y = top;
    list.forEach(([name, max, weighted], index) => {
      const [line, more] = String(name).split("\n");
      out += cell(84.8, y, String(first + index + 1)) + cell(180, y, line) + cell(343.7, y, String(max)) + cell(483.3, y, String(weighted));
      if (more) out += cell(180, y - 9.2, more);
      y -= more ? 27 : 18;
    });
    return { out, y };
  };
  const split = splitAt == null ? exams.length : splitAt;
  // Every page's header and footer, as the real plans have them.
  const furniture = (page) => cell(163.9, 756.4, "LECTURE PLAN", "F5", 11.999) + cell(451.3, 761.2, "Printed on 1/1/2026 9:00:00 AM", "F3", 7) + cell(20, 36.3, "Uploaded by E1 :: A. Teacher", "F3", 6) + cell(265.8, 37.3, `Page ${page} of 5`) + cell(444, 36.3, "Approved by E2 :: B. Teacher", "F3", 6);
  let page2 = "\r\nq\r\n" + furniture(3) + cell(250.3, 624.978, "Assessment Model", "F3", 9.999) + header(606.978);
  const before = rows(exams.slice(0, split), 0, 588.978);
  page2 += before.out;
  let page3 = "";
  let endY = before.y;
  if (split < exams.length) {
    page3 = "\r\nq\r\n" + furniture(4) + (repeatHeader ? header(720) : "");
    const after = rows(exams.slice(split), split, repeatHeader ? 702 : 720);
    page3 += after.out;
    endY = after.y;
  }
  const tail = cell(27.9, endY - 22, "CO vs PO/PSO", "F5") + cell(96.3, endY - 22, "PO1", "F5") + "Q\r\n";
  if (page3) page3 += tail;
  else page2 += tail;
  if (page3) page2 += "Q\r\n";

  const parts = ["%PDF-1.3\r\n", "1 0 obj\r\n[/PDF /Text /ImageB /ImageC /ImageI]\r\nendobj\r\n"];
  const stream = (id, body, extra = "") => {
    const data = deflateSync(Buffer.from(body, "latin1"));
    return Buffer.concat([Buffer.from(`${id} 0 obj\r\n<< /Length ${data.length} /Filter /FlateDecode${extra} >> stream\r\n`, "latin1"), data, Buffer.from("\r\nendstream\r\nendobj\r\n", "latin1")]);
  };
  // An image stream that must be skipped, then the two pages.
  return new Uint8Array(Buffer.concat([
    Buffer.from(parts.join(""), "latin1"),
    stream(5, "not text at all", " /Type /XObject /Subtype /Image /Width 1 /Height 1"),
    stream(8, page1),
    stream(9, page2),
    ...(page3 ? [stream(10, page3)] : []),
    Buffer.from("trailer\r\n<< /Root 2 0 R >>\r\n%%EOF\r\n", "latin1"),
  ]));
}
