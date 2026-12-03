// การเชื่อมต่อข้อมูล: โหมดจริง (Apps Script) และโหมดทดลอง (เก็บในเครื่อง)
// ทั้งสองโหมดใช้คำสั่งและรูปแบบข้อมูลเดียวกัน: day, range, save, adminDelete, checkPin,
// addStudent, updateStudent, deleteStudent
App.api = (function () {
  const cfg = window.CONFIG || {};
  const isMock = !cfg.API_URL;
  const util = App.util;

  // ---------- โหมดจริง ----------
  async function remote(action, payload) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 30000);
    let res;
    try {
      res = await fetch(cfg.API_URL, {
        method: 'POST',
        // text/plain ทำให้ไม่ต้องส่ง preflight ซึ่ง Apps Script ไม่รองรับ
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(Object.assign({ action }, payload)),
        signal: ctrl.signal
      });
    } catch (e) {
      throw new Error(e.name === 'AbortError'
        ? 'เซิร์ฟเวอร์ตอบช้าเกินไป ลองใหม่อีกครั้ง'
        : 'เชื่อมต่ออินเทอร์เน็ตไม่ได้ ตรวจสัญญาณแล้วลองใหม่');
    } finally {
      clearTimeout(timer);
    }
    let json;
    try { json = await res.json(); } catch (e) {
      throw new Error('ได้รับข้อมูลที่อ่านไม่ได้จากเซิร์ฟเวอร์ ตรวจว่า Deploy Apps Script เป็น "ทุกคน" แล้ว');
    }
    if (!json.ok) throw new Error(json.error || 'เกิดข้อผิดพลาดที่เซิร์ฟเวอร์');
    return json.data;
  }

  // ---------- โหมดทดลอง ----------
  const MOCK_KEY = 'late_mock_v1';
  function dbLoad() {
    let db = null;
    try { db = JSON.parse(util.store.get(MOCK_KEY)); } catch (e) { /* ข้อมูลเสีย เริ่มใหม่ */ }
    return Object.assign({ late: [], checks: [], students: [] }, db);
  }
  function needMockPin(pin) {
    if (String(pin) !== String(cfg.MOCK_ADMIN_PIN)) throw new Error('รหัสแอดมินไม่ถูกต้อง');
  }
  const studentOf = (req) => ({
    level: Number(req.level), room: Number(req.room), no: Number(req.no),
    prefix: req.prefix, first: req.first, last: req.last, name: req.name
  });
  function dbSave(db) { util.store.set(MOCK_KEY, JSON.stringify(db)); }
  const sameRoom = (r, date, level, room) => r.date === date && r.level === level && r.room === room;

  function mockRoute(action, req) {
    const db = dbLoad();
    switch (action) {
      case 'day':
        return {
          late: db.late.filter((r) => r.date === req.date),
          checks: db.checks.filter((r) => r.date === req.date),
          students: db.students
        };
      case 'range':
        return { late: db.late.filter((r) => r.date >= req.from && r.date <= req.to) };
      case 'save': {
        if (req.date !== util.today()) throw new Error('แก้ไขได้เฉพาะรายการของวันนี้ (วันที่เปลี่ยนแล้ว ให้โหลดหน้าเว็บใหม่)');
        const level = Number(req.level), room = Number(req.room);
        const checker = String(req.checker || '').trim();
        if (!checker) throw new Error('กรุณากรอกชื่อผู้เช็ค');
        const savedAt = new Date().toISOString().slice(0, 19);
        // คนที่หน้าจอผู้เช็คไม่เห็น (เช่น เพิ่งถูกเพิ่มจากอีกที่) ต้องไม่ถูกลบ
        const known = new Set(req.known || []);
        const sent = new Set((req.records || []).map((r) => r.sid));
        db.late = db.late.filter((r) => !sameRoom(r, req.date, level, room) || (!known.has(r.sid) && !sent.has(r.sid)));
        const kept = db.late.filter((r) => sameRoom(r, req.date, level, room)).length;
        db.checks = db.checks.filter((r) => !sameRoom(r, req.date, level, room));
        const seen = new Set();
        (req.records || []).forEach((r) => {
          if (!r.sid || seen.has(r.sid)) return;
          seen.add(r.sid);
          db.late.push({
            date: req.date, level, room, no: Number(r.no) || 0, sid: String(r.sid), name: r.name || '',
            time: /^\d{2}:\d{2}$/.test(r.time || '') ? r.time : '', reason: (r.reason || '').slice(0, 200),
            checker, savedAt: util.today() + 'T' + util.nowHM() + ':00'
          });
        });
        db.checks.push({ date: req.date, level, room, checker, savedAt: util.today() + 'T' + util.nowHM() + ':00' });
        dbSave(db);
        return { savedAt, count: seen.size + kept };
      }
      case 'adminDelete': {
        if (String(req.pin) !== String(cfg.MOCK_ADMIN_PIN)) throw new Error('รหัสแอดมินไม่ถูกต้อง');
        const before = db.late.length;
        db.late = db.late.filter((r) => !(r.date === req.date && r.sid === String(req.sid)));
        dbSave(db);
        return { deleted: before - db.late.length };
      }
      case 'addStudent': {
        let student = db.students.find((a) => a.sid === req.sid);
        const savedAt = util.today() + 'T' + util.nowHM() + ':00';
        if (!student) {
          student = Object.assign({ sid: req.sid, addedBy: req.checker, addedAt: savedAt }, studentOf(req));
          db.students.push(student);
        }
        const date = util.today();
        if (req.late && !db.late.some((r) => r.date === date && r.sid === req.sid)) {
          db.late.push({
            date, level: student.level, room: student.room, no: student.no, sid: student.sid, name: student.name,
            time: '', reason: '', checker: req.checker, savedAt
          });
        }
        dbSave(db);
        return { student, late: !!req.late, date };
      }
      case 'updateStudent': {
        needMockPin(req.pin);
        const student = db.students.find((a) => a.sid === req.sid);
        if (!student) throw new Error('ไม่พบนักเรียนคนนี้ (อาจถูกลบไปแล้ว)');
        Object.assign(student, studentOf(req));
        db.late.filter((r) => r.sid === req.sid).forEach((r) => {
          Object.assign(r, { level: student.level, room: student.room, no: student.no, name: student.name });
        });
        dbSave(db);
        return { student };
      }
      case 'deleteStudent': {
        needMockPin(req.pin);
        const before = db.students.length;
        db.students = db.students.filter((a) => a.sid !== req.sid);
        dbSave(db);
        return { deleted: before - db.students.length };
      }
      case 'checkPin':
        return { valid: String(req.pin) === String(cfg.MOCK_ADMIN_PIN) };
      default:
        throw new Error('ไม่รู้จักคำสั่ง: ' + action);
    }
  }

  async function call(action, payload) {
    if (isMock) {
      await new Promise((r) => setTimeout(r, 60)); // จำลองความหน่วงเล็กน้อย
      return mockRoute(action, payload || {});
    }
    return remote(action, payload || {});
  }

  // สร้างข้อมูลตัวอย่างย้อนหลัง 6 สัปดาห์ (เฉพาะโหมดทดลอง ใช้ดูหน้าสรุปผล)
  function seedDemo() {
    const db = { late: [], checks: [], students: dbLoad().students };
    const reasons = ['ตื่นสาย', 'รถเสีย', 'ฝนตก', 'ธุระที่บ้าน', '', '', 'รถโรงเรียนมาสาย'];
    let seed = 7;
    const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
    const t = util.today();
    for (let back = 42; back >= 0; back--) {
      const date = util.addDays(t, -back);
      const wd = new Date(date + 'T00:00:00Z').getUTCDay();
      if (wd === 0 || wd === 6) continue;
      for (let level = 1; level <= 6; level++) {
        for (let room = 1; room <= 12; room++) {
          if (back === 0 && rnd() < 0.25) continue; // วันนี้ยังเช็คไม่ครบ
          const list = App.roster.get(level, room);
          if (!list.length) continue;
          db.checks.push({ date, level, room, checker: 'ครูตัวอย่าง', savedAt: date + 'T07:45:00' });
          const n = rnd() < 0.3 ? 1 + (rnd() < 0.3 ? 1 : 0) : 0;   // ประมาณ 20 คนต่อวัน
          const picked = new Set();
          for (let i = 0; i < n; i++) {
            const s = list[Math.floor(rnd() * list.length)];
            if (picked.has(s.sid)) continue;
            picked.add(s.sid);
            const minute = 25 + Math.floor(rnd() * 30);
            db.late.push({
              date, level, room, no: s.no, sid: s.sid, name: s.name,
              time: rnd() < 0.6 ? `07:${util.pad(minute)}` : '',
              reason: reasons[Math.floor(rnd() * reasons.length)],
              checker: 'ครูตัวอย่าง', savedAt: date + 'T07:45:00'
            });
          }
        }
      }
    }
    dbSave(db);
  }
  function clearMock() { util.store.del(MOCK_KEY); }

  return {
    isMock,
    day: async (date) => {
      const data = await call('day', { date });
      App.roster.setAdded(data.students);       // ทุกครั้งที่โหลดข้อมูลวัน จะได้รายชื่อล่าสุดด้วย
      return data;
    },
    range: (from, to) => call('range', { from, to }),
    save: (p) => call('save', p),
    adminDelete: (p) => call('adminDelete', p),
    checkPin: (pin) => call('checkPin', { pin }),
    addStudent: (p) => call('addStudent', p),
    updateStudent: (p) => call('updateStudent', p),
    deleteStudent: (p) => call('deleteStudent', p),
    seedDemo, clearMock
  };
})();
