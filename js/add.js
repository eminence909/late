// เพิ่ม/แก้ไขรายชื่อที่ขาดหาย: ฟอร์มกลาง ใช้ร่วมกันทั้งแท็บ "เพิ่มนักเรียน", หน้าเช็คชื่อ และแอดมิน
App.add = (function () {
  const { h, clear, toast, store } = App.util;
  const U = App.util;
  const root = () => document.getElementById('view-add');
  const PREFIXES = ['เด็กชาย', 'เด็กหญิง', 'นาย', 'นางสาว'];
  const CHECKER_KEY = 'late_checker_name';
  const NAME_OK = /^[A-Za-zก-๎][A-Za-zก-๎ .'-]{0,39}$/;

  const newId = () => 'X' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7).padEnd(5, '0');
  const tidy = (s) => s.trim().replace(/\s+/g, ' ');
  // ตัดคำนำหน้าที่พิมพ์ติดมาในช่องชื่อ ("นาย" ตัดเฉพาะเมื่อเว้นวรรค เพราะมีชื่อที่ขึ้นต้นด้วยนายได้)
  const stripPrefix = (s) => tidy(s).replace(/^(เด็กชาย|เด็กหญิง|นางสาว|ด\.ช\.|ด\.ญ\.|น\.ส\.|นาย )\s*/, '');
  const nameKey = (name) => name.replace(/^(เด็กชาย|เด็กหญิง|นางสาว|นาย|ด\.ช\.|ด\.ญ\.|น\.ส\.)/, '').replace(/\s+/g, '');

  function conflicts(rec, selfSid) {
    const others = App.roster.all().filter((s) => s.sid !== selfSid);
    const key = nameKey(rec.name);
    return {
      sameName: others.filter((s) => nameKey(s.name) === key),
      sameNo: others.filter((s) => s.level === rec.level && s.room === rec.room && s.no === rec.no)
    };
  }

  function confirmConflicts(c, rec) {
    const lines = [];
    if (c.sameName.length) {
      lines.push('มีชื่อนี้อยู่แล้ว:', ...c.sameName.map((s) => `• ${s.name} ม.${s.level}/${s.room} เลขที่ ${s.no}`));
    }
    if (c.sameNo.length) {
      lines.push(`เลขที่ ${rec.no} ในห้อง ม.${rec.level}/${rec.room} มีคนใช้แล้ว:`, ...c.sameNo.map((s) => `• ${s.name}`));
    }
    if (!lines.length) return true;
    return confirm(lines.join('\n') + '\n\nยืนยันบันทึกต่อไหม?');
  }

  function select(options, value) {
    const el = h('select', null, options.map(([v, t]) => h('option', { value: v }, t)));
    el.value = value == null ? '' : String(value);
    return el;
  }
  const field = (label, control) => h('label', { class: 'field' }, h('span', null, label), control);

  // opts: { level, room, student (ถ้าแก้ไข), pin, onSaved(result), onCancel, onBusy(bool) }
  function form(opts) {
    const edit = opts.student || null;
    const levelSel = select([['', 'เลือกชั้น'], ...[1, 2, 3, 4, 5, 6].map((n) => [n, `ม.${n}`])], edit ? edit.level : opts.level);
    const roomSel = select([['', 'เลือกห้อง'], ...Array.from({ length: 12 }, (_, i) => [i + 1, `ห้อง ${i + 1}`])], edit ? edit.room : opts.room);
    const noInput = h('input', { type: 'number', min: '1', max: '99', step: '1', inputmode: 'numeric', value: edit ? edit.no : null });
    const prefixSel = select([['', 'เลือก'], ...PREFIXES.map((p) => [p, p])], edit ? edit.prefix : '');
    const firstInput = h('input', { type: 'text', maxlength: '50', value: edit ? edit.first : null, autocomplete: 'off' });
    const lastInput = h('input', { type: 'text', maxlength: '50', value: edit ? edit.last : null, autocomplete: 'off' });
    const checkerInput = edit ? null : h('input', {
      type: 'text', maxlength: '60', value: store.get(CHECKER_KEY) || '', placeholder: 'พิมพ์ชื่อของคุณ', autocomplete: 'name',
      oninput: (e) => {
        store.set(CHECKER_KEY, e.target.value);
        document.querySelectorAll('.checker input').forEach((i) => { i.value = e.target.value; });
      }
    });
    const lateBox = edit ? null : h('input', { type: 'checkbox' });
    const error = h('p', { class: 'notice error', role: 'alert', hidden: true });
    const submit = h('button', { type: 'submit', class: 'btn primary' }, edit ? 'บันทึกการแก้ไข' : 'เพิ่มนักเรียน');
    let pending = null;   // { signature, sid } ใช้รหัสเดิมเมื่อกดส่งซ้ำด้วยข้อมูลเดิม

    function fail(msg, control) {
      error.textContent = msg;
      error.hidden = false;
      if (control) control.focus();
    }
    function busy(on) {
      submit.disabled = on;
      submit.textContent = on ? 'กำลังบันทึก…' : (edit ? 'บันทึกการแก้ไข' : 'เพิ่มนักเรียน');
      if (opts.onBusy) opts.onBusy(on);
    }

    async function onSubmit(e) {
      e.preventDefault();
      if (submit.disabled) return;
      error.hidden = true;
      const rec = {
        level: Number(levelSel.value), room: Number(roomSel.value), no: Number(noInput.value),
        prefix: prefixSel.value, first: stripPrefix(firstInput.value), last: tidy(lastInput.value)
      };
      if (!rec.level) return fail('เลือกชั้น', levelSel);
      if (!rec.room) return fail('เลือกห้อง', roomSel);
      if (!Number.isInteger(rec.no) || rec.no < 1 || rec.no > 99) return fail('กรอกเลขที่ 1–99', noInput);
      if (!rec.prefix) return fail('เลือกคำนำหน้า', prefixSel);
      if (!NAME_OK.test(rec.first)) return fail('กรอกชื่อ (ใช้ได้เฉพาะตัวอักษร)', firstInput);
      if (!NAME_OK.test(rec.last)) return fail('กรอกนามสกุล (ใช้ได้เฉพาะตัวอักษร)', lastInput);
      const checker = checkerInput ? checkerInput.value.trim() : '';
      if (checkerInput && !checker) return fail('กรอกชื่อผู้เพิ่ม', checkerInput);
      rec.name = `${rec.prefix}${rec.first} ${rec.last}`;

      const signature = JSON.stringify(rec);
      if (!edit && (!pending || pending.signature !== signature)) pending = { signature, sid: newId() };
      const sid = edit ? edit.sid : pending.sid;

      busy(true);
      try {
        await App.api.day(U.today());               // ดึงรายชื่อล่าสุดก่อนตรวจชื่อ/เลขที่ซ้ำ
        const c = conflicts(rec, sid);
        if (!confirmConflicts(c, rec)) { busy(false); return; }
        const result = edit
          ? await App.api.updateStudent(Object.assign({ pin: opts.pin, sid }, rec))
          : await App.api.addStudent(Object.assign({ sid, checker, late: lateBox.checked, allowDuplicate: c.sameName.length > 0 }, rec));
        App.roster.upsert(result.student);
        pending = null;
        busy(false);
        await opts.onSaved(result);
      } catch (err) {
        busy(false);
        fail(err.message);
      }
    }

    return h('form', { class: 'sform', novalidate: true, onsubmit: onSubmit },
      h('div', { class: 'grid3' }, field('ชั้น', levelSel), field('ห้อง', roomSel), field('เลขที่', noInput)),
      field('คำนำหน้า', prefixSel),
      h('div', { class: 'grid2' }, field('ชื่อ', firstInput), field('นามสกุล', lastInput)),
      checkerInput ? field('ชื่อผู้เพิ่ม', checkerInput) : null,
      lateBox ? h('label', { class: 'tick' }, lateBox, h('span', null, 'บันทึกว่ามาสายวันนี้ด้วย')) : null,
      edit ? h('p', { class: 'muted small' }, 'ประวัติมาสายของคนนี้จะเปลี่ยนตามข้อมูลใหม่ด้วย') : null,
      error,
      h('div', { class: 'actions' },
        opts.onCancel ? h('button', { type: 'button', class: 'btn', onclick: opts.onCancel }, 'ยกเลิก') : null,
        submit));
  }

  // เปิดฟอร์มเป็นหน้าต่างซ้อน
  function openDialog(title, opts) {
    let saving = false;
    const dlg = h('dialog', { class: 'modal', 'aria-label': title });
    const close = () => { if (dlg.open) dlg.close(); dlg.remove(); };
    dlg.append(h('h2', null, title), form(Object.assign({}, opts, {
      onBusy: (on) => { saving = on; },
      onCancel: () => { if (!saving) close(); },
      onSaved: async (result) => { close(); await opts.onSaved(result); }
    })));
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); if (!saving) close(); });
    document.body.append(dlg);
    dlg.showModal();
  }
  function closeDialogs() {
    document.querySelectorAll('dialog.modal').forEach((d) => { d.close(); d.remove(); });
  }

  // ---------- แท็บ "เพิ่มนักเรียน" ----------
  function renderTab(keep, message) {
    const el = clear(root());
    el.append(
      h('div', { class: 'pad' },
        h('h2', null, 'เพิ่มนักเรียนที่ไม่มีชื่อ'),
        h('p', { class: 'muted' }, 'ใช้เมื่อค้นในห้องแล้วไม่พบชื่อ ถ้าพิมพ์ผิดให้แจ้งแอดมินแก้ไข')),
      h('p', { class: 'notice ok', role: 'status', hidden: !message }, message || ''),
      form({
        level: keep && keep.level, room: keep && keep.room,
        onSaved: (result) => {
          const s = result.student;
          const msg = `เพิ่ม ${s.name} ใน ม.${s.level}/${s.room} เลขที่ ${s.no} แล้ว` + (result.late ? ' และบันทึกว่ามาสายวันนี้' : '');
          toast('เพิ่มนักเรียนแล้ว');
          renderTab(s, msg);
          window.scrollTo({ top: 0 });
        }
      }));
  }
  function mount() {
    if (!root().firstChild) renderTab();
    else {
      const input = root().querySelector('input[autocomplete=name]');
      if (input) input.value = store.get(CHECKER_KEY) || '';
    }
  }

  return { mount, openDialog, closeDialogs };
})();
