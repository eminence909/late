/**
 * เว็บเช็คนักเรียนมาสาย — ฝั่งเซิร์ฟเวอร์ (Google Apps Script)
 *
 * วิธีใช้: ผูกสคริปต์นี้กับ Google Sheet (ส่วนขยาย > Apps Script) แล้ว Deploy เป็น Web App
 * ขั้นตอนละเอียดอยู่ใน README.md
 *
 * ชีตที่สคริปต์สร้างให้อัตโนมัติ:
 *   Late   = นักเรียนที่มาสาย 1 แถวต่อ 1 คนต่อ 1 วัน
 *   Checks = บันทึกว่า "ห้องนี้เช็คแล้ว" (มีไว้แยกห้องที่ไม่มีใครสาย ออกจากห้องที่ยังไม่ได้เช็ค)
 */

// ===== ตั้งค่า =====
const ADMIN_PIN = '1234';      // เปลี่ยนก่อนใช้งานจริง
const TZ = 'Asia/Bangkok';

const SHEET_LATE = 'Late';
const SHEET_CHECKS = 'Checks';
const LATE_HEADERS = ['date', 'level', 'room', 'no', 'sid', 'name', 'time', 'reason', 'checker', 'savedAt'];
const CHECK_HEADERS = ['date', 'level', 'room', 'checker', 'savedAt'];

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
  return ContentService.createTextOutput('ระบบเช็คนักเรียนมาสายทำงานปกติ');
}

function route_(req) {
  switch (req.action) {
    case 'day': return actionDay_(req);
    case 'range': return actionRange_(req);
    case 'save': return withLock_(function () { return actionSave_(req); });
    case 'adminDelete': return withLock_(function () { return actionAdminDelete_(req); });
    case 'checkPin': return { valid: String(req.pin) === ADMIN_PIN };
    default: throw new Error('ไม่รู้จักคำสั่ง: ' + req.action);
  }
}

// ===== คำสั่ง =====
function actionDay_(req) {
  const date = needDate_(req.date);
  return {
    late: readRows_(SHEET_LATE, LATE_HEADERS).filter(function (r) { return r.date === date; }),
    checks: readRows_(SHEET_CHECKS, CHECK_HEADERS).filter(function (r) { return r.date === date; })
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
  const checker = String(req.checker || '').trim().slice(0, 60);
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
    lateRows.push([date, level, room, Number(r.no) || '', sid, String(r.name || '').slice(0, 100),
      time, String(r.reason || '').slice(0, 200), checker, savedAt]);
  });

  // แทนที่ข้อมูลเดิมของห้องนี้ในวันนี้ทั้งหมด (ทำให้บันทึกซ้ำ/แก้ไขได้โดยไม่เกิดแถวซ้ำ)
  deleteRows_(SHEET_LATE, LATE_HEADERS, function (r) { return r.date === date && r.level === level && r.room === room; });
  deleteRows_(SHEET_CHECKS, CHECK_HEADERS, function (r) { return r.date === date && r.level === level && r.room === room; });
  appendRows_(SHEET_LATE, LATE_HEADERS, lateRows);
  appendRows_(SHEET_CHECKS, CHECK_HEADERS, [[date, level, room, checker, savedAt]]);
  return { savedAt: savedAt, count: lateRows.length };
}

function actionAdminDelete_(req) {
  if (String(req.pin) !== ADMIN_PIN) throw new Error('รหัสแอดมินไม่ถูกต้อง');
  const date = needDate_(req.date);
  const sid = String(req.sid || '');
  if (!sid) throw new Error('ไม่ระบุนักเรียน');
  const n = deleteRows_(SHEET_LATE, LATE_HEADERS, function (r) { return r.date === date && r.sid === sid; });
  return { deleted: n };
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
