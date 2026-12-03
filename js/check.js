// หน้าเช็คชื่อ: เลือกชั้น/ห้อง → ติ๊กคนมาสาย → บันทึก
App.check = (function () {
  const { h, clear, toast, store } = App.util;
  const root = () => document.getElementById('view-check');
  const QUICK_REASONS = ['ตื่นสาย', 'รถเสีย', 'ฝนตก', 'ธุระที่บ้าน', 'ป่วย'];
  const CHECKER_KEY = 'late_checker_name';

  let day = null;            // { date, late: [], checks: [] } ของวันนี้
  let pickLevel = 1;         // ชั้นที่เลือกอยู่ในหน้าเลือกห้อง
  let edit = null;           // ห้องที่กำลังเช็ค (null = อยู่หน้าเลือกห้อง)

  // ---------- ข้อมูลของวันนี้ ----------
  async function loadDay() {
    const date = App.util.today();
    const data = await App.api.day(date);
    day = { date, late: data.late || [], checks: data.checks || [] };
  }
  const checkOf = (level, room) => day.checks.find((c) => c.level === level && c.room === room);
  const lateIn = (level, room) => day.late.filter((l) => l.level === level && l.room === room);

  // ---------- เข้า/ออกหน้า ----------
  async function mount() {
    if (edit) { await refreshRoom(); return; }   // กลับมาระหว่างเช็คอยู่ เก็บที่ติ๊กไว้ และเติมรายชื่อใหม่
    const el = clear(root());
    el.append(h('p', { class: 'muted pad' }, 'กำลังโหลด…'));
    try {
      await loadDay();
      renderPicker();
    } catch (e) {
      renderError(e.message, mount);
    }
  }

  function renderError(msg, retry) {
    const el = clear(root());
    el.append(h('div', { class: 'notice error' },
      h('p', null, msg),
      h('button', { type: 'button', class: 'btn', onclick: retry }, 'ลองอีกครั้ง')));
  }

  // ---------- หน้าเลือกห้อง ----------
  function checkerField(id) {
    return h('label', { class: 'field checker' },
      h('span', null, 'ชื่อผู้เช็ค'),
      h('input', {
        id, type: 'text', value: store.get(CHECKER_KEY) || '', autocomplete: 'name',
        placeholder: 'พิมพ์ชื่อของคุณ', maxlength: '60',
        oninput: (e) => {
          store.set(CHECKER_KEY, e.target.value);
          document.querySelectorAll('.checker input').forEach((i) => { if (i !== e.target) i.value = e.target.value; });
        }
      }));
  }

  function renderPicker() {
    const el = clear(root());
    const doneCount = day.checks.length;
    el.append(
      h('div', { class: 'pad' },
        h('p', { class: 'today' }, App.util.fmtLong(day.date)),
        h('p', { class: 'muted' }, `เช็คแล้ว ${doneCount} จาก 72 ห้อง`),
        checkerField('checker-picker')),
      levelTabs(),
      roomGrid()
    );
  }

  function levelTabs() {
    const wrap = h('div', { class: 'levels', role: 'tablist', 'aria-label': 'ระดับชั้น' });
    for (let lv = 1; lv <= 6; lv++) {
      const n = day.checks.filter((c) => c.level === lv).length;
      wrap.append(h('button', {
        type: 'button', role: 'tab', class: 'lv' + (lv === pickLevel ? ' on' : ''),
        'aria-selected': lv === pickLevel ? 'true' : 'false',
        onclick: () => { pickLevel = lv; renderPicker(); }
      }, h('b', null, `ม.${lv}`), h('small', null, `${n}/12`)));
    }
    return wrap;
  }

  function roomGrid() {
    const grid = h('div', { class: 'rooms' });
    for (let room = 1; room <= 12; room++) {
      const done = checkOf(pickLevel, room);
      const n = lateIn(pickLevel, room).length;
      const cls = 'room' + (done ? (n ? ' has-late' : ' done') : '');
      const sub = !done ? (n ? `ยังไม่เช็ค · สาย ${n}` : 'ยังไม่เช็ค') : (n ? `สาย ${n} คน` : 'ไม่มีสาย');
      const count = App.roster.get(pickLevel, room).length;
      grid.append(h('button', {
        type: 'button', class: cls, disabled: count === 0,
        'aria-label': `ม.${pickLevel}/${room} ${sub}`,
        onclick: () => openRoom(pickLevel, room)
      }, h('b', null, `${pickLevel}/${room}`), h('small', null, count ? sub : 'ไม่มีรายชื่อ')));
    }
    return grid;
  }

  // ---------- หน้ารายชื่อห้อง ----------
  async function openRoom(level, room) {
    const grid = document.querySelector('.rooms');
    if (grid) grid.classList.add('busy');
    try {
      await loadDay();                       // ดึงข้อมูลล่าสุด เผื่อมีคนอื่นเช็คห้องนี้ไปแล้ว
    } catch (e) {
      if (grid) grid.classList.remove('busy');
      toast(e.message, 'error');
      return;
    }
    edit = { level, room, date: day.date, students: [], items: new Map(), info: checkOf(level, room), query: '' };
    syncStudents();
    renderRoster();
  }

  // รายชื่อที่แสดง = รายชื่อห้อง + คนที่มีบันทึกมาสายวันนี้แต่ถูกลบออกจากรายชื่อแล้ว (กันประวัติหายตอนบันทึกซ้ำ)
  function syncStudents() {
    const { level, room, items } = edit;
    const rows = day.date === edit.date ? lateIn(level, room) : [];
    const list = App.roster.get(level, room).slice();
    const listed = new Set(list.map((s) => s.sid));
    const everywhere = new Set(App.roster.all().map((s) => s.sid));
    rows.forEach((r) => {
      if (!listed.has(r.sid)) list.push({ level, room, no: r.no, sid: r.sid, name: r.name, removed: !everywhere.has(r.sid) });
    });
    list.sort((a, b) => a.no - b.no);
    list.forEach((s) => {
      if (items.has(s.sid)) return;          // คนที่เห็นอยู่แล้ว คงสิ่งที่ติ๊กไว้
      const row = rows.find((r) => r.sid === s.sid);
      const it = row ? { late: true, time: row.time || '', reason: row.reason || '' } : { late: false, time: '', reason: '' };
      it.saved = sig(it);
      items.set(s.sid, it);
    });
    edit.students = list;
  }

  async function refreshRoom() {
    const current = edit;
    try { await loadDay(); } catch (e) { return; }
    if (edit !== current) return;
    syncStudents();
    renderRoster();
  }

  const sig = (it) => (it.late ? JSON.stringify([it.time, it.reason.trim()]) : '');
  const isDirty = () => !!edit && edit.students.some((s) => sig(edit.items.get(s.sid)) !== edit.items.get(s.sid).saved);
  const lateCount = () => edit.students.filter((s) => edit.items.get(s.sid).late).length;

  function renderRoster() {
    const el = clear(root());
    const { level, room, students, info } = edit;

    const list = h('ul', { class: 'roster' });
    students.forEach((s) => list.append(buildRow(s)));

    const noMatch = h('p', { class: 'empty', hidden: true }, 'ไม่พบชื่อนี้ในห้อง ถ้านักเรียนไม่มีในรายชื่อ ให้กดปุ่มเพิ่มด้านล่าง');
    const filter = () => {
      const q = edit.query.trim();
      let shown = 0;
      list.querySelectorAll('.row').forEach((li) => {
        li.hidden = q !== '' && !li.dataset.search.includes(q);
        if (!li.hidden) shown++;
      });
      noMatch.hidden = shown > 0 || q === '';
    };
    const search = h('input', {
      type: 'search', class: 'search', placeholder: 'ค้นหาชื่อหรือเลขที่', 'aria-label': 'ค้นหานักเรียน',
      value: edit.query,
      oninput: (e) => { edit.query = e.target.value; filter(); }
    });
    filter();

    el.append(
      h('div', { class: 'pad roster-head' },
        h('button', { type: 'button', class: 'back', onclick: leaveRoom }, '‹ เปลี่ยนห้อง'),
        h('h2', null, `ม.${level}/${room}`, h('span', { class: 'muted' }, ` ${students.filter((s) => !s.removed).length} คน`)),
        info
          ? h('p', { class: 'notice' }, `เช็คแล้วโดย ${info.checker} เวลา ${App.util.hmFromIso(info.savedAt) || '—'} น. แก้ไขได้ตลอดวันนี้`)
          : h('p', { class: 'muted' }, 'แตะชื่อนักเรียนที่มาสาย เวลาและเหตุผลไม่ต้องกรอกก็ได้'),
        checkerField('checker-roster'),
        search),
      list,
      noMatch,
      h('button', { type: 'button', class: 'btn add-btn', onclick: addHere }, '+ เพิ่มนักเรียนที่ไม่มีชื่อ'),
      h('div', { class: 'savebar', id: 'savebar' })
    );
    updateBar();
  }

  function buildRow(s) {
    const it = edit.items.get(s.sid);
    const li = h('li', { class: 'row', dataset: { sid: s.sid, search: `${s.name} ${s.no}` } });

    const main = h('button', {
      type: 'button', class: 'row-main', role: 'checkbox', 'aria-checked': 'false',
      onclick: () => toggle(s.sid, li)
    },
      h('span', { class: 'no' }, s.no),
      h('span', { class: 'nm' }, h('span', { class: 'mark' }, s.name),
        s.added ? h('small', { class: 'badge' }, 'เพิ่มเอง') : null,
        s.removed ? h('small', { class: 'badge' }, 'ลบออกจากรายชื่อแล้ว') : null),
      h('span', { class: 'tag' }, ''));

    const timeInput = h('input', {
      type: 'time', value: it.time, 'aria-label': `เวลามาถึง ${s.name}`,
      oninput: (e) => { it.time = e.target.value; updateBar(); }
    });
    const reasonInput = h('input', {
      type: 'text', value: it.reason, maxlength: '200', placeholder: 'เหตุผล (ไม่บังคับ)',
      'aria-label': `เหตุผลของ ${s.name}`,
      oninput: (e) => { it.reason = e.target.value; updateBar(); }
    });
    const detail = h('div', { class: 'detail', hidden: true },
      h('div', { class: 'detail-line' },
        h('label', { class: 'field inline' }, h('span', null, 'เวลา'), timeInput),
        h('button', {
          type: 'button', class: 'btn small',
          onclick: () => { it.time = App.util.nowHM(); timeInput.value = it.time; updateBar(); }
        }, 'ตอนนี้')),
      h('label', { class: 'field' }, h('span', null, 'เหตุผล'), reasonInput),
      h('div', { class: 'chips' }, QUICK_REASONS.map((r) =>
        h('button', {
          type: 'button', class: 'chip',
          onclick: () => { it.reason = r; reasonInput.value = r; updateBar(); }
        }, r))));

    li.append(main, detail);
    paintRow(li, it);
    return li;
  }

  function paintRow(li, it) {
    li.classList.toggle('is-late', it.late);
    const main = li.querySelector('.row-main');
    main.setAttribute('aria-checked', it.late ? 'true' : 'false');
    main.querySelector('.tag').textContent = it.late ? 'สาย' : '';
    li.querySelector('.detail').hidden = !it.late;
  }

  function toggle(sid, li) {
    const it = edit.items.get(sid);
    it.late = !it.late;
    if (!it.late) { it.time = ''; it.reason = ''; li.querySelectorAll('.detail input').forEach((i) => { i.value = ''; }); }
    paintRow(li, it);
    updateBar();
  }

  // เพิ่มนักเรียนจากในห้อง: บันทึกทันที แล้วแสดงในรายชื่อโดยไม่ทิ้งสิ่งที่ติ๊กค้างไว้
  function addHere() {
    App.add.openDialog('เพิ่มนักเรียน', {
      level: edit.level, room: edit.room,
      onSaved: async (result) => {
        const s = result.student;
        const here = edit && s.level === edit.level && s.room === edit.room;
        toast(`เพิ่ม ${s.name} ใน ม.${s.level}/${s.room} แล้ว` + (result.late ? ' (มาสาย)' : ''));
        if (!here) return;
        try { await loadDay(); } catch (e) {
          // โหลดใหม่ไม่ได้: ใช้ผลที่เซิร์ฟเวอร์ตอบมา
          if (result.late) day.late.push({ date: result.date, level: s.level, room: s.room, no: s.no, sid: s.sid, name: s.name, time: '', reason: '' });
        }
        edit.query = '';
        syncStudents();
        renderRoster();
        const row = root().querySelector(`.row[data-sid="${s.sid}"]`);
        if (row) row.scrollIntoView({ block: 'center' });
      }
    });
  }

  function updateBar() {
    const bar = document.getElementById('savebar');
    if (!bar || !edit) return;
    const n = lateCount();
    const dirty = isDirty();
    const first = !edit.info;
    let label;
    if (dirty || first) label = n === 0 ? 'บันทึก: ไม่มีใครมาสาย' : `บันทึก (${n} คน)`;
    else label = 'บันทึกแล้ว';
    clear(bar).append(
      h('span', { class: 'count' }, n === 0 ? 'ยังไม่มีใครมาสาย' : `สาย ${n} คน`),
      h('button', {
        type: 'button', class: 'btn primary', id: 'save-btn',
        disabled: !(dirty || first), onclick: save
      }, label));
  }

  async function save() {
    const checker = (store.get(CHECKER_KEY) || '').trim();
    if (!checker) {
      toast('กรอกชื่อผู้เช็คก่อนบันทึก', 'error');
      const input = document.getElementById('checker-roster');
      if (input) { input.scrollIntoView({ block: 'center' }); input.focus(); }
      return;
    }
    const btn = document.getElementById('save-btn');
    btn.disabled = true; btn.textContent = 'กำลังบันทึก…';
    const records = [];
    edit.students.forEach((s) => {
      const it = edit.items.get(s.sid);
      if (it.late) records.push({ sid: s.sid, no: s.no, name: s.name, time: it.time, reason: it.reason.trim() });
    });
    let result;
    try {
      const known = edit.students.map((s) => s.sid);
      result = await App.api.save({ date: edit.date, level: edit.level, room: edit.room, checker, records, known });
    } catch (e) {
      toast(e.message, 'error');
      updateBar();
      return;
    }
    const { level, room } = edit;
    const n = result && result.count != null ? result.count : records.length;
    edit = null;
    toast(n ? `บันทึก ม.${level}/${room} แล้ว สาย ${n} คน` : `บันทึก ม.${level}/${room} แล้ว ไม่มีใครมาสาย`);
    pickLevel = level;
    try { await loadDay(); } catch (e) { /* ใช้ข้อมูลเดิมไปก่อน */ }
    renderPicker();
    window.scrollTo({ top: 0 });
  }

  function leaveRoom() {
    if (isDirty() && !confirm('ยังไม่ได้บันทึก ต้องการออกจากห้องนี้ไหม?')) return;
    edit = null;
    mount();
  }

  window.addEventListener('beforeunload', (e) => {
    if (isDirty()) { e.preventDefault(); e.returnValue = ''; }
  });

  return { mount };
})();
