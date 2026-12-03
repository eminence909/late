// ตัวช่วยทั่วไป: วันที่ไทย, สร้าง DOM, แจ้งเตือน, รายชื่อรายห้อง
window.App = window.App || {};

App.util = (function () {
  const MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
    'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
  const MONTHS_S = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.',
    'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  const DAYS = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];

  const pad = (n) => String(n).padStart(2, '0');

  // ===== วันที่ (ใช้เขตเวลาไทยเสมอ ไม่ขึ้นกับเครื่อง) =====
  function today() {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit'
    }).format(new Date());
  }
  function nowHM() {
    const s = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit', hour12: false
    }).format(new Date());
    return s.replace(/^24/, '00');
  }
  function parse(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    return { y, m, d };
  }
  function toDate(iso) { const p = parse(iso); return new Date(Date.UTC(p.y, p.m - 1, p.d)); }
  function fromDate(dt) { return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`; }
  function addDays(iso, n) { const dt = toDate(iso); dt.setUTCDate(dt.getUTCDate() + n); return fromDate(dt); }
  function addMonths(iso, n) {
    const p = parse(iso);
    return fromDate(new Date(Date.UTC(p.y, p.m - 1 + n, 1)));
  }
  function weekday(iso) { return toDate(iso).getUTCDay(); }

  // สัปดาห์ = จันทร์–อาทิตย์
  function weekRange(iso) {
    const start = addDays(iso, -((weekday(iso) + 6) % 7));
    return { from: start, to: addDays(start, 6) };
  }
  function monthRange(iso) {
    const p = parse(iso);
    const from = `${p.y}-${pad(p.m)}-01`;
    const last = new Date(Date.UTC(p.y, p.m, 0)).getUTCDate();
    return { from, to: `${p.y}-${pad(p.m)}-${pad(last)}` };
  }

  function fmtLong(iso) {
    const p = parse(iso);
    return `${DAYS[weekday(iso)]} ${p.d} ${MONTHS[p.m - 1]} ${p.y + 543}`;
  }
  function fmtShort(iso) { const p = parse(iso); return `${p.d} ${MONTHS_S[p.m - 1]}`; }
  function fmtMonth(iso) { const p = parse(iso); return `${MONTHS[p.m - 1]} ${p.y + 543}`; }
  function fmtRange(from, to) {
    const a = parse(from), b = parse(to);
    if (a.y === b.y && a.m === b.m) return `${a.d}–${b.d} ${MONTHS_S[a.m - 1]} ${a.y + 543}`;
    if (a.y === b.y) return `${a.d} ${MONTHS_S[a.m - 1]} – ${b.d} ${MONTHS_S[b.m - 1]} ${a.y + 543}`;
    return `${a.d} ${MONTHS_S[a.m - 1]} ${a.y + 543} – ${b.d} ${MONTHS_S[b.m - 1]} ${b.y + 543}`;
  }
  function hmFromIso(s) { return s && s.length >= 16 ? s.slice(11, 16) : ''; }

  // ===== DOM =====
  // h('div', {class:'x', onclick:fn}, child, child...) — ข้อความถูกใส่ผ่าน textNode เสมอ จึงปลอดภัยจาก HTML injection
  function h(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v == null || v === false) continue;
        if (k === 'class') e.className = v;
        else if (k === 'dataset') Object.assign(e.dataset, v);
        else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
        else if (v === true) e.setAttribute(k, '');
        else e.setAttribute(k, v);
      }
    }
    for (const c of kids.flat(Infinity)) {
      if (c == null || c === false) continue;
      e.append(c.nodeType ? c : document.createTextNode(String(c)));
    }
    return e;
  }
  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); return node; }

  let toastTimer = null;
  function toast(msg, kind) {
    const t = document.getElementById('toast');
    t.textContent = msg;
    t.className = 'toast show' + (kind === 'error' ? ' error' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.className = 'toast'; }, kind === 'error' ? 6000 : 2600);
  }

  // ===== เก็บค่าในเครื่อง (ใช้ไม่ได้ก็ไม่เป็นไร) =====
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } },
    sget(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } },
    sset(k, v) { try { sessionStorage.setItem(k, v); } catch (e) { /* ignore */ } },
    sdel(k) { try { sessionStorage.removeItem(k); } catch (e) { /* ignore */ } }
  };

  return {
    pad, today, nowHM, addDays, addMonths, weekRange, monthRange,
    fmtLong, fmtShort, fmtMonth, fmtRange, hmFromIso, h, clear, toast, store
  };
})();

// ===== รายชื่อนักเรียนรายห้อง (students.js + รายชื่อที่เพิ่มเองจาก Google Sheet) =====
App.roster = (function () {
  const base = (window.STUDENTS || []).map(([level, room, no, sid, name]) => ({ level, room, no, sid, name }));
  let added = [];
  let byRoom = new Map();

  function rebuild() {
    byRoom = new Map();
    base.concat(added).forEach((s) => {
      const key = `${s.level}-${s.room}`;
      if (!byRoom.has(key)) byRoom.set(key, []);
      byRoom.get(key).push(s);
    });
    byRoom.forEach((list) => list.sort((a, b) => a.no - b.no));
  }
  const mark = (a) => Object.assign({}, a, { added: true });
  rebuild();

  return {
    get(level, room) { return byRoom.get(`${level}-${room}`) || []; },
    all() { return base.concat(added); },
    added() { return added.slice(); },
    setAdded(list) {
      if (!Array.isArray(list)) return;          // Code.gs รุ่นเก่ายังไม่ส่งมา
      added = list.map(mark);
      rebuild();
    },
    upsert(student) {
      added = added.filter((a) => a.sid !== student.sid).concat(mark(student));
      rebuild();
    },
    remove(sid) {
      added = added.filter((a) => a.sid !== sid);
      rebuild();
    },
    total() { return base.length + added.length; }
  };
})();
