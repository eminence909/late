// เริ่มต้นแอป: แท็บ, เส้นทางด้วย #hash, แถบโหมดทดลอง
(function () {
  const { h } = App.util;
  const views = {
    check: { el: 'view-check', mod: () => App.check },
    summary: { el: 'view-summary', mod: () => App.summary },
    add: { el: 'view-add', mod: () => App.add },
    admin: { el: 'view-admin', mod: () => App.admin }
  };

  function show(name) {
    if (!views[name]) name = 'check';
    App.add.closeDialogs();
    Object.entries(views).forEach(([k, v]) => {
      document.getElementById(v.el).hidden = k !== name;
    });
    document.querySelectorAll('.tabs a').forEach((a) => {
      const on = a.dataset.view === name;
      a.classList.toggle('on', on);
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    document.body.dataset.view = name;
    views[name].mod().mount();
  }

  function route() { show((location.hash || '#check').slice(1)); }

  function mockBanner() {
    if (!App.api.isMock) return;
    const box = document.getElementById('mock-banner');
    box.hidden = false;
    box.append(
      h('span', null, 'โหมดทดลอง: ข้อมูลเก็บในเครื่องนี้เท่านั้น ยังไม่ได้เชื่อม Google Sheet'),
      h('button', { type: 'button', class: 'link', onclick: () => { App.api.seedDemo(); route(); } }, 'สร้างข้อมูลตัวอย่าง'),
      h('button', { type: 'button', class: 'link', onclick: () => { if (confirm('ล้างข้อมูลทดลองทั้งหมดในเครื่องนี้ใช่ไหม?')) { App.api.clearMock(); location.reload(); } } }, 'ล้างข้อมูล'));
  }

  document.getElementById('school-name').textContent = window.CONFIG.SCHOOL_NAME;
  window.addEventListener('hashchange', route);
  mockBanner();
  route();
})();
