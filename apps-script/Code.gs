/**
 * เว็บเช็คนักเรียนมาสาย — ฝั่งเซิร์ฟเวอร์ (Google Apps Script)
 *
 * วิธีใช้: ผูกสคริปต์นี้กับ Google Sheet (ส่วนขยาย > Apps Script) แล้ว Deploy เป็น Web App
 * ขั้นตอนละเอียดอยู่ใน README.md
 *
 * ชีตที่สคริปต์สร้างให้อัตโนมัติ:
 *   Late   = นักเรียนที่มาสาย 1 แถวต่อ 1 คนต่อ 1 วัน
 *   Checks = บันทึกว่า "ห้องนี้เช็คแล้ว" (มีไว้แยกห้องที่ไม่มีใครสาย ออกจากห้องที่ยังไม่ได้เช็ค)
 *   Added  = นักเรียนที่เพิ่มเองจากหน้าเว็บ (ชื่อที่ขาดหายจาก students.js)
 */

// ===== ตั้งค่า =====
const PIN_PLACEHOLDER = 'ใส่รหัสแอดมินตรงนี้';
const ADMIN_PIN = 'ใส่รหัสแอดมินตรงนี้';   // ต้องเปลี่ยนก่อน Deploy ไม่อย่างนั้นหน้าแอดมินจะใช้ไม่ได้
const TZ = 'Asia/Bangkok';

const SHEET_LATE = 'Late';
const SHEET_CHECKS = 'Checks';
const SHEET_ADDED = 'Added';
const LATE_HEADERS = ['date', 'level', 'room', 'no', 'sid', 'name', 'time', 'reason', 'checker', 'savedAt'];
const CHECK_HEADERS = ['date', 'level', 'room', 'checker', 'savedAt'];
const ADDED_HEADERS = ['sid', 'level', 'room', 'no', 'name', 'prefix', 'first', 'last', 'addedBy', 'addedAt'];
const PREFIXES = ['เด็กชาย', 'เด็กหญิง', 'นาย', 'นางสาว'];
const MAX_ADDED = 600;

