/**
 * Builds the PDF documents (with QR code). Four layouts, all drawn with pdf-lib and the built-in PDF fonts
 * (no font files needed):
 *   DEGREE / DIPLOMA  -> landscape award certificate (guilloche border, rosette watermark, seal, micro-text)
 *   TRANSCRIPT        -> portrait multi-page academic record (header band, course tables, summary, grade key)
 *   CLEARANCE and any other type -> portrait form / letter with the office sign-off table
 *
 * Only the fingerprinted fields (docId, docType, regNo, name, program, issuedOn, salt) are tamper-evident.
 * Everything else printed here (serial, course table, classification split out of "program") is for display.
 */
const { PDFDocument, StandardFonts, rgb, degrees } = require("pdf-lib");
const QRCode = require("qrcode");

const TITLES = {
  CLEARANCE: "STUDENT CLEARANCE FORM",
  TRANSCRIPT: "OFFICIAL ACADEMIC TRANSCRIPT",
  DEGREE: "DEGREE CERTIFICATE",
  DIPLOMA: "DIPLOMA CERTIFICATE",
  STUDENT_STATUS: "LETTER OF STUDENT STATUS",
};

const C = {
  green: rgb(0.059, 0.239, 0.141),
  green2: rgb(0.1, 0.42, 0.25),
  greenSoft: rgb(0.86, 0.92, 0.88),
  gold: rgb(0.722, 0.537, 0.169),
  goldSoft: rgb(0.96, 0.92, 0.82),
  ink: rgb(0.1, 0.1, 0.1),
  grey: rgb(0.38, 0.38, 0.38),
  line: rgb(0.8, 0.8, 0.78),
  paper: rgb(0.995, 0.989, 0.962),
  white: rgb(1, 1, 1),
  red: rgb(0.7, 0.1, 0.1),
};

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

// Standard PDF fonts only support basic Latin characters; replace anything else so generation never crashes.
const safe = (s) =>
  String(s ?? "")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\x20-\x7E]/g, "?");

function fmtDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ""));
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : String(iso || "");
}

/** The APEX side sends "<Award title>, <Classification>, Class of <year>" in `program`. Split it for display. */
function splitAward(program, details = {}) {
  let title = details.awardTitle || null;
  let classification = details.classification ?? null;
  if (!title) {
    const parts = String(program || "").split(", ").map((s) => s.trim()).filter(Boolean);
    if (parts.length && /^Class of \d{4}$/i.test(parts[parts.length - 1])) parts.pop();
    title = parts[0] || String(program || "");
    if (classification === null && parts.length > 1) classification = parts.slice(1).join(", ");
  }
  return { title, classification: classification || null };
}

async function loadFonts(pdf) {
  return {
    tr: await pdf.embedFont(StandardFonts.TimesRoman),
    trb: await pdf.embedFont(StandardFonts.TimesRomanBold),
    tri: await pdf.embedFont(StandardFonts.TimesRomanItalic),
    trbi: await pdf.embedFont(StandardFonts.TimesRomanBoldItalic),
    h: await pdf.embedFont(StandardFonts.Helvetica),
    hb: await pdf.embedFont(StandardFonts.HelveticaBold),
    c: await pdf.embedFont(StandardFonts.Courier),
    cb: await pdf.embedFont(StandardFonts.CourierBold),
  };
}

function tools(page) {
  const { width: W, height: H } = page.getSize();
  const w = (s, font, size) => font.widthOfTextAtSize(safe(s), size);
  return {
    W,
    H,
    w,
    center(text, y, size, font, color = C.ink, cx = W / 2) {
      const t = safe(text);
      page.drawText(t, { x: cx - font.widthOfTextAtSize(t, size) / 2, y, size, font, color });
    },
    left(text, x, y, size, font, color = C.ink) {
      page.drawText(safe(text), { x, y, size, font, color });
    },
    right(text, xr, y, size, font, color = C.ink) {
      const t = safe(text);
      page.drawText(t, { x: xr - font.widthOfTextAtSize(t, size), y, size, font, color });
    },
  };
}

