// หน้าแอดมิน: ดูรายวันว่าห้องไหนเช็คแล้ว ใครมาสาย (แสดงเฉพาะคนมาสาย) ลบรายการที่ผิด
// และแก้ไข/ลบรายชื่อนักเรียนที่เพิ่มเอง
App.admin = (function () {
  const { h, clear, toast } = App.util;
  const U = App.util;
  const root = () => document.getElementById('view-admin');
  const PIN_KEY = 'late_admin_pin';

  let date = U.today();
  let day = null;
  let seq = 0;

  async function mount() {
    if (!U.store.sget(PIN_KEY)) { renderGate(); return; }
    await load();
  }

  // ---------- ใส่รหัส ----------
  function renderGate(msg) {
    const el = clear(root());
    const input = h('input', { type: 'password', id: 'pin', autocomplete: 'current-password', 'aria-label': 'รหัสแอดมิน' });
    const form = h('form', {
      class: 'gate',
      onsubmit: async (e) => {
        e.preventDefault();
        const pin = input.value.trim();
        if (!pin) return;
        try {
          const r = await App.api.checkPin(pin);
          if (!r.valid) { renderGate('รหัสไม่ถูกต้อง ลองอีกครั้ง'); return; }
          U.store.sset(PIN_KEY, pin);
          load();
        } catch (err) { renderGate(err.message); }
      }
    },
      h('h2', null, 'สำหรับแอดมิน'),
      h('p', { class: 'muted' }, 'ใส่รหัสเพื่อดูสรุปรายวันและแก้ไขรายการ'),
      h('label', { class: 'field' }, h('span', null, 'รหัสแอดมิน'), input),
      msg ? h('p', { class: 'notice error', role: 'alert' }, msg) : null,
      h('button', { type: 'submit', class: 'btn primary' }, 'เข้าสู่หน้าแอดมิน'));
    el.append(form);
    input.focus();
  }

  // ---------- โหลด/แสดงผลรายวัน ----------
  async function load() {
    const my = ++seq;
    render(null);
    try {
      const d = await App.api.day(date);
      if (my !== seq) return;
      day = { late: d.late || [], checks: d.checks || [] };
      render(day);
    } catch (e) {
      if (my !== seq) return;
      const el = clear(root());
      el.append(dateBar(), h('div', { class: 'notice error' },
        h('p', null, e.message),
        h('button', { type: 'button', class: 'btn', onclick: load }, 'ลองอีกครั้ง')));
    }
  }

  function dateBar() {
    const today = U.today();
    return h('div', { class: 'controls' },
      h('div', { class: 'stepper' },
        h('button', { type: 'button', class: 'btn icon', 'aria-label': 'วันก่อนหน้า', onclick: () => { date = U.addDays(date, -1); load(); } }, '‹'),
        h('strong', null, U.fmtLong(date)),
        h('button', { type: 'button', class: 'btn icon', 'aria-label': 'วันถัดไป', disabled: date >= today, onclick: () => { date = U.addDays(date, 1); load(); } }, '›')),
      h('label', { class: 'field inline' },
        h('span', null, 'ไปยังวันที่'),
        h('input', {
          type: 'date', value: date, max: today,
          onchange: (e) => { if (e.target.value) { date = e.target.value; load(); } }
        })),
      h('button', {
        type: 'button', class: 'link',
        onclick: () => { U.store.sdel(PIN_KEY); renderGate(); }
      }, 'ออกจากระบบแอดมิน'));
  }

  function render(d) {
    const el = clear(root());
    el.append(dateBar());
    if (!d) { el.append(h('p', { class: 'muted pad' }, 'กำลังโหลด…')); return; }

    const checked = new Set(d.checks.map((c) => `${c.level}-${c.room}`));
    const lateBy = new Map();
    d.late.forEach((l) => {
      const k = `${l.level}-${l.room}`;
      if (!lateBy.has(k)) lateBy.set(k, []);
      lateBy.get(k).push(l);
    });
    const missing = [];
    for (let lv = 1; lv <= 6; lv++) for (let rm = 1; rm <= 12; rm++) {
      if (!checked.has(`${lv}-${rm}`) && App.roster.get(lv, rm).length) missing.push(`ม.${lv}/${rm}`);
    }
    const totalRooms = 72 - [...Array(72).keys()].filter((i) => !App.roster.get(Math.floor(i / 12) + 1, (i % 12) + 1).length).length;

    el.append(
      h('div', { class: 'stats' },
        h('div', null, h('b', null, `${checked.size}/${totalRooms}`), h('span', null, 'ห้องที่เช็คแล้ว')),
        h('div', null, h('b', null, d.late.length), h('span', null, 'คนที่มาสาย'))),
      grid(checked, lateBy),
      missingBlock(missing),
      lateList(d, lateBy),
      addedList());
  }

  // ---------- รายชื่อที่เพิ่มเอง ----------
  function addedList() {
    const rows = App.roster.added().sort((a, b) => String(b.addedAt).localeCompare(String(a.addedAt)));
    const sec = h('section', { class: 'late-list added-list' }, h('h3', null, `รายชื่อที่เพิ่มเอง (${rows.length} คน)`));
    if (!rows.length) {
      sec.append(h('p', { class: 'empty' }, 'ยังไม่มีการเพิ่มรายชื่อ'));
      return sec;
    }
    sec.append(h('div', { class: 'rcard' }, h('ul', null, rows.map((s) => {
      const dupNo = App.roster.get(s.level, s.room).some((o) => o.sid !== s.sid && o.no === s.no);
      const when = String(s.addedAt || '');
      return h('li', null,
        h('span', { class: 'no' }, s.no),
        h('span', { class: 'nm' }, s.name, dupNo ? h('small', { class: 'badge warn' }, 'เลขที่ซ้ำ') : null),
        h('span', { class: 'meta' }, `ม.${s.level}/${s.room} · เพิ่มโดย ${s.addedBy || '—'}`
          + (when.length >= 10 ? ` · ${U.fmtShort(when.slice(0, 10))} ${U.hmFromIso(when)} น.` : '')),
        h('span', { class: 'ops' },
          h('button', { type: 'button', class: 'btn small', 'aria-label': `แก้ไข ${s.name}`, onclick: () => editStudent(s) }, 'แก้ไข'),
          h('button', { type: 'button', class: 'btn small danger', 'aria-label': `ลบรายชื่อ ${s.name}`, onclick: () => removeStudent(s) }, 'ลบ')));
    }))));
    return sec;
  }

  function editStudent(s) {
    App.add.openDialog('แก้ไขรายชื่อ', {
      student: s, pin: U.store.sget(PIN_KEY),
      onSaved: () => { toast('แก้ไขรายชื่อแล้ว'); load(); }
    });
  }

  async function removeStudent(s) {
    if (!confirm(`ลบ ${s.name} (ม.${s.level}/${s.room}) ออกจากรายชื่อใช่ไหม?
ประวัติมาสายที่บันทึกไว้แล้วจะยังอยู่`)) return;
    try {
      await App.api.deleteStudent({ pin: U.store.sget(PIN_KEY), sid: s.sid });
      App.roster.remove(s.sid);
      toast('ลบรายชื่อแล้ว');
      load();
    } catch (e) { toast(e.message, 'error'); }
  }

  // แผนผัง 6 ชั้น × 12 ห้อง
  function grid(checked, lateBy) {
    const wrap = h('div', { class: 'agrid', role: 'table', 'aria-label': 'สถานะการเช็คชื่อรายห้อง' });
    wrap.append(h('div', { class: 'ag-corner' }));
    for (let rm = 1; rm <= 12; rm++) wrap.append(h('div', { class: 'ag-h' }, rm));
    for (let lv = 1; lv <= 6; lv++) {
      wrap.append(h('div', { class: 'ag-h' }, `ม.${lv}`));
      for (let rm = 1; rm <= 12; rm++) {
        const k = `${lv}-${rm}`;
        const n = (lateBy.get(k) || []).length;
        let cls = 'ag', txt = '', title = `ม.${lv}/${rm} ยังไม่ได้เช็ค`;
        if (!App.roster.get(lv, rm).length) { cls += ' none'; title = `ม.${lv}/${rm} ไม่มีรายชื่อ`; }
        else if (checked.has(k)) {
          if (n) { cls += ' late'; txt = n; title = `ม.${lv}/${rm} สาย ${n} คน`; }
          else { cls += ' ok'; txt = '✓'; title = `ม.${lv}/${rm} เช็คแล้ว ไม่มีสาย`; }
        }
        wrap.append(h('div', { class: cls, title, 'aria-label': title }, txt));
      }
    }
    return h('div', { class: 'agrid-wrap' }, wrap,
      h('p', { class: 'legend muted' },
        h('span', { class: 'sw ok' }), 'เช็คแล้ว ไม่มีสาย ',
        h('span', { class: 'sw late' }), 'เช็คแล้ว มีคนสาย (ตัวเลข = จำนวน) ',
        h('span', { class: 'sw' }), 'ยังไม่ได้เช็ค'));
  }

  function missingBlock(missing) {
    if (!missing.length) return h('p', { class: 'notice ok' }, 'เช็คครบทุกห้องแล้ว');
    return h('div', { class: 'missing' },
      h('h3', null, `ยังไม่ได้เช็ค ${missing.length} ห้อง`),
      h('p', null, missing.join('  ')));
  }

  function lateList(d, lateBy) {
    const sec = h('section', { class: 'late-list' }, h('h3', null, 'รายชื่อนักเรียนที่มาสาย'));
    if (!d.late.length) {
      sec.append(h('p', { class: 'empty' }, 'ยังไม่มีนักเรียนมาสายในวันนี้'));
      return sec;
    }
    const keys = [...lateBy.keys()].sort((a, b) => {
      const [la, ra] = a.split('-').map(Number), [lb, rb] = b.split('-').map(Number);
      return la - lb || ra - rb;
    });
    keys.forEach((k) => {
      const [lv, rm] = k.split('-').map(Number);
      const rows = lateBy.get(k).slice().sort((a, b) => a.no - b.no);
      const info = day.checks.find((c) => c.level === lv && c.room === rm);
      sec.append(h('article', { class: 'rcard' },
        h('header', null,
          h('h4', null, `ม.${lv}/${rm}`, h('span', { class: 'muted' }, ` สาย ${rows.length} คน`)),
          info ? h('span', { class: 'muted small' }, `เช็คโดย ${info.checker} ${U.hmFromIso(info.savedAt)} น.`) : null),
        h('ul', null, rows.map((r) => h('li', null,
          h('span', { class: 'no' }, r.no),
          h('span', { class: 'nm' }, h('span', { class: 'mark on' }, r.name)),
          h('span', { class: 'meta' }, [r.time ? `${r.time} น.` : null, r.reason || null].filter(Boolean).join(' · ') || '—'),
          h('button', {
            type: 'button', class: 'btn small danger', 'aria-label': `ลบ ${r.name} ออกจากรายการมาสาย`,
            onclick: () => remove(r)
          }, 'ลบ'))))));
    });
    return sec;
  }

  async function remove(r) {
    if (!confirm(`ลบ ${r.name} (ม.${r.level}/${r.room}) ออกจากรายการมาสายวันนี้ใช่ไหม?`)) return;
    try {
      await App.api.adminDelete({ pin: U.store.sget(PIN_KEY), date, sid: r.sid });
      toast('ลบรายการแล้ว');
      load();
    } catch (e) { toast(e.message, 'error'); }
  }

  return { mount };
})();