// ===== จุดรับคำขอ =====
function doPost(e) {
  let out;
  try {
    const req = JSON.parse(e.postData.contents);
    out = { ok: true, data: route_(req) };
  } catch (err) {
    out = { ok: false, error: String(err && err.message ? err.message : err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
  return ContentService.createTextOutput('ระบบเช็คนักเรียนมาสายทำงานปกติ (รุ่น 2)');
}

function route_(req) {
  switch (req.action) {
    case 'day': return actionDay_(req);
    case 'range': return actionRange_(req);
    case 'save': return withLock_(function () { return actionSave_(req); });
    case 'adminDelete': return withLock_(function () { return actionAdminDelete_(req); });
    case 'checkPin': needPinSet_(); return { valid: String(req.pin) === ADMIN_PIN };
    case 'addStudent': return withLock_(function () { return actionAddStudent_(req); });
    case 'updateStudent': return withLock_(function () { return actionUpdateStudent_(req); });
    case 'deleteStudent': return withLock_(function () { return actionDeleteStudent_(req); });
    default: throw new Error('ไม่รู้จักคำสั่ง: ' + req.action);
  }
}

// ===== คำสั่ง =====
function actionDay_(req) {
  const date = needDate_(req.date);
  return {
    late: readRows_(SHEET_LATE, LATE_HEADERS).filter(function (r) { return r.date === date; }),
    checks: readRows_(SHEET_CHECKS, CHECK_HEADERS).filter(function (r) { return r.date === date; }),
    students: readAdded_()
  };
}

function actionRange_(req) {
  const from = needDate_(req.from), to = needDate_(req.to);
  return {
    late: readRows_(SHEET_LATE, LATE_HEADERS).filter(function (r) { return r.date >= from && r.date <= to; })
  };
}

function actionSave_(req) {
  const date = needDate_(req.date);
  if (date !== todayStr_()) throw new Error('แก้ไขได้เฉพาะรายการของวันนี้ (วันที่เปลี่ยนแล้ว ให้โหลดหน้าเว็บใหม่)');
  const level = Number(req.level), room = Number(req.room);
  if (!(level >= 1 && level <= 6 && room >= 1 && room <= 12)) throw new Error('ชั้นหรือห้องไม่ถูกต้อง');
  const checker = clean_(req.checker, 60);
  if (!checker) throw new Error('กรุณากรอกชื่อผู้เช็ค');
  const records = Array.isArray(req.records) ? req.records : [];
  if (records.length > 80) throw new Error('จำนวนรายการมากผิดปกติ');

  const savedAt = Utilities.formatDate(new Date(), TZ, "yyyy-MM-dd'T'HH:mm:ss");
  const seen = {};
  const lateRows = [];
  records.forEach(function (r) {
    const sid = String(r.sid || '').trim();
    if (!sid || seen[sid]) return;
    seen[sid] = true;
    const time = /^\d{2}:\d{2}$/.test(String(r.time || '')) ? String(r.time) : '';
    lateRows.push([date, level, room, Number(r.no) || '', sid, clean_(r.name, 100),
      time, clean_(r.reason, 200), checker, savedAt]);
  });

  // known = รายชื่อที่หน้าจอของผู้เช็คมองเห็น คนที่ไม่อยู่ในนี้ (เช่น เพิ่งถูกเพิ่มจากอีกเครื่อง) ต้องไม่ถูกลบ
  // หน้าเว็บรุ่นเก่าไม่ส่ง known มา จึงเก็บรายการของนักเรียนที่เพิ่มเองไว้
  const known = {};
  const hasKnown = Array.isArray(req.known);
  if (hasKnown) req.known.forEach(function (id) { known[String(id)] = true; });
  const kept = readRows_(SHEET_LATE, LATE_HEADERS).filter(function (r) {
    if (r.date !== date || r.level !== level || r.room !== room || seen[r.sid]) return false;
    return hasKnown ? !known[r.sid] : r.sid.charAt(0) === 'X';
  });
  kept.forEach(function (r) {
    lateRows.push(LATE_HEADERS.map(function (h) { return h === 'no' ? (r.no || '') : r[h]; }));
  });

  // แทนที่ข้อมูลเดิมของห้องนี้ในวันนี้ทั้งหมด (ทำให้บันทึกซ้ำ/แก้ไขได้โดยไม่เกิดแถวซ้ำ)
  deleteRows_(SHEET_LATE, LATE_HEADERS, function (r) { return r.date === date && r.level === level && r.room === room; });
  deleteRows_(SHEET_CHECKS, CHECK_HEADERS, function (r) { return r.date === date && r.level === level && r.room === room; });
  appendRows_(SHEET_LATE, LATE_HEADERS, lateRows);
  appendRows_(SHEET_CHECKS, CHECK_HEADERS, [[date, level, room, checker, savedAt]]);
  return { savedAt: savedAt, count: lateRows.length };
}

function actionAdminDelete_(req) {
  needAdmin_(req.pin);
  const date = needDate_(req.date);
  const sid = String(req.sid || '');
  if (!sid) throw new Error('ไม่ระบุนักเรียน');
  const n = deleteRows_(SHEET_LATE, LATE_HEADERS, function (r) { return r.date === date && r.sid === sid; });
  return { deleted: n };
}

// ===== รายชื่อที่เพิ่มเอง =====
function actionAddStudent_(req) {
  const s = needStudent_(req);
  const sid = String(req.sid || '');
  if (!/^X[a-z0-9]{8,24}$/.test(sid)) throw new Error('รหัสรายการไม่ถูกต้อง ให้โหลดหน้าเว็บใหม่');
  const checker = clean_(req.checker, 60);
  if (!checker) throw new Error('กรุณากรอกชื่อผู้เพิ่ม');

  const all = readAdded_();
  const savedAt = Utilities.formatDate(new Date(), TZ, "yyyy-MM-dd'T'HH:mm:ss");
  // ส่งซ้ำด้วยรหัสเดิม (เน็ตหลุดแล้วกดใหม่) จะไม่สร้างชื่อซ้ำ
  let student = all.filter(function (a) { return a.sid === sid; })[0];
  if (!student) {
    if (all.length >= MAX_ADDED) throw new Error('รายชื่อที่เพิ่มเองเต็มแล้ว ให้แอดมินตรวจสอบ');
    const key = nameKey_(s.name);
    if (!req.allowDuplicate && all.some(function (a) { return nameKey_(a.name) === key; })) {
      throw new Error('มีคนเพิ่มชื่อนี้ไว้แล้ว ให้เปิดห้องใหม่เพื่อตรวจสอบ');
    }
    student = { sid: sid, level: s.level, room: s.room, no: s.no, name: s.name,
      prefix: s.prefix, first: s.first, last: s.last, addedBy: checker, addedAt: savedAt };
    appendRows_(SHEET_ADDED, ADDED_HEADERS, [ADDED_HEADERS.map(function (h) { return student[h]; })]);
  }

  const date = todayStr_();
  if (req.late) {
    const exists = readRows_(SHEET_LATE, LATE_HEADERS).some(function (r) { return r.date === date && r.sid === sid; });
    if (!exists) {
      appendRows_(SHEET_LATE, LATE_HEADERS, [[date, student.level, student.room, student.no, sid, student.name,
        '', '', checker, savedAt]]);
    }
  }
  return { student: student, late: !!req.late, date: date };
}

function actionUpdateStudent_(req) {
  needAdmin_(req.pin);
  const s = needStudent_(req);
  const sid = String(req.sid || '');
  const sh = getSheet_(SHEET_ADDED, ADDED_HEADERS);
  const all = readAdded_();
  let index = -1;
  all.forEach(function (a, i) { if (a.sid === sid) index = i; });
  if (index < 0) throw new Error('ไม่พบนักเรียนคนนี้ (อาจถูกลบไปแล้ว)');
  const student = all[index];
  ['level', 'room', 'no', 'name', 'prefix', 'first', 'last'].forEach(function (k) { student[k] = s[k]; });
  sh.getRange(index + 2, 1, 1, ADDED_HEADERS.length).setNumberFormat('@')
    .setValues([ADDED_HEADERS.map(function (h) { return student[h]; })]);

  // แก้ประวัติมาสายของคนนี้ให้ตรงกัน (คอลัมน์ level, room, no, sid, name)
  const late = getSheet_(SHEET_LATE, LATE_HEADERS);
  readRows_(SHEET_LATE, LATE_HEADERS).forEach(function (r, i) {
    if (r.sid !== sid) return;
    late.getRange(i + 2, 2, 1, 5).setNumberFormat('@').setValues([[s.level, s.room, s.no, sid, s.name]]);
  });
  return { student: student };
}

function actionDeleteStudent_(req) {
  needAdmin_(req.pin);
  const sid = String(req.sid || '');
  if (!sid) throw new Error('ไม่ระบุนักเรียน');
  // ลบเฉพาะรายชื่อ ประวัติมาสายในชีต Late ยังเก็บไว้
  return { deleted: deleteRows_(SHEET_ADDED, ADDED_HEADERS, function (r) { return r.sid === sid; }) };
}

function readAdded_() {
  // ยังไม่เคยมีใครเพิ่มชื่อ = ยังไม่มีชีต (ไม่สร้างตอนอ่าน กันสองคำขอสร้างชนกัน)
  if (!SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_ADDED)) return [];
  return readRows_(SHEET_ADDED, ADDED_HEADERS);
}

function needStudent_(req) {
  const level = Number(req.level), room = Number(req.room), no = Number(req.no);
  if (!(level >= 1 && level <= 6 && room >= 1 && room <= 12) || level % 1 || room % 1) throw new Error('ชั้นหรือห้องไม่ถูกต้อง');
  if (!(no >= 1 && no <= 99) || no % 1) throw new Error('เลขที่ต้องเป็นตัวเลข 1–99');
  const prefix = String(req.prefix || '');
  if (PREFIXES.indexOf(prefix) < 0) throw new Error('กรุณาเลือกคำนำหน้า');
  const ok = /^[A-Za-z\u0E01-\u0E4E][A-Za-z\u0E01-\u0E4E .'-]{0,39}$/;
  const first = String(req.first || '').trim().replace(/\s+/g, ' ');
  const last = String(req.last || '').trim().replace(/\s+/g, ' ');
  if (!ok.test(first) || !ok.test(last)) throw new Error('ชื่อและนามสกุลใช้ได้เฉพาะตัวอักษร');
  return { level: level, room: room, no: no, prefix: prefix, first: first, last: last, name: prefix + first + ' ' + last };
}

function nameKey_(name) {
  return String(name).replace(/^(เด็กชาย|เด็กหญิง|นางสาว|นาย|ด\.ช\.|ด\.ญ\.|น\.ส\.)/, '').replace(/\s+/g, '');
}

// ตัดเครื่องหมายขึ้นต้นสูตร กันข้อความที่พิมพ์เข้ามากลายเป็นสูตรในชีต
function clean_(v, max) {
  return String(v || '').trim().replace(/^[=+\s]+/, '').slice(0, max);
}

function needPinSet_() {
  if (ADMIN_PIN === PIN_PLACEHOLDER) throw new Error('ยังไม่ได้ตั้งรหัสแอดมินใน Code.gs');
}

function needAdmin_(pin) {
  needPinSet_();
  if (String(pin) !== ADMIN_PIN) throw new Error('รหัสแอดมินไม่ถูกต้อง');
}

// ===== ตัวช่วยเกี่ยวกับชีต =====
function getSheet_(name, headers) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
    sh.setFrozenRows(1);
    // เก็บทุกคอลัมน์เป็นข้อความ กัน Google Sheets แปลงวันที่/เวลา/เลขประจำตัวเอง
    sh.getRange(1, 1, sh.getMaxRows(), headers.length).setNumberFormat('@');
  }
  return sh;
}

function readRows_(name, headers) {
  const sh = getSheet_(name, headers);
  const last = sh.getLastRow();
  if (last < 2) return [];
  const values = sh.getRange(2, 1, last - 1, headers.length).getValues();
  return values.map(function (row) {
    const o = {};
    headers.forEach(function (h, i) { o[h] = norm_(row[i], h); });
    o.level = Number(o.level); o.room = Number(o.room);
    if (o.no !== undefined) o.no = Number(o.no) || 0;
    return o;
  });
}

function norm_(v, key) {
  if (v instanceof Date) {
    if (key === 'date') return Utilities.formatDate(v, TZ, 'yyyy-MM-dd');
    if (key === 'time') return Utilities.formatDate(v, TZ, 'HH:mm');
    return Utilities.formatDate(v, TZ, "yyyy-MM-dd'T'HH:mm:ss");
  }
  return v === null || v === undefined ? '' : String(v);
}

function deleteRows_(name, headers, match) {
  const sh = getSheet_(name, headers);
  const last = sh.getLastRow();
  if (last < 2) return 0;
  const values = sh.getRange(2, 1, last - 1, headers.length).getValues();
  const hit = [];
  values.forEach(function (row, i) {
    const o = {};
    headers.forEach(function (h, j) { o[h] = norm_(row[j], h); });
    o.level = Number(o.level); o.room = Number(o.room);
    if (match(o)) hit.push(i + 2);
  });
  for (let k = hit.length - 1; k >= 0; k--) sh.deleteRow(hit[k]); // ลบจากล่างขึ้นบน เลขแถวจะไม่เลื่อน
  return hit.length;
}

function appendRows_(name, headers, rows) {
  if (!rows.length) return;
  const sh = getSheet_(name, headers);
  const start = sh.getLastRow() + 1;
  // getRange เกินจำนวนแถวของชีตไม่ได้ ต้องเพิ่มแถวก่อน
  const short = start + rows.length - 1 - sh.getMaxRows();
  if (short > 0) sh.insertRowsAfter(sh.getMaxRows(), short + 200);
  const range = sh.getRange(start, 1, rows.length, headers.length);
  range.setNumberFormat('@');
  range.setValues(rows);
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(); } finally { lock.releaseLock(); }
}

function needDate_(d) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d || ''))) throw new Error('รูปแบบวันที่ไม่ถูกต้อง');
  return String(d);
}

function todayStr_() {
  return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
}