function wrap(text, font, size, maxW) {
  const words = safe(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = "";
  for (const word of words) {
    const t = cur ? cur + " " + word : word;
    if (font.widthOfTextAtSize(t, size) <= maxW || !cur) cur = t;
    else {
      lines.push(cur);
      cur = word;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

// ---- drawing helpers (long curves are one SVG path each, which keeps the PDF small) ----
function strokePath(page, H, pts, { color, thickness = 0.5, opacity = 0.6 }) {
  if (pts.length < 2) return;
  const d = pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)} ${(H - p[1]).toFixed(1)}`).join(" ");
  page.drawSvgPath(d, { x: 0, y: H, borderColor: color, borderWidth: thickness, borderOpacity: opacity });
}

function waveH(page, H, x0, x1, yc, amp, wl, phase, style) {
  const pts = [];
  for (let x = x0; x <= x1; x += 3) pts.push([x, yc + amp * Math.sin(((x - x0) / wl) * 2 * Math.PI + phase)]);
  strokePath(page, H, pts, style);
}
function waveV(page, H, xc, y0, y1, amp, wl, phase, style) {
  const pts = [];
  for (let y = y0; y <= y1; y += 3) pts.push([xc + amp * Math.sin(((y - y0) / wl) * 2 * Math.PI + phase), y]);
  strokePath(page, H, pts, style);
}

/** Spirograph-style rosette used as a faint background watermark. */
function rosette(page, H, cx, cy, R, style) {
  const r = R * 0.37;
  const d = R * 0.62;
  const pts = [];
  const turns = 37; // R/r reduces to 100/37, so the curve closes after 37 turns
  for (let i = 0; i <= 1400; i++) {
    const t = (i / 1400) * turns * 2 * Math.PI;
    pts.push([cx + (R - r) * Math.cos(t) + d * Math.cos(((R - r) / r) * t), cy + (R - r) * Math.sin(t) - d * Math.sin(((R - r) / r) * t)]);
  }
  strokePath(page, H, pts, style);
}

function microText(page, f, text, x0, x1, y, color = C.green2) {
  const size = 2.3;
  let s = "";
  const unit = safe(text) + "  ";
  while (f.h.widthOfTextAtSize(s, size) < x1 - x0) s += unit;
  while (s.length && f.h.widthOfTextAtSize(s, size) > x1 - x0) s = s.slice(0, -1);
  page.drawText(s, { x: x0, y, size, font: f.h, color, opacity: 0.85 });
}

function seal(page, H, f, cx, cy, r) {
  const pts = [];
  const n = 24;
  for (let i = 0; i <= n * 2; i++) {
    const a = (i / (n * 2)) * 2 * Math.PI;
    const rr = i % 2 ? r * 0.84 : r;
    pts.push([cx + rr * Math.cos(a), cy + rr * Math.sin(a)]);
  }
  page.drawSvgPath(
    pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)} ${(H - p[1]).toFixed(1)}`).join(" ") + " Z",
    { x: 0, y: H, color: C.goldSoft, borderColor: C.gold, borderWidth: 1 },
  );
  page.drawCircle({ x: cx, y: cy, size: r * 0.72, borderColor: C.gold, borderWidth: 1.2 });
  page.drawCircle({ x: cx, y: cy, size: r * 0.6, borderColor: C.green, borderWidth: 0.6 });
  const t = tools(page);
  t.center("MUT", cy - 2, r * 0.42, f.trb, C.green, cx);
  t.center("OFFICIAL SEAL", cy - r * 0.38, 4.6, f.hb, C.gold, cx);
  t.center("PROTOTYPE", cy + r * 0.34, 4.6, f.hb, C.gold, cx);
}

async function qrImage(pdf, url) {
  const png = await QRCode.toBuffer(url, { errorCorrectionLevel: "M", margin: 1, width: 360 });
  return pdf.embedPng(png);
}

/** QR card with the verification instructions. Returns nothing; draws at (x, y) = bottom-left. */
async function verifyBlock(pdf, page, f, { x, y, size, verifyUrl, docId, instructionsWidth = 190, light = false }) {
  const t = tools(page);
  const img = await qrImage(pdf, verifyUrl);
  page.drawRectangle({ x: x - 4, y: y - 4, width: size + 8, height: size + 8, color: C.white, borderColor: C.gold, borderWidth: 0.8 });
  page.drawImage(img, { x, y, width: size, height: size });
  const tx = x + size + 12;
  t.left("SCAN TO VERIFY", tx, y + size - 8, 9, f.hb, C.green);
  const lines = wrap(
    "After scanning, type the name or registration number printed on this document. The page checks it against the blockchain record. Also compare with the holder's ID.",
    f.h, 6.8, instructionsWidth,
  );
  let ly = y + size - 21;
  for (const l of lines) {
    t.left(l, tx, ly, 6.8, f.h, C.grey);
    ly -= 8.6;
  }
  if (!light) {
    t.left(String(verifyUrl).split("#")[0], tx, Math.max(ly - 2, y), 6.2, f.h, C.green2);
    t.left("Document ID " + docId, tx, Math.max(ly - 11, y - 9), 5.6, f.c, C.grey);
  }
}

