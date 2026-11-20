// หน้าสรุปผล: รายสัปดาห์/รายเดือน ใครมาสายกี่ครั้ง + พิมพ์/บันทึกเป็น PDF
App.summary = (function () {
  const { h, clear, toast, fmtShort } = App.util;
  const U = App.util;
  const root = () => document.getElementById('view-summary');

  let mode = 'week';          // 'week' | 'month'
  let anchor = U.today();     // วันใดวันหนึ่งในช่วงที่กำลังดู
  let levelFilter = 0;        // 0 = ทุกชั้น
  let data = null;            // { range, students: [...] }
  let seq = 0;                // กันผลลัพธ์เก่าทับของใหม่เมื่อกดเปลี่ยนช่วงเร็ว ๆ

  const rangeOf = () => (mode === 'week' ? U.weekRange(anchor) : U.monthRange(anchor));
  const label = (r) => (mode === 'week' ? U.fmtRange(r.from, r.to) : U.fmtMonth(anchor));

  async function mount() {
    const r = rangeOf();
    const my = ++seq;
    render(null, r);
    try {
      const res = await App.api.range(r.from, r.to);
      if (my !== seq) return;
      data = { range: r, students: group(res.late || []) };
      render(data, r);
    } catch (e) {
      if (my !== seq) return;
      const el = clear(root());
      el.append(controls(r), h('div', { class: 'notice error' },
        h('p', null, e.message),
        h('button', { type: 'button', class: 'btn', onclick: mount }, 'ลองอีกครั้ง')));
    }
  }

  // รวมรายการมาสายรายวัน → รายนักเรียน เรียง ม.1→ม.6, ห้องน้อย→มาก, เลขที่น้อย→มาก
  function group(rows) {
    const map = new Map();
    rows.forEach((r) => {
      if (!map.has(r.sid)) map.set(r.sid, { sid: r.sid, level: r.level, room: r.room, no: r.no, name: r.name, dates: [] });
      map.get(r.sid).dates.push({ date: r.date, time: r.time, reason: r.reason });
    });
    const list = [...map.values()];
    list.forEach((s) => s.dates.sort((a, b) => (a.date < b.date ? -1 : 1)));
    list.sort((a, b) => a.level - b.level || a.room - b.room || a.no - b.no);
    return list;
  }

  function controls(r) {
    const today = U.today();
    const nextStart = mode === 'week' ? U.addDays(r.to, 1) : U.addMonths(anchor, 1);
    return h('div', { class: 'controls noprint' },
      h('div', { class: 'seg', role: 'tablist' },
        ['week', 'month'].map((m) => h('button', {
          type: 'button', role: 'tab', class: m === mode ? 'on' : '', 'aria-selected': m === mode ? 'true' : 'false',
          onclick: () => { mode = m; anchor = today; mount(); }
        }, m === 'week' ? 'รายสัปดาห์' : 'รายเดือน'))),
      h('div', { class: 'stepper' },
        h('button', {
          type: 'button', class: 'btn icon', 'aria-label': 'ช่วงก่อนหน้า',
          onclick: () => { anchor = mode === 'week' ? U.addDays(r.from, -1) : U.addMonths(anchor, -1); mount(); }
        }, '‹'),
        h('strong', null, label(r)),
        h('button', {
          type: 'button', class: 'btn icon', 'aria-label': 'ช่วงถัดไป', disabled: nextStart > today,
          onclick: () => { anchor = nextStart; mount(); }
        }, '›')));
  }

  function levelChips(students) {
    const counts = [0, 0, 0, 0, 0, 0, 0];
    students.forEach((s) => { counts[s.level]++; });
    const chips = [h('button', {
      type: 'button', class: 'chip' + (levelFilter === 0 ? ' on' : ''),
      onclick: () => { levelFilter = 0; render(data, data.range); }
    }, `ทุกชั้น (${students.length})`)];
    for (let lv = 1; lv <= 6; lv++) {
      chips.push(h('button', {
        type: 'button', class: 'chip' + (levelFilter === lv ? ' on' : ''),
        onclick: () => { levelFilter = lv; render(data, data.range); }
      }, `ม.${lv} (${counts[lv]})`));
    }
    return h('div', { class: 'chips noprint', role: 'group', 'aria-label': 'กรองตามชั้น' }, chips);
  }

  function render(d, r) {
    const el = clear(root());
    el.append(controls(r));
    if (!d) { el.append(h('p', { class: 'muted pad' }, 'กำลังโหลด…')); return; }

    const shown = levelFilter ? d.students.filter((s) => s.level === levelFilter) : d.students;
    const times = shown.reduce((n, s) => n + s.dates.length, 0);

    // หัวกระดาษสำหรับพิมพ์ (ซ่อนบนหน้าจอ)
    el.append(h('div', { class: 'print-head' },
      h('p', null, `${window.CONFIG.SCHOOL_NAME} ${window.CONFIG.SCHOOL_PROVINCE}`),
      h('h2', null, `รายชื่อนักเรียนมาสาย ${mode === 'week' ? 'ประจำสัปดาห์' : 'ประจำเดือน'} ${label(r)}`
        + (levelFilter ? ` (ม.${levelFilter})` : '')),
      h('p', null, `พิมพ์เมื่อ ${U.fmtLong(U.today())} · มาสาย ${shown.length} คน รวม ${times} ครั้ง`)));

    el.append(h('div', { class: 'stats noprint' },
      h('div', null, h('b', null, shown.length), h('span', null, 'คนที่มาสาย')),
      h('div', null, h('b', null, times), h('span', null, 'ครั้งรวม')),
      h('button', {
        type: 'button', class: 'btn primary', disabled: shown.length === 0,
        onclick: () => window.print()
      }, 'พิมพ์ / บันทึกเป็น PDF')),
      levelChips(d.students));

    if (shown.length === 0) {
      el.append(h('p', { class: 'empty' }, d.students.length === 0
        ? `ยังไม่มีนักเรียนมาสายใน${mode === 'week' ? 'สัปดาห์' : 'เดือน'}นี้`
        : `ไม่มีนักเรียน ม.${levelFilter} มาสายในช่วงนี้`));
      return;
    }

    const tbody = h('tbody');
    let currentLevel = 0;
    shown.forEach((s) => {
      if (s.level !== currentLevel) {
        currentLevel = s.level;
        tbody.append(h('tr', { class: 'grp' }, h('th', { colspan: '5', scope: 'colgroup' }, `มัธยมศึกษาปีที่ ${s.level}`)));
      }
      tbody.append(h('tr', null,
        h('td', { class: 'c-room', 'data-l': 'ห้อง' }, `${s.level}/${s.room}`),
        h('td', { class: 'c-no', 'data-l': 'เลขที่' }, s.no),
        h('td', { class: 'c-name' }, s.name),
        h('td', { class: 'c-n' }, h('span', { class: 'n' + (s.dates.length >= 3 ? ' many' : '') }, s.dates.length), ' ครั้ง'),
        h('td', { class: 'c-dates' }, s.dates.map((x) => h('span', { class: 'dt', title: x.reason || '' },
          fmtShort(x.date), x.time ? h('small', null, ` ${x.time}`) : null)))));
    });

    el.append(h('table', { class: 'sum' },
      h('thead', null, h('tr', null,
        h('th', null, 'ห้อง'), h('th', null, 'เลขที่'), h('th', null, 'ชื่อ-สกุล'),
        h('th', null, 'จำนวน'), h('th', null, 'วันที่มาสาย'))),
      tbody));
  }

  return { mount };
})();