function footerNote(page, f, y, text = "PROTOTYPE - DEMONSTRATION DOCUMENT - NOT AN OFFICIAL RECORD") {
  tools(page).center(text, y, 6.8, f.hb, C.red);
}

// =====================================================================
// 1. DEGREE / DIPLOMA : landscape award certificate
// =====================================================================
async function drawAward(pdf, f, p) {
  const page = pdf.addPage([841.89, 595.28]);
  const t = tools(page);
  const { W, H } = t;
  page.drawRectangle({ x: 0, y: 0, width: W, height: H, color: C.paper });

  // watermark rosette
  rosette(page, H, W / 2, H / 2 - 5, 150, { color: C.green2, thickness: 0.35, opacity: 0.16 });

  // border: outer green frame, guilloche band, inner gold frame
  page.drawRectangle({ x: 14, y: 14, width: W - 28, height: H - 28, borderColor: C.green, borderWidth: 3 });
  const style1 = { color: C.green2, thickness: 0.55, opacity: 0.7 };
  const style2 = { color: C.gold, thickness: 0.55, opacity: 0.85 };
  const yTop = H - 25, yBot = 25, xL = 25, xR = W - 25;
  for (const [ph, st] of [[0, style1], [Math.PI, style2]]) {
    waveH(page, H, xL + 8, xR - 8, yTop, 4.2, 22, ph, st);
    waveH(page, H, xL + 8, xR - 8, yBot, 4.2, 22, ph, st);
    waveV(page, H, xL, yBot + 8, yTop - 8, 4.2, 22, ph, st);
    waveV(page, H, xR, yBot + 8, yTop - 8, 4.2, 22, ph, st);
  }
  page.drawRectangle({ x: 36, y: 36, width: W - 72, height: H - 72, borderColor: C.gold, borderWidth: 1.1 });
  page.drawRectangle({ x: 40, y: 40, width: W - 80, height: H - 80, borderColor: C.green, borderWidth: 0.5 });
  for (const [cx, cy] of [[25, 25], [W - 25, 25], [25, H - 25], [W - 25, H - 25]]) {
    page.drawRectangle({ x: cx - 7, y: cy - 7, width: 14, height: 14, color: C.paper, borderColor: C.green, borderWidth: 1.2 });
    page.drawRectangle({ x: cx - 3, y: cy - 3, width: 6, height: 6, color: C.gold });
  }
  microText(page, f, `${p.institution.toUpperCase()} - AUTHENTIC ACADEMIC AWARD - VERIFY BY QR`, 46, W - 46, H - 46.5);
  microText(page, f, `${p.institution.toUpperCase()} - AUTHENTIC ACADEMIC AWARD - VERIFY BY QR`, 46, W - 46, 44);

  // serial number (top right)
  if (p.serial) {
    t.right("No. " + p.serial, W - 58, H - 60, 10.5, f.cb, C.red);
  }
  if (p.details?.linkedRef) {
    t.right("Transcript ref. " + p.details.linkedRef, W - 58, H - 70, 7, f.c, C.grey);
  }

  // header
  t.center(p.institution.toUpperCase(), H - 96, 25, f.trb, C.green);
  t.center("Innovation for Prosperity", H - 114, 11.5, f.tri, C.gold);
  page.drawLine({ start: { x: W / 2 - 150, y: H - 124 }, end: { x: W / 2 - 10, y: H - 124 }, thickness: 0.8, color: C.gold });
  page.drawLine({ start: { x: W / 2 + 10, y: H - 124 }, end: { x: W / 2 + 150, y: H - 124 }, thickness: 0.8, color: C.gold });
  page.drawRectangle({ x: W / 2 - 3, y: H - 127, width: 6, height: 6, color: C.gold, rotate: degrees(45) });

  const isDiploma = p.docType === "DIPLOMA";
  t.center(isDiploma ? "DIPLOMA CERTIFICATE" : "DEGREE CERTIFICATE", H - 152, 13, f.hb, C.grey);
  t.center("This is to certify that", H - 178, 12.5, f.tri, C.grey);

  // name
  let nameSize = 36;
  while (t.w(p.name, f.trbi, nameSize) > W - 220 && nameSize > 18) nameSize -= 1;
  t.center(p.name, H - 220, nameSize, f.trbi, C.green);
  const nw = Math.min(t.w(p.name, f.trbi, nameSize) + 60, W - 160);
  page.drawLine({ start: { x: W / 2 - nw / 2, y: H - 230 }, end: { x: W / 2 + nw / 2, y: H - 230 }, thickness: 0.8, color: C.gold });
  t.center(`Registration No. ${p.regNo}`, H - 246, 10, f.h, C.grey);

  t.center("having fulfilled all the requirements prescribed by the Senate of the University, is hereby awarded the", H - 272, 11.5, f.tri, C.grey);

  const { title, classification } = splitAward(p.program, p.details);
  let ts = 21;
  while (t.w(title, f.trb, ts) > W - 200 && ts > 12) ts -= 1;
  t.center(title, H - 304, ts, f.trb, C.ink);
  if (classification) {
    const label = isDiploma ? `with ${classification}` : `with ${classification}`;
    t.center(label, H - 326, 14, f.tri, C.gold);
  }
  t.center(`Conferred on ${fmtDate(p.issuedOn)}`, H - 352, 11.5, f.tr, C.ink);

  // bottom: verify block (left), seal (centre), signatures (right)
  await verifyBlock(pdf, page, f, { x: 64, y: 70, size: 84, verifyUrl: p.verifyUrl, docId: p.docId, instructionsWidth: 150 });
  seal(page, H, f, W / 2 + 12, 112, 42);
  const sx1 = 520, sx2 = 650;
  for (const [x, label] of [[sx1, "Registrar (Academic Affairs)"], [sx2 + 10, "Vice-Chancellor"]]) {
    page.drawLine({ start: { x, y: 106 }, end: { x: x + 125, y: 106 }, thickness: 0.7, color: C.ink });
    t.center(label, 95, 7.5, f.hb, C.grey, x + 62.5);
  }
  t.center("Authorised signatures", 120, 6.5, f.tri, C.grey, (sx1 + sx2 + 135) / 2);
  footerNote(page, f, 52);
}

// =====================================================================
// 2. TRANSCRIPT : portrait, multi-page
// =====================================================================
async function drawTranscript(pdf, f, p) {
  const d = p.details || {};
  const courses = Array.isArray(d.courses) ? d.courses : [];
  const pages = [];
  const M = 40; // margin

  function newPage(first) {
    const page = pdf.addPage([595.28, 841.89]);
    const t = tools(page);
    const { W, H } = t;
    page.drawRectangle({ x: 0, y: 0, width: W, height: H, color: C.paper });
    if (first) {
      page.drawRectangle({ x: 0, y: H - 104, width: W, height: 104, color: C.green });
      page.drawRectangle({ x: 0, y: H - 108, width: W, height: 4, color: C.gold });
      t.left(p.institution.toUpperCase(), M, H - 42, 17, f.trb, C.white);
      t.left("Innovation for Prosperity", M, H - 57, 9.5, f.tri, C.goldSoft);
      t.left("OFFICIAL ACADEMIC TRANSCRIPT", M, H - 84, 11.5, f.hb, C.gold);
      if (p.serial) t.right("No. " + p.serial, W - M, H - 84, 10.5, f.cb, C.goldSoft);
      t.right("Issued " + fmtDate(p.issuedOn), W - M, H - 57, 8, f.h, C.goldSoft);
      microText(page, f, `${p.institution.toUpperCase()} - OFFICIAL ACADEMIC RECORD`, M, W - M, H - 98, C.goldSoft);
    } else {
      page.drawRectangle({ x: 0, y: H - 46, width: W, height: 46, color: C.green });
      page.drawRectangle({ x: 0, y: H - 49, width: W, height: 3, color: C.gold });
      t.left(p.institution.toUpperCase() + "  |  TRANSCRIPT (continued)", M, H - 29, 10, f.hb, C.white);
      t.right(p.name + "  -  " + p.regNo, W - M, H - 29, 8.5, f.h, C.goldSoft);
    }
    pages.push(page);
    return page;
  }

  let page = newPage(true);
  let t = tools(page);
  const { W, H } = t;
  let y = H - 136;

  // student details grid
  const { title, classification } = splitAward(p.program, d);
  const cells = [
    ["STUDENT NAME", p.name],
    ["REGISTRATION NO.", p.regNo],
    ["PROGRAMME", title],
    ["AWARD CLASSIFICATION", classification || "-"],
    ["CUMULATIVE GPA", d.cgpa != null ? String(d.cgpa) + " / 4.0" : "-"],
    ["TOTAL CREDIT UNITS", d.totalUnits != null ? String(d.totalUnits) : String(courses.reduce((a, c) => a + (Number(c.credits) || 0), 0) || "-")],
  ];
  const colW = (W - 2 * M) / 2;
  page.drawRectangle({ x: M, y: y - 82, width: W - 2 * M, height: 90, color: C.white, borderColor: C.line, borderWidth: 0.8 });
  cells.forEach(([lab, val], i) => {
    const cx = M + 12 + (i % 2) * colW;
    const cy = y - 10 - Math.floor(i / 2) * 26;
    t.left(lab, cx, cy, 6.3, f.hb, C.grey);
    let size = 10.5;
    while (t.w(val, f.hb, size) > colW - 24 && size > 7) size -= 0.5;
    t.left(val, cx, cy - 11, size, f.hb, C.ink);
  });
  y -= 108;

  const colX = { code: M + 10, title: M + 78, cr: W - M - 118, marks: W - M - 70, grade: W - M - 22 };
  const rowH = 15;

  function ensure(space) {
    if (y - space < 100) {
      page = newPage(false);
      t = tools(page);
      y = H - 74;
    }
  }

  // course tables grouped by year / semester
  const groups = [];
  for (const c of courses) {
    const key = `${c.year || 1}-${c.sem || 1}`;
    let g = groups.find((x) => x.key === key);
    if (!g) groups.push((g = { key, year: c.year || 1, sem: c.sem || 1, rows: [] }));
    g.rows.push(c);
  }
  const pts = (g) => (String(g).toUpperCase() === "A" ? 4 : g === "B" ? 3 : g === "C" ? 2 : g === "D" ? 1 : 0);

  for (const g of groups) {
    ensure(rowH * (g.rows.length + 3));
    page.drawRectangle({ x: M, y: y - 17, width: W - 2 * M, height: 19, color: C.green });
    t.left(`YEAR ${g.year}  -  SEMESTER ${g.sem}`, M + 10, y - 11.5, 8.5, f.hb, C.white);
    const units = g.rows.reduce((a, c) => a + (Number(c.credits) || 0), 0);
    const gp = units ? g.rows.reduce((a, c) => a + pts(c.grade) * (Number(c.credits) || 0), 0) / units : 0;
    t.right(`Units ${units}   |   GPA ${gp.toFixed(2)}`, W - M - 10, y - 11.5, 8, f.hb, C.goldSoft);
    y -= 19;
    page.drawRectangle({ x: M, y: y - 14, width: W - 2 * M, height: 14, color: C.greenSoft });
    t.left("CODE", colX.code, y - 10, 6.5, f.hb, C.green);
    t.left("COURSE UNIT", colX.title, y - 10, 6.5, f.hb, C.green);
    t.right("CREDITS", colX.cr + 36, y - 10, 6.5, f.hb, C.green);
    t.right("MARKS", colX.marks + 30, y - 10, 6.5, f.hb, C.green);
    t.right("GRADE", colX.grade + 14, y - 10, 6.5, f.hb, C.green);
    y -= 14;
    g.rows.forEach((c, i) => {
      if (i % 2) page.drawRectangle({ x: M, y: y - rowH, width: W - 2 * M, height: rowH, color: rgb(0.975, 0.98, 0.97) });
      t.left(c.code, colX.code, y - 10.5, 8.5, f.c, C.ink);
      let title = safe(c.title);
      while (t.w(title, f.h, 8.5) > colX.cr - colX.title - 30 && title.length > 4) title = title.slice(0, -2);
      t.left(title, colX.title, y - 10.5, 8.5, f.h, C.ink);
      t.right(String(c.credits), colX.cr + 36, y - 10.5, 8.5, f.h, C.ink);
      t.right(String(c.marks), colX.marks + 30, y - 10.5, 8.5, f.h, C.ink);
      t.right(String(c.grade), colX.grade + 14, y - 10.5, 8.5, f.hb, C.green);
      y -= rowH;
    });
    page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.6, color: C.line });
    y -= 12;
  }

  // summary + grade key + signatures + verify block
  ensure(230);
  const boxW = (W - 2 * M - 20) / 3;
  const summary = [
    ["CUMULATIVE GPA", d.cgpa != null ? Number(d.cgpa).toFixed(2) : "-"],
    ["TOTAL CREDIT UNITS", cells[5][1]],
    ["FINAL CLASSIFICATION", classification || "-"],
  ];
  summary.forEach(([lab, val], i) => {
    const bx = M + i * (boxW + 10);
    page.drawRectangle({ x: bx, y: y - 44, width: boxW, height: 46, color: C.goldSoft, borderColor: C.gold, borderWidth: 0.8 });
    t.center(lab, y - 12, 6.3, f.hb, C.grey, bx + boxW / 2);
    let size = 14;
    while (t.w(val, f.trb, size) > boxW - 12 && size > 7) size -= 0.5;
    t.center(val, y - 32, size, f.trb, C.green, bx + boxW / 2);
  });
  y -= 62;

  t.left("GRADING KEY (illustrative)", M, y, 7, f.hb, C.green);
  t.left("A  70-100 (4.0)    B  60-69 (3.0)    C  50-59 (2.0)    D  40-49 (1.0)    E  below 40 (0.0)", M, y - 11, 7.5, f.h, C.grey);
  t.left("Final classification: First Class 3.5-4.0 | Second Class Upper 3.0-3.49 | Second Class Lower 2.5-2.99 | Pass 2.0-2.49", M, y - 21, 7.5, f.h, C.grey);
  y -= 40;

  await verifyBlock(pdf, page, f, { x: M + 4, y: y - 80, size: 78, verifyUrl: p.verifyUrl, docId: p.docId, instructionsWidth: 170 });
  seal(page, H, f, W - M - 190, y - 40, 34);
  page.drawLine({ start: { x: W - M - 125, y: y - 50 }, end: { x: W - M, y: y - 50 }, thickness: 0.7, color: C.ink });
  t.center("Registrar (Academic Affairs)", y - 61, 7.5, f.hb, C.grey, W - M - 62.5);

  // footer on every page
  pages.forEach((pg, i) => {
    const tt = tools(pg);
    microText(pg, f, `${p.institution.toUpperCase()} - ${p.regNo} - ${p.serial || p.docId}`, M, tt.W - M, 56);
    tt.left(`${p.serial ? "No. " + p.serial : "Doc " + p.docId.slice(0, 8)}`, M, 42, 7, f.c, C.grey);
    tt.right(`Page ${i + 1} of ${pages.length}`, tt.W - M, 42, 7.5, f.h, C.grey);
    footerNote(pg, f, 30);
  });
}

// =====================================================================
// 3. CLEARANCE FORM and other letters : portrait form
// =====================================================================
async function drawForm(pdf, f, p) {
  const page = pdf.addPage([595.28, 841.89]);
  const t = tools(page);
  const { W, H } = t;
  const M = 44;
  page.drawRectangle({ x: 0, y: 0, width: W, height: H, color: C.paper });

  page.drawRectangle({ x: 0, y: H - 110, width: W, height: 110, color: C.green });
  page.drawRectangle({ x: 0, y: H - 114, width: W, height: 4, color: C.gold });
  t.left(p.institution.toUpperCase(), M, H - 44, 17, f.trb, C.white);
  t.left("Innovation for Prosperity", M, H - 59, 9.5, f.tri, C.goldSoft);
  t.left(TITLES[p.docType] || p.docType, M, H - 90, 15, f.hb, C.gold);
  if (p.serial) t.right("No. " + p.serial, W - M, H - 90, 10.5, f.cb, C.goldSoft);
  t.right("Issued " + fmtDate(p.issuedOn), W - M, H - 59, 8, f.h, C.goldSoft);

  // student details
  let y = H - 142;
  page.drawRectangle({ x: M, y: y - 60, width: W - 2 * M, height: 66, color: C.white, borderColor: C.line, borderWidth: 0.8 });
  const half = (W - 2 * M) / 2;
  const cells = [["STUDENT NAME", p.name], ["REGISTRATION NO.", p.regNo], ["PROGRAMME", p.program], ["DATE", fmtDate(p.issuedOn)]];
  cells.forEach(([lab, val], i) => {
    const cx = M + 12 + (i % 2) * half;
    const cy = y - 10 - Math.floor(i / 2) * 28;
    t.left(lab, cx, cy, 6.3, f.hb, C.grey);
    let size = 10.5;
    while (t.w(val, f.hb, size) > half - 24 && size > 7) size -= 0.5;
    t.left(val, cx, cy - 12, size, f.hb, C.ink);
  });
  y -= 92;

  if (p.approvals && p.approvals.length) {
    t.left("This is to certify that the student named above has been cleared by every office listed below, and owes the University no fees, books or property.", M, y, 8.5, f.tri, C.grey);
    y -= 22;
    // table header
    page.drawRectangle({ x: M, y: y - 15, width: W - 2 * M, height: 17, color: C.green });
    t.left("NO.", M + 10, y - 10, 7, f.hb, C.white);
    t.left("OFFICE", M + 44, y - 10, 7, f.hb, C.white);
    t.left("STATUS", M + 290, y - 10, 7, f.hb, C.white);
    t.left("DATE", M + 400, y - 10, 7, f.hb, C.white);
    y -= 17;
    p.approvals.forEach((a, i) => {
      const rh = 28;
      if (i % 2) page.drawRectangle({ x: M, y: y - rh, width: W - 2 * M, height: rh, color: rgb(0.975, 0.98, 0.97) });
      t.left(String(i + 1), M + 12, y - 17, 10, f.hb, C.green);
      t.left(a.office, M + 44, y - 17, 10.5, f.h, C.ink);
      // checkbox with tick
      const ok = String(a.status).toUpperCase() === "CLEARED";
      page.drawRectangle({ x: M + 290, y: y - 21, width: 12, height: 12, borderColor: C.green, borderWidth: 1, color: C.white });
      if (ok) {
        page.drawLine({ start: { x: M + 292.5, y: y - 15 }, end: { x: M + 295.5, y: y - 18.5 }, thickness: 1.6, color: C.green2 });
        page.drawLine({ start: { x: M + 295.5, y: y - 18.5 }, end: { x: M + 300.5, y: y - 11.5 }, thickness: 1.6, color: C.green2 });
      }
      t.left(ok ? "Cleared" : String(a.status), M + 308, y - 18, 9.5, f.hb, ok ? C.green2 : C.red);
      t.left(a.date ? fmtDate(a.date) : "-", M + 400, y - 18, 9.5, f.h, C.ink);
      page.drawLine({ start: { x: M, y: y - rh }, end: { x: W - M, y: y - rh }, thickness: 0.5, color: C.line });
      y -= rh;
    });
    y -= 86;

    // rotated stamp
    const stamp = "CLEARED";
    page.drawText(stamp, { x: W - M - 170, y: y + 8, size: 30, font: f.hb, color: C.green2, opacity: 0.55, rotate: degrees(12) });
    page.drawRectangle({ x: W - M - 182, y: y - 4, width: 140, height: 52, borderColor: C.green2, borderWidth: 1.6, borderOpacity: 0.55, rotate: degrees(12) });
  } else {
    t.left("This is to certify that the student named above is registered at the University as shown.", M, y, 9.5, f.tri, C.grey);
    y -= 20;
  }

  // signature line
  page.drawLine({ start: { x: M, y: y - 50 }, end: { x: M + 160, y: y - 50 }, thickness: 0.7, color: C.ink });
  t.left("Registrar (Academic Affairs)", M, y - 61, 7.5, f.hb, C.grey);

  await verifyBlock(pdf, page, f, { x: M + 4, y: 100, size: 90, verifyUrl: p.verifyUrl, docId: p.docId, instructionsWidth: 215 });
  seal(page, H, f, W - M - 52, 150, 40);
  microText(page, f, `${p.institution.toUpperCase()} - ${p.regNo} - ${p.docId}`, M, W - M, 66);
  footerNote(page, f, 54);
}

async function buildCertificatePdf(p) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${p.docType} - ${p.regNo}`);
  pdf.setProducer("Hakika (prototype)");
  const f = await loadFonts(pdf);
  const args = { ...p, institution: p.institution || "Murang'a University of Technology", approvals: p.approvals || [] };
  if (p.docType === "DEGREE" || p.docType === "DIPLOMA") await drawAward(pdf, f, args);
  else if (p.docType === "TRANSCRIPT") await drawTranscript(pdf, f, args);
  else await drawForm(pdf, f, args);
  return Buffer.from(await pdf.save());
}

module.exports = { buildCertificatePdf };
