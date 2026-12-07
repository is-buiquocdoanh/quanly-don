/* Web quản lý đơn — SPA thuần JS, điều hướng bằng #hash */
'use strict';

// ================================================================ tiện ích
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => (Number(n) || 0).toLocaleString('vi-VN') + 'đ';
const num = (n) => (Number(n) || 0).toLocaleString('vi-VN');
const pct = (x) => (Math.round((Number(x) || 0) * 1000) / 10).toLocaleString('vi-VN') + '%';
const dt = (s) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)} ${s.slice(11, 16)}` : '');
const dd = (s) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}` : '');
const S = { user: null, settings: {}, pages: [], khos: [], statuses: {}, today: '', site_domain: '' };

function addDays(date, n) {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

async function api(method, url, body) {
  const opt = { method, credentials: 'same-origin', headers: {} };
  if (method !== 'GET') {
    opt.headers['Content-Type'] = 'application/json';
    opt.body = JSON.stringify(body || {});
  }
  let r, j;
  try {
    r = await fetch(url, opt);
    j = await r.json();
  } catch {
    throw new Error('Không kết nối được máy chủ');
  }
  if (r.status === 401 && url !== '/api/login') {
    showLogin();
    throw new Error(j.error || 'Hết phiên đăng nhập');
  }
  if (!j.ok) throw new Error(j.error || 'Lỗi không rõ');
  return j;
}

const toast = (msg, err = false, action = null) => UI.toast(msg, err, action);
const fail = (e) => toast(e.message || String(e), true);

async function copyText(text, btn) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // http (không phải https) không có clipboard API → dùng cách cũ
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'position:fixed;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
  if (btn) {
    const old = btn.textContent;
    btn.classList.add('done'); btn.textContent = 'Đã chép';
    setTimeout(() => { btn.classList.remove('done'); btn.textContent = old; }, 1200);
  } else if (btn !== false) toast('Đã chép'); // false = chép im lặng
}

function modal(title, html, { wide = false } = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'modal-wrap';
  wrap.innerHTML = `<div class="modal ${wide ? 'wide' : ''}" role="dialog">
    <div class="modal-head"><b>${esc(title)}</b><button class="x" data-close title="Đóng">✕</button></div>
    <div class="modal-body">${html}</div></div>`;
  document.body.appendChild(wrap);
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  const close = () => { wrap.remove(); document.removeEventListener('keydown', onKey); };
  wrap.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) close(); });
  document.addEventListener('keydown', onKey);
  return { el: $('.modal-body', wrap), close };
}

function formData(el) {
  const o = {};
  for (const f of $$('[name]', el)) o[f.name] = f.type === 'checkbox' ? f.checked : f.value;
  return o;
}

const badge = (st) => `<span class="badge st-${st}">${esc(S.statuses[st] || st)}</span>`;
// ---------------------------------------------------------------- chia đơn cho tài khoản kho (mỗi tài khoản kho = 1 bên có hàng)
const whName = (id) => (id ? (S.khos.find((w) => w.id === id)?.name || `#${id}`) : 'Chưa chia');
const hasWh = () => S.user?.role === 'admin' && S.khos.length > 1;
const whBadge = (id) => `<span class="who${id ? '' : ' none'}">${esc(whName(id))}</span>`;
/** all: thêm "Mọi kho" (lọc). noneLabel: nhãn cho "chưa chia". */
function whOptions(sel, { all = false, noneLabel = 'Chưa chia' } = {}) {
  const v = sel == null ? '' : String(sel);
  const o = (val, label) => `<option value="${val}" ${v === String(val) ? 'selected' : ''}>${esc(label)}</option>`;
  return (all ? o('', 'Mọi kho') : '')
    + (noneLabel ? o(all ? 'none' : '', noneLabel) : '')
    + S.khos.filter((w) => w.active || v === String(w.id)).map((w) => o(w.id, w.name + (w.active ? '' : ' (đã khóa)'))).join('');
}
/** Công tắc "Đơn mới đang giao cho …": đổi bên nhận đơn mới, hỏi chuyển luôn đơn chờ gửi của bên cũ. */
function supplierSwitch(onDone) {
  const html = `<label class="sup-switch"><span>Đơn mới giao cho</span><select data-actsup>${whOptions(S.settings.active_kho || '', { noneLabel: 'Chưa chia (tôi tự chia)' })}</select></label>`;
  const bind = (root) => {
    const sel = $('[data-actsup]', root);
    if (!sel) return;
    sel.addEventListener('change', async () => {
      const prev = Number(S.settings.active_kho) || 0;
      const next = Number(sel.value) || 0;
      try {
        const r = await api('PUT', '/api/settings', { active_kho: next });
        S.settings = r.settings;
        toast(next ? `Đơn mới sẽ giao cho ${whName(next)}` : 'Đơn mới sẽ chưa chia cho kho nào');
        if (prev && next) {
          const st = await api('GET', '/api/kho');
          const n = st.khos.find((x) => x.id === prev)?.waiting || 0;
          if (n && confirm(`${whName(prev)} còn ${n} đơn chờ gửi. Chuyển luôn ${n} đơn này sang ${whName(next)}?`)) {
            const m = await api('POST', '/api/kho/move', { from: prev, to: next });
            toast(`Đã chuyển ${m.updated} đơn sang ${whName(next)}`);
          }
        }
        onDone && onDone();
      } catch (e) { fail(e); }
    });
  };
  return { html, bind };
}
const flagBadge = (f) => (f === 'bom' ? '<span class="badge b-bom">Sổ đỏ</span>' : f === 'vip' ? '<span class="badge b-vip">VIP</span>' : '');
const returnReasons = () => S.settings.return_reasons || [];

/** Hỏi lý do hoàn. Trả về { return_reason, red } hoặc null nếu bấm hủy.
 *  red = chủ shop tick "đưa SĐT vào sổ đỏ" (kho không thấy ô này). */
function askReturn(o, { count = 1 } = {}) {
  const admin = S.user.role === 'admin';
  const reasons = returnReasons();
  return new Promise((resolve) => {
    let done = false;
    const m = modal(count > 1 ? `${count} đơn bị hoàn` : `Đơn của ${o.name || o.phone} bị hoàn`, `
      <p class="muted small" style="margin:0 0 10px">Chọn lý do hoàn${count > 1 ? ' (áp dụng cho mọi đơn đã chọn)' : ''}:</p>
      <div class="reasons">${reasons.map((x, i) => `<label class="reason"><input type="radio" name="rr" value="${esc(x)}" ${i === 0 ? 'data-fake' : ''}> ${esc(x)}</label>`).join('')}
        <label class="reason"><input type="radio" name="rr" value="__other"> Lý do khác</label></div>
      <input id="rrOther" placeholder="Ghi lý do…" hidden style="width:100%;margin-top:8px">
      ${admin && count === 1 ? `<label class="check red-check" id="redWrap"><input type="checkbox" id="red"> Đưa SĐT ${esc(o.phone)} vào <b>Sổ đỏ</b> (cảnh báo khi đặt lại)</label>` : ''}
      <div class="actions"><span class="spacer"></span><button class="btn sec" data-close>Hủy</button><button class="btn danger" id="ok">Xác nhận hoàn</button></div>`);
    const finish = (v) => { if (done) return; done = true; resolve(v); };
    const wrap = m.el.closest('.modal-wrap');
    new MutationObserver((_, ob) => { if (!wrap.isConnected) { ob.disconnect(); finish(null); } }).observe(document.body, { childList: true });
    m.el.addEventListener('change', (e) => {
      if (e.target.name !== 'rr') return;
      $('#rrOther', m.el).hidden = e.target.value !== '__other';
      if (e.target.value === '__other') $('#rrOther', m.el).focus();
      const red = $('#red', m.el);
      if (red) red.checked = e.target.hasAttribute('data-fake');
    });
    $('#ok', m.el).addEventListener('click', () => {
      const pick = $('input[name=rr]:checked', m.el);
      let reason = pick ? pick.value : '';
      if (reason === '__other') reason = $('#rrOther', m.el).value.trim();
      if (!reason) { toast('Chọn lý do hoàn', true); return; }
      finish({ return_reason: reason, red: !!$('#red', m.el)?.checked });
      m.close();
    });
  });
}

/** Đưa SĐT của đơn vào sổ đỏ, ghi lý do kèm mã đơn. */
async function addToRedBook(o, reason) {
  await api('POST', '/api/customers/blacklist', { phone: o.phone, name: o.name, note: `${o.code}: ${reason}` });
  toast(`Đã đưa ${o.phone} vào Sổ đỏ`);
}
const pageOptions = (sel = '', all = 'Tất cả page') =>
  `<option value="">${all}</option>` + S.pages.map((p) => `<option ${p === sel ? 'selected' : ''}>${esc(p)}</option>`).join('');

// ---------------------------------------------------------------- chọn khoảng ngày
const PRESETS = {
  today: ['Hôm nay', () => [S.today, S.today]],
  yesterday: ['Hôm qua', () => [addDays(S.today, -1), addDays(S.today, -1)]],
  d7: ['7 ngày', () => [addDays(S.today, -6), S.today]],
  d30: ['30 ngày', () => [addDays(S.today, -29), S.today]],
  month: ['Tháng này', () => [S.today.slice(0, 8) + '01', S.today]],
  lastmonth: ['Tháng trước', () => {
    const first = S.today.slice(0, 8) + '01';
    const end = addDays(first, -1);
    return [end.slice(0, 8) + '01', end];
  }],
  custom: ['Tùy chọn', null],
};
function rangePicker(state, onChange) {
  return UI.rangePicker(state, PRESETS, onChange);
}
function makeRange(preset) {
  const [from, to] = PRESETS[preset][1]();
  return { preset, from, to };
}

// ================================================================ đăng nhập
function showLogin() {
  $('#top').hidden = true;
  document.body.classList.remove('signed-in');
  $('#app').innerHTML = `<form class="login" id="loginForm">
    <img class="login-mark" src="/logo.svg" alt="" width="56" height="56">
    <h1>Đăng nhập</h1>
    <p class="sub">Quản lý đơn hàng, kho và thu chi của shop.</p>
    <div class="box">
      <label for="lu">Tên đăng nhập</label><input id="lu" name="username" autocomplete="username" autocapitalize="none" required autofocus>
      <label for="lp">Mật khẩu</label><input id="lp" name="password" type="password" autocomplete="current-password" required>
      <button class="btn">Đăng nhập</button>
      <p class="warn" id="loginErr" hidden></p>
    </div>
  </form>`;
  $('#loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('POST', '/api/login', formData(e.target));
      await boot();
    } catch (err) {
      $('#loginErr').hidden = false;
      $('#loginErr').textContent = err.message;
    }
  });
}

$('#logout').addEventListener('click', async () => {
  await api('POST', '/api/logout').catch(() => {});
  location.hash = '';
  showLogin();
});

// ================================================================ điều hướng
const NAV = {
  admin: [['dashboard', 'Tổng quan', 'Tổng'], ['orders', 'Đơn hàng', 'Đơn'], ['customers', 'Khách hàng', 'Khách'], ['finance', 'Thu chi', 'Thu chi'], ['website', 'Website', 'Web'], ['messenger', 'Messenger', 'Chat'], ['settings', 'Cài đặt', 'Cài đặt']],
  kho: [['kho', 'Gửi hàng', 'Gửi hàng'], ['account', 'Tài khoản', 'Tài khoản']],
};
const ICONS = {
  dashboard: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  orders: '<rect x="5" y="3.5" width="14" height="17" rx="2"/><path d="M9 8.5h6M9 12.5h6M9 16.5h3.5"/>',
  kho: '<path d="M4 8l8-4.5L20 8v8l-8 4.5L4 16z"/><path d="M4 8l8 4.5L20 8M12 12.5v8"/>',
  customers: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.3-5.5 6.5-5.5s5.7 1.9 6.5 5.5M16 4.6a3.5 3.5 0 010 6.8M18.2 14.8c1.8.8 2.9 2.5 3.3 5.2"/>',
  finance: '<rect x="2.5" y="6" width="19" height="13.5" rx="2"/><path d="M2.5 10.5h19M6.5 15.5h4"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
  website: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.6 2.6 3.8 5.6 3.8 9s-1.2 6.4-3.8 9c-2.6-2.6-3.8-5.6-3.8-9S9.4 5.6 12 3z"/>',
  account: '<circle cx="12" cy="8.5" r="4"/><path d="M4 20.5c1-4 4.2-6 8-6s7 2 8 6"/>',
  messenger: '<path d="M12 3c-5 0-9 3.6-9 8.2 0 2.6 1.3 4.9 3.4 6.4V21l3.1-1.7c.8.2 1.6.3 2.5.3 5 0 9-3.6 9-8.2S17 3 12 3z"/><path d="M7.5 13.5l3-3 2.5 2 3.5-3"/>',
};
const icon = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[k] || ''}</svg>`;
const VIEWS = {};
let viewTimer = null;

function route() {
  if (!S.user) return;
  const items = NAV[S.user.role];
  window.scrollTo(0, 0);
  let name = location.hash.replace(/^#\/?/, '').split('?')[0];
  if (!items.some(([k]) => k === name) && !(name === 'account')) name = items[0][0];
  $$('#nav a').forEach((a) => a.classList.toggle('on', a.dataset.v === name));
  clearInterval(viewTimer);
  // mỗi lần chuyển trang dùng 1 khung mới để không dính sự kiện của trang cũ
  const view = document.createElement('div');
  view.innerHTML = '<div class="loading">Đang tải…</div>';
  $('#app').replaceChildren(view);
  VIEWS[name](view).catch(fail);
}
window.addEventListener('hashchange', route);

async function boot() {
  try {
    const b = await api('GET', '/api/bootstrap');
    Object.assign(S, { user: b.user, settings: b.settings, pages: b.pages, khos: b.khos || [], statuses: b.statuses, today: b.today, site_domain: b.site_domain || '' });
  } catch {
    return; // showLogin đã được gọi
  }
  $('#top').hidden = false;
  document.body.classList.add('signed-in');
  $('#brand').textContent = S.settings.shop_name || 'Quản lý đơn';
  document.title = S.settings.shop_name || 'Quản lý đơn';
  const who = S.user.display_name || S.user.username;
  $('#meName').textContent = who;
  $('#meRole').textContent = S.user.role === 'admin' ? 'Chủ shop' : 'Kho';
  $('#meAvatar').textContent = who.trim().split(/\s+/).pop().charAt(0).toUpperCase();
  $('#nav').innerHTML = NAV[S.user.role].map(([k, l, sh]) => `<a href="#/${k}" data-v="${k}" title="${l}">${icon(k)}<span class="nl">${l}</span><span class="ns">${sh}</span></a>`).join('');
  route();
}

async function refreshPages() {
  if (S.user.role !== 'admin') return;
  const b = await api('GET', '/api/bootstrap');
  S.pages = b.pages;
  S.khos = b.khos || [];
}

// ================================================================ TỔNG QUAN
const dashState = { range: null };
const C = Charts.COLORS;

// thay đổi so với kỳ trước: mũi tên + chữ, không chỉ dùng màu
function delta(cur, prev, { goodUp = true, isRate = false } = {}) {
  if (prev == null) return '';
  let d, txt;
  if (isRate) {
    d = cur - prev;
    if (Math.abs(d) < 0.0005) return '<span class="delta flat">Không đổi so với kỳ trước</span>';
    txt = (Math.round(Math.abs(d) * 1000) / 10).toLocaleString('vi-VN') + ' điểm %';
  } else {
    if (!prev) return cur ? '<span class="delta flat">Kỳ trước chưa có số liệu</span>' : '';
    d = (cur - prev) / Math.abs(prev);
    if (Math.abs(d) < 0.005) return '<span class="delta flat">Không đổi so với kỳ trước</span>';
    txt = (Math.round(Math.abs(d) * 1000) / 10).toLocaleString('vi-VN') + '%';
  }
  const up = d > 0;
  const cls = goodUp == null ? 'flat' : up === goodUp ? 'good' : 'bad';
  return `<span class="delta ${cls}"><b>${up ? '↑' : '↓'} ${txt}</b><span class="vs"> so với kỳ trước</span></span>`;
}

VIEWS.dashboard = async (root) => {
  dashState.range ||= makeRange('d7');
  const rp = rangePicker(dashState.range, () => VIEWS.dashboard(root).catch(fail));
  const r = await api('GET', `/api/report?from=${dashState.range.from}&to=${dashState.range.to}`);
  const P = r.prev || {};
  const days = r.by_day;
  const labels = days.map((d) => dd(d.date));
  const titles = days.map((d) => { const w = new Date(d.date + 'T00:00:00').getDay(); return `${w ? 'Thứ ' + (w + 1) : 'Chủ nhật'}, ${dd(d.date)}`; });
  const roasTxt = (x) => (x ? x.toLocaleString('vi-VN', { maximumFractionDigits: 1 }) + ' lần' : '–');

  const tile = (label, value, sub, spark, extra = '') => `<div class="tile">
      <div class="tile-l">${label}</div>
      <div class="tile-v">${value}</div>
      <div class="tile-s">${sub}</div>${spark ? `<div class="tile-spark">${spark}</div>` : ''}${extra}</div>`;
  const mini = (label, value, sub) => `<div class="mini"><div class="mini-l">${label}</div><div class="mini-v">${value}</div><div class="mini-s">${sub}</div></div>`;

  const statusParts = ['moi', 'da_gui', 'da_giao', 'hoan', 'huy'].map((k) => ({ key: k, label: S.statuses[k] || k, value: r.by_status[k] || 0, color: C[k] }));
  const peak = r.by_hour.reduce((a, h) => (h.orders > a.orders ? h : a), { hour: -1, orders: 0 });
  const peakUnique = peak.orders > 0 && r.by_hour.filter((h) => h.orders === peak.orders).length === 1;
  const peakHours = r.by_hour.filter((h) => h.orders === peak.orders && peak.orders).map((h) => h.hour + 'h');
  const qtyTotal = r.by_qty.reduce((a, q) => a + q.orders, 0);
  const multi = qtyTotal ? r.by_qty.filter((q) => q.qty !== '1').reduce((a, q) => a + q.orders, 0) / qtyTotal : 0;
  const otherNet = r.other_chi - r.other_thu;

  root.innerHTML = `
    <div class="page-head">
      <div><h1>Tổng quan</h1><p class="page-sub">${r.prev ? `So sánh với ${dd(P.from)} – ${dd(P.to)}` : ''}</p></div>
      ${rp.html}
    </div>
    ${r.waiting ? `<a class="callout" href="#/orders?st=moi"><b>${num(r.waiting)} đơn đang chờ gửi</b><span>Mở danh sách chờ gửi</span></a>` : ''}

    <section class="tiles">
      ${tile('Doanh thu', money(r.revenue), delta(r.revenue, P.revenue), Charts.spark(days.map((d) => d.revenue), C.revenue))}
      ${tile('Lãi ước tính', `<span class="${r.profit < 0 ? 'neg' : ''}">${money(r.profit)}</span>`,
        r.cost_per_unit ? delta(r.profit, P.profit) : '<span class="delta bad">Chưa nhập giá vốn — vào Thu chi</span>', Charts.spark(days.map((d) => d.profit), C.profit))}
      ${tile('Đơn hàng', num(r.orders), delta(r.orders, P.orders), Charts.spark(days.map((d) => d.orders), C.revenue), `<div class="tile-foot">${num(r.qty)} hộp · ${r.cancelled} đơn hủy</div>`)}
      ${tile('Chi quảng cáo', money(r.ads), delta(r.ads, P.ads, { goodUp: null }), Charts.spark(days.map((d) => d.ads), C.ads), `<div class="tile-foot">${money(r.cost_per_order)} mỗi đơn</div>`)}
    </section>

    <section class="minis">
      ${mini('Doanh thu / chi quảng cáo', roasTxt(r.roas), delta(r.roas, P.roas))}
      ${mini('Giá trị trung bình 1 đơn', money(r.aov), delta(r.aov, P.aov))}
      ${mini('Tỷ lệ hoàn', pct(r.return_rate), delta(r.return_rate, P.return_rate, { goodUp: false, isRate: true }))}
      ${mini('COD chờ về', money(r.cod_pending.amount), `<span class="delta flat">${r.cod_pending.count} đơn đã giao, chưa nhận tiền</span>`)}
    </section>

    <section class="grid g-2-1">
      <div class="panel">
        <div class="panel-h"><h2>Doanh thu, chi quảng cáo và lãi theo ngày</h2>
          <div class="legend"><span><i style="background:${C.revenue}"></i>Doanh thu</span><span><i style="background:${C.ads}"></i>Chi quảng cáo</span><span><i style="background:${C.profit}"></i>Lãi ước tính</span></div></div>
        <div class="chart" id="cTrend"></div>
      </div>
      <div class="panel">
        <div class="panel-h"><h2>Trạng thái đơn</h2></div>
        ${Charts.stack(statusParts, { fmt: num })}
      </div>
    </section>

    ${r.by_kho?.length ? `<section class="panel">
      <div class="panel-h"><h2>Theo kho</h2><span class="panel-note">Đang chờ gửi tính tại thời điểm hiện tại</span></div>
      <div class="table-wrap flat"><table class="tbl">
        <thead><tr><th>Kho</th><th class="right">Đơn</th><th>Doanh thu</th><th class="right">Đã gửi</th><th class="right">Hoàn</th><th class="right">Đang chờ gửi</th></tr></thead>
        <tbody>${(() => {
          const max = Math.max(1, ...r.by_kho.map((w) => w.revenue));
          return r.by_kho.map((w) => `<tr><td class="strong nowrap">${w.id ? esc(w.name) : `<span class="muted">${esc(w.name)}</span>`}</td>
            <td class="right">${num(w.orders)}</td>
            <td><div class="inbar"><span style="width:${(w.revenue / max) * 100}%"></span><b>${money(w.revenue)}</b></div></td>
            <td class="right">${num(w.shipped)}</td><td class="right">${num(w.returns)}</td>
            <td class="right">${w.waiting ? `<a href="#/orders?st=moi" class="pill ${w.id ? 'warn' : 'bad'}">${num(w.waiting)} đơn</a>` : '<span class="muted">0</span>'}</td></tr>`).join('');
        })()}</tbody></table></div>
    </section>` : ''}

    <section class="grid g-1-1">
      <div class="panel">
        <div class="panel-h"><h2>Số đơn theo ngày</h2><span class="panel-note">Không tính đơn hủy</span></div>
        <div class="chart" id="cOrders"></div>
      </div>
      <div class="panel">
        <div class="panel-h"><h2>Giờ khách chốt đơn</h2><span class="panel-note">${peakUnique ? `Nhiều nhất lúc ${peak.hour}h–${peak.hour + 1}h` : peak.orders ? `Nhiều nhất: ${peakHours.slice(0, 4).join(', ')}${peakHours.length > 4 ? '…' : ''}` : ''}</span></div>
        <div class="chart" id="cHours"></div>
      </div>
    </section>

    <section class="grid g-2-1">
      <div class="panel">
        <div class="panel-h"><h2>Hiệu quả theo page</h2></div>
        <div class="table-wrap flat"><table class="tbl">
          <thead><tr><th>Page</th><th class="right">Đơn</th><th>Doanh thu</th><th class="right">Chi QC</th><th class="right">QC / đơn</th><th class="right">DT / QC</th><th class="right">Hoàn</th></tr></thead>
          <tbody>${(() => {
            const maxRev = Math.max(1, ...r.by_page.map((p) => p.revenue));
            return r.by_page.map((p) => {
              const roas = p.ads ? p.revenue / p.ads : 0;
              const done = p.delivered + p.returns;
              return `<tr><td class="strong nowrap">${esc(p.page)}</td><td class="right">${num(p.orders)}</td>
                <td><div class="inbar"><span style="width:${(p.revenue / maxRev) * 100}%"></span><b>${money(p.revenue)}</b></div></td>
                <td class="right">${p.ads ? money(p.ads) : '<span class="muted">–</span>'}</td>
                <td class="right">${p.ads ? money(p.cpo) : '<span class="muted">–</span>'}</td>
                <td class="right">${p.ads ? `<span class="pill ${roas >= 3 ? 'good' : roas >= 1.5 ? 'warn' : 'bad'}">${roasTxt(roas)}</span>` : '<span class="muted">–</span>'}</td>
                <td class="right">${done ? pct(p.returns / done) : '<span class="muted">–</span>'}</td></tr>`;
            }).join('') || '<tr><td colspan="7" class="empty sm">Chưa có dữ liệu</td></tr>';
          })()}</tbody></table></div>
        <p class="hint">DT / QC: mỗi 1đ quảng cáo mang về bao nhiêu đồng doanh thu. Từ 3 lần trở lên là tốt, dưới 1,5 lần là đang lỗ quảng cáo.</p>
      </div>
      <div class="panel">
        <div class="panel-h"><h2>Từ doanh thu đến lãi</h2></div>
        ${Charts.waterfall([
          { label: 'Doanh thu', value: r.revenue, color: C.revenue },
          { label: 'Giá vốn hàng', value: -r.cogs, color: C.cost },
          { label: 'Phí ship', value: -r.ship, color: C.cost },
          { label: 'Quảng cáo', value: -r.ads, color: C.ads },
          ...(otherNet ? [{ label: otherNet > 0 ? 'Chi khác' : 'Thu khác', value: -otherNet, color: C.cost }] : []),
          { label: r.profit < 0 ? 'Lỗ ước tính' : 'Lãi ước tính', value: r.profit, color: r.profit < 0 ? C.loss : C.profit, total: true },
        ])}
        <p class="hint">Nhập hàng (${money(r.import)}) không trừ vào lãi vì đã tính qua giá vốn từng hộp.</p>
      </div>
    </section>

    <section class="grid g-1-1">
      ${Object.keys(r.by_return_reason || {}).length ? `<div class="panel">
        <div class="panel-h"><h2>Lý do hoàn</h2><span class="panel-note">${num(r.by_status.hoan || 0)} đơn hoàn</span></div>
        ${Charts.hbars(Object.entries(r.by_return_reason).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ label: k, value: v })), { fmt: (v) => num(v) + ' đơn' })}
      </div>` : ''}
      <div class="panel">
        <div class="panel-h"><h2>Tỉnh/thành mua nhiều</h2><span class="panel-note">Theo số đơn</span></div>
        ${Charts.hbars(r.by_province.map((p) => ({ label: p.province, value: p.orders, sub: p.returns ? `${p.returns} hoàn` : '' })), { fmt: (v) => num(v) + ' đơn' })}
      </div>
      <div class="panel">
        <div class="panel-h"><h2>Số hộp mỗi đơn</h2><span class="panel-note">${qtyTotal ? `${pct(multi)} đơn mua từ 2 hộp` : ''}</span></div>
        <div class="chart" id="cQty"></div>
      </div>
    </section>`;
  rp.bind(root);

  Charts.line($('#cTrend', root), {
    labels, titles, height: 280, valueFmt: money,
    series: [
      { name: 'Doanh thu', color: C.revenue, values: days.map((d) => d.revenue), area: true },
      { name: 'Chi quảng cáo', color: C.ads, values: days.map((d) => d.ads) },
      { name: 'Lãi ước tính', color: C.profit, values: days.map((d) => d.profit) },
    ],
  });
  Charts.bars($('#cOrders', root), { labels, titles, int: true, name: 'Số đơn', values: days.map((d) => d.orders), color: C.revenue, fmt: (v) => num(v), valueFmt: (v) => num(v) + ' đơn' });
  Charts.bars($('#cHours', root), {
    labels: r.by_hour.map((h) => h.hour + 'h'), titles: r.by_hour.map((h) => `${h.hour}h – ${h.hour + 1}h`), every: 3,
    name: 'Số đơn', values: r.by_hour.map((h) => h.orders), color: C.revenue, fmt: (v) => num(v), valueFmt: (v) => num(v) + ' đơn',
    mark: peakUnique ? peak.hour : null, int: true,
  });
  Charts.bars($('#cQty', root), {
    labels: r.by_qty.map((q) => q.qty + ' hộp'), int: true, name: 'Số đơn', values: r.by_qty.map((q) => q.orders), color: C.revenue,
    fmt: (v) => num(v), valueFmt: (v) => `${num(v)} đơn${qtyTotal ? ` (${pct(v / qtyTotal)})` : ''}`, height: 200,
  });
};

// ================================================================ ĐƠN HÀNG
const ordState = { range: null, q: '', status: '', page: '', kho: '', dup: false, selected: new Set() };
VIEWS.orders = async (root) => {
  ordState.range ||= makeRange('d7');
  // link từ Tổng quan: #/orders?st=moi → mở sẵn tab đó
  const hq = new URLSearchParams(location.hash.split('?')[1] || '');
  if (hq.has('st')) { ordState.status = hq.get('st'); history.replaceState(null, '', '#/orders'); }
  const sw = supplierSwitch(() => load());
  const rp = rangePicker(ordState.range, () => load());
  root.innerHTML = `
    <div class="toolbar">
      <h1>Đơn hàng</h1><span class="spacer"></span>
      ${hasWh() ? sw.html : ''}
      <button class="btn" id="newOrder">+ Tạo đơn</button>
    </div>
    <div class="toolbar">
      <input class="grow" id="q" placeholder="Tìm mã đơn, tên, SĐT, địa chỉ, mã vận đơn…" value="${esc(ordState.q)}">
      ${rp.html}
      <select id="pg">${pageOptions(ordState.page)}</select>
      ${hasWh() ? `<select id="wh">${whOptions(ordState.kho, { all: true })}</select>` : ''}
      <label class="nowrap"><input type="checkbox" id="dup" ${ordState.dup ? 'checked' : ''}> Chỉ đơn trùng</label>
    </div>
    <div class="otabs" id="otabs" role="tablist"></div>
    <div class="actbar" id="actbar"><div id="sum" class="actbar-sum"></div><div id="bulk" class="actbar-acts"></div></div>
    <div class="table-wrap" id="tbl"><div class="loading">Đang tải…</div></div>`;
  rp.bind(root);
  sw.bind(root);

  let t;
  $('#q').addEventListener('input', (e) => { ordState.q = e.target.value; clearTimeout(t); t = setTimeout(load, 300); });
  // tab trạng thái (gộp trang Kho gửi hàng cũ): Chờ gửi xem mọi ngày, các tab khác theo khoảng ngày
  $('#otabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-st]');
    if (!b || b.dataset.st === ordState.status) return;
    ordState.status = b.dataset.st;
    ordState.selected.clear();
    load();
  });
  $('#pg').addEventListener('change', (e) => { ordState.page = e.target.value; load(); });
  $('#dup').addEventListener('change', (e) => { ordState.dup = e.target.checked; load(); });
  $('#wh')?.addEventListener('change', (e) => { ordState.kho = e.target.value; load(); });
  $('#newOrder').addEventListener('click', () => orderForm(null, load));

  let rows = [];
  async function load() {
    const p = new URLSearchParams();
    // tìm kiếm thì bỏ qua khoảng ngày để tìm được đơn cũ
    if (!ordState.q) { p.set('from', ordState.range.from); p.set('to', ordState.range.to); }
    if (ordState.q) p.set('q', ordState.q);
    if (ordState.status === 'cod') p.set('cod', 'pending');
    else if (ordState.status) p.set('status', ordState.status);
    if (ordState.page) p.set('page', ordState.page);
    if (ordState.dup) p.set('dup', '1');
    if (ordState.kho && hasWh()) p.set('kho', ordState.kho);
    p.set('counts', '1');
    p.set('all_dates_for', 'moi');
    const r = await api('GET', '/api/orders?' + p);
    rows = r.orders;
    ordState.selected = new Set([...ordState.selected].filter((id) => rows.some((o) => o.id === id)));
    const allDays = ordState.q || ordState.status === 'moi';
    $('#sum').textContent = `${r.count} đơn · ${num(r.qty)} hộp · ${money(r.total)}` + (allDays ? ' (mọi ngày)' : '') + (r.count > rows.length ? ` — đang hiện ${rows.length} đơn mới nhất` : '');
    drawTabs(r.by_status || {});
    render();
  }

  // Tab trạng thái. "Đã gửi" và "COD chờ về" chỉ hiện khi có đơn (luồng "Coi như xong" ít dùng tới)
  function drawTabs(c) {
    const TABS = [['', 'Tất cả'], ['moi', 'Chờ gửi'], ['da_gui', 'Đã gửi'], ['da_giao', 'Đã giao'], ['hoan', 'Hoàn'], ['huy', 'Hủy'], ['cod', 'COD chờ về']];
    $('#otabs').innerHTML = TABS
      .filter(([k]) => !['da_gui', 'cod'].includes(k) || c[k] || ordState.status === k)
      .map(([k, l]) => `<button class="otab ${ordState.status === k ? 'on' : ''} ${k ? 'st-' + k : ''}" data-st="${k}" role="tab">${l}${k && c[k] != null ? `<span class="n">${num(c[k] || 0)}</span>` : k ? '<span class="n">0</span>' : ''}</button>`).join('');
  }

  // nút nhanh trên từng dòng: Đã gửi → Đã giao / Bị hoàn; Đã giao → Bị hoàn
  async function quick(o, st, btn) {
    const body = { status: st };
    let ret = null;
    if (st === 'hoan') {
      ret = await askReturn(o);
      if (!ret) return;
      body.return_reason = ret.return_reason;
    }
    btn.disabled = true;
    const before = o.status;
    try {
      await api('PATCH', '/api/orders/' + o.id, body);
      if (ret?.red) await addToRedBook(o, ret.return_reason).catch(fail);
      await load();
      toast(`Đơn của ${o.name || o.phone}: ${S.statuses[st]}`, false, {
        label: 'Hoàn tác',
        run: async () => { try { await api('PATCH', '/api/orders/' + o.id, { status: before }); await load(); toast('Đã hoàn tác'); } catch (err) { fail(err); } },
      });
    } catch (err) { fail(err); btn.disabled = false; }
  }

  function render() {
    if (!rows.length) { $('#tbl').innerHTML = '<div class="empty">Không có đơn nào</div>'; renderBulk(); return; }
    const all = rows.every((o) => ordState.selected.has(o.id));
    $('#tbl').innerHTML = `<table><thead><tr>
      <th><input type="checkbox" id="selAll" ${all ? 'checked' : ''}></th><th>Mã / Giờ</th><th>Khách</th><th>Địa chỉ</th>
      <th class="right">SL</th><th class="right">Tiền</th><th>Page</th><th>Trạng thái</th>${hasWh() ? '<th>Kho</th>' : ''}<th>Vận đơn</th><th></th></tr></thead><tbody>
      ${rows.map((o) => `<tr class="click ${o.dup_codes ? 'is-dup' : ''} ${o.status === 'huy' ? 'is-huy' : ''}" data-id="${o.id}">
        <td><input type="checkbox" data-sel="${o.id}" ${ordState.selected.has(o.id) ? 'checked' : ''}></td>
        <td class="nowrap"><b class="mono">${esc(o.code)}</b><div class="cell-sub">${dt(o.created_at)}</div></td>
        <td>${esc(o.name)} ${o.cflag === 'bom' ? flagBadge('bom') : ''}<div class="cell-sub mono">${esc(o.phone)}</div></td>
        <td class="addr">${esc(o.address)}${o.note ? `<div class="cell-sub">📝 ${esc(o.note)}</div>` : ''}</td>
        <td class="right">${o.qty}</td>
        <td class="right nowrap">${money(o.total)}${o.cod_received ? '<div><span class="badge b-cod">COD về</span></div>' : ''}</td>
        <td class="small">${o.page === 'Website' ? '<span class="badge b-web">🌐 Website</span>' : esc(o.page)}</td>
        <td>${badge(o.status)}${o.return_reason ? `<div class="cell-sub">${esc(o.return_reason)}</div>` : ''}${o.dup_codes ? `<div><span class="badge b-dup" title="Trùng: ${esc(o.dup_codes)}">Trùng đơn</span></div>` : ''}${o.zalo_sent_at ? `<div><span class="badge b-zalo" title="Gửi Zalo lúc ${esc(dt(o.zalo_sent_at))}">Đã báo Zalo</span></div>` : ''}</td>
        ${hasWh() ? `<td>${whBadge(o.kho_id)}</td>` : ''}
        <td class="small mono">${esc(o.tracking_code)}</td>
        <td class="right nowrap">${o.status === 'da_gui' ? `<button class="btn sm sec" data-qa="da_giao">Đã giao</button> ` : ''}${o.status === 'da_gui' || o.status === 'da_giao' ? '<button class="btn sm danger" data-qa="hoan" title="Khách không nhận, hàng hoàn về">Bị hoàn</button>' : ''}</td></tr>`).join('')}
      </tbody></table>`;
    $('#selAll').addEventListener('change', (e) => {
      rows.forEach((o) => (e.target.checked ? ordState.selected.add(o.id) : ordState.selected.delete(o.id)));
      render();
    });
    $('#tbl tbody').addEventListener('click', (e) => {
      const qa = e.target.closest('[data-qa]');
      if (qa) {
        const o = rows.find((x) => x.id === Number(qa.closest('tr').dataset.id));
        if (o) quick(o, qa.dataset.qa, qa);
        return;
      }
      const cb = e.target.closest('[data-sel]');
      if (cb) {
        const id = Number(cb.dataset.sel);
        cb.checked ? ordState.selected.add(id) : ordState.selected.delete(id);
        renderBulk();
        return;
      }
      const tr = e.target.closest('tr[data-id]');
      if (tr) openOrder(Number(tr.dataset.id), load);
    });
    renderBulk();
  }

  function renderBulk() {
    const n = ordState.selected.size;
    // thanh luôn nằm sẵn, cao cố định: chọn / bỏ chọn chỉ đổi nội dung, bảng bên dưới không bị nhảy
    $('#actbar').classList.toggle('on', !!n);
    if (!n) { $('#bulk').innerHTML = '<span class="actbar-hint">Tick ô vuông đầu dòng để chọn đơn: gửi Zalo kho, chép, đổi trạng thái…</span>'; return; }
    const sel = rows.filter((o) => ordState.selected.has(o.id));
    $('#bulk').innerHTML = `
      <span class="actbar-n">Đã chọn ${n} đơn<span class="actbar-meta"> · ${num(sel.reduce((s, o) => s + (Number(o.qty) || 0), 0))} hộp · ${money(sel.reduce((s, o) => s + (Number(o.total) || 0), 0))}</span></span>
      <span class="actbar-sep"></span>
      <button class="btn sm" id="bZalo" title="Mỗi đơn 1 tin vào nhóm Zalo của kho (Cài đặt → Chép & gửi Zalo)">Gửi Zalo kho</button>
      <button class="btn sm sec" id="bZcopy" title="Chép đơn 1 → dán vào Zalo, gửi → quay lại web là đơn tiếp theo đã được chép sẵn">Chép lần lượt</button>
      <button class="btn sm sec" id="bCopy" title="Chép tất cả đơn đã chọn thành 1 đoạn">Chép</button>
      <select id="bSt"><option value="">Đổi trạng thái…</option>${Object.entries(S.statuses).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
      ${hasWh() ? `<select id="bWh"><option value="-">Chia cho kho…</option>${whOptions('-', { noneLabel: 'Bỏ chia (chưa kho nào)' })}</select>` : ''}
      <button class="btn sm sec" id="bCod">COD đã về</button>
      <span class="spacer"></span><button class="btn sm sec" id="bClear" title="Bỏ chọn tất cả">✕ Bỏ chọn</button>`;
    const ids = [...ordState.selected];
    $('#bSt').addEventListener('change', async (e) => {
      if (!e.target.value) return;
      const body = { ids, status: e.target.value };
      if (body.status === 'hoan') {
        const a = await askReturn(null, { count: ids.length });
        if (!a) { e.target.value = ''; return; }
        body.return_reason = a.return_reason;
      }
      const r = await api('POST', '/api/orders/bulk', body).catch(fail);
      if (r) { toast(`Đã cập nhật ${r.updated} đơn`); ordState.selected.clear(); load(); }
    });
    $('#bWh')?.addEventListener('change', async (e) => {
      if (e.target.value === '-') return;
      const r = await api('POST', '/api/orders/bulk', { ids, kho_id: e.target.value }).catch(fail);
      if (r) { toast(`Đã chuyển ${r.updated} đơn cho ${whName(Number(e.target.value))}`); ordState.selected.clear(); load(); }
    });
    $('#bCod').addEventListener('click', async () => {
      const r = await api('POST', '/api/orders/bulk', { ids, cod_received: true }).catch(fail);
      if (r) { toast(`Đã đánh dấu COD ${r.updated} đơn`); ordState.selected.clear(); load(); }
    });
    $('#bCopy').addEventListener('click', (e) => copyText(ordersText(rows.filter((o) => ordState.selected.has(o.id))), e.currentTarget));
    const picked = () => rows.filter((o) => ordState.selected.has(o.id));
    const after = () => { ordState.selected.clear(); load(); };
    $('#bZalo').addEventListener('click', () => zaloSend(picked(), after));
    $('#bZcopy').addEventListener('click', () => zaloCopy(picked(), after));
    $('#bClear').addEventListener('click', () => { ordState.selected.clear(); render(); });
  }

  await load();
};

// nội dung khi bấm "Chép" một đơn: tên, SĐT, địa chỉ, số hộp, tổng tiền, ngăn cách theo Cài đặt
const SEPS = { pipe: ' | ', dash: ' - ', semi: '; ', tab: '\t', newline: '\n' };
// SĐT trong tin gửi Zalo: tách nhóm để Zalo không tự kèm danh thiếp (giống zaloPhone() ở server/src/orders.js)
function zaloPhone(phone, fmt) {
  const p = String(phone || '');
  const j = { space: ' ', dot: '.', zw: '​' }[fmt]; // zw: ký tự ẩn, nhìn vẫn liền
  if (!/^\d{10}$/.test(p) || !j) return p;
  return [p.slice(0, 4), p.slice(4, 7), p.slice(7)].join(j);
}
/** zalo: true = tin gửi Zalo (Gửi Zalo kho, Chép lần lượt) → SĐT theo Cài đặt "SĐT trong tin Zalo". */
function orderLine(o, settings = S.settings, { zalo = false } = {}) {
  const sep = SEPS[settings.copy_sep] ?? SEPS.pipe;
  const lab = Number(settings.copy_labels) === 1;
  return [['Tên', o.name], ['SĐT', zalo ? zaloPhone(o.phone, settings.zalo_phone_format) : o.phone], ['Địa chỉ', o.address], ['SL', `${o.qty || '?'} hộp`], ['Tổng tiền', money(o.total)]]
    .map(([k, v]) => (lab ? `${k}: ${v}` : v)).join(sep);
}
function ordersText(list, settings = S.settings) {
  const key = SEPS[settings.copy_sep] ? settings.copy_sep : 'pipe';
  const qty = list.reduce((s, o) => s + (Number(o.qty) || 0), 0);
  const tot = list.reduce((s, o) => s + (Number(o.total) || 0), 0);
  const body = key === 'newline'
    ? list.map((o, i) => `${i + 1})\n${orderLine(o, settings)}`).join('\n\n')
    : list.map((o, i) => `${i + 1}${key === 'tab' ? '\t' : '. '}${orderLine(o, settings)}`).join('\n');
  return `${body}\n\nTổng: ${list.length} đơn · ${qty} hộp · ${money(tot)}`;
}

// ---------------------------------------------------------------- form tạo / sửa đơn
function orderFields(o = {}) {
  return `
    <label>Tên khách<input name="name" value="${esc(o.name)}"></label>
    <label>SĐT<input name="phone" value="${esc(o.phone)}" inputmode="numeric" required></label>
    <label class="full">Địa chỉ<textarea name="address" rows="2" required>${esc(o.address)}</textarea></label>
    <label class="full">Sản phẩm<input name="product" value="${esc(o.product ?? S.settings.default_product)}"></label>
    <label>Số lượng (hộp)<input name="qty" value="${o.qty ?? ''}" inputmode="numeric"></label>
    <label>Tổng tiền thu (COD)<input name="total" value="${o.total ? num(o.total) : ''}" inputmode="numeric"></label>
    <label>Page<input name="page" value="${esc(o.page)}" list="pagesList"><datalist id="pagesList">${S.pages.map((p) => `<option value="${esc(p)}">`).join('')}</datalist></label>
    <label>Ghi chú<input name="note" value="${esc(o.note)}"></label>`;
}

// danh sách xã/huyện/tỉnh cho bộ đọc địa chỉ — nạp khi cần lần đầu
let addrReady = null;
const loadAddr = () => (addrReady ||= fetch('/vn-admin.json').then((r) => r.json()).then((d) => VnAddr.load(d)).catch(() => { addrReady = null; }));

// bảng giá theo số hộp (Cài đặt) → giá của 1 số lượng, hoặc 0 nếu không có trong bảng
function priceFor(qty) {
  const n = parseInt(String(qty || '').replace(/\D/g, ''), 10);
  if (!n) return 0;
  for (const line of String(S.settings.price_table || '').split(/[\n;]+/)) {
    const m = line.match(/^\s*(\d{1,3})\s*(?:hộp|hop|h)?\s*[=:\-–→>]*\s*(.+)$/i);
    if (m && Number(m[1]) === n) return OrderParser.parseMoney(m[2]) || 0;
  }
  return 0;
}

function orderForm(prefill, onDone) {
  const m = modal('Tạo đơn mới', `
    <label class="small muted" style="font-weight:600">Dán tin nhắn chốt đơn (tự điền các ô bên dưới)</label>
    <textarea id="paste" rows="4" placeholder="Dán tin nhắn xác nhận đơn vào đây…" style="margin:4px 0 12px"></textarea>
    <div id="hintBox"></div>
    <div id="dupBox"></div>
    <form class="form" id="f">${orderFields(prefill || {})}</form>
    <div class="actions"><button class="btn sec" data-close>Hủy</button><button class="btn" id="save">Lưu đơn</button></div>`);
  const f = $('#f', m.el);
  const set = (k, v) => { if (v !== '' && v != null && v !== 0) f.elements[k].value = v; };
  $('#paste', m.el).addEventListener('input', async (e) => {
    await loadAddr();
    const p = OrderParser.parse(e.target.value);
    set('name', p.name); set('phone', p.phone); set('address', p.address); set('product', p.product);
    set('qty', p.qty); set('total', p.total ? num(p.total) : ''); set('note', p.note);
    if (!p.total) autoTotal(); // tin nhắn đã ghi tổng tiền thì giữ nguyên
    const h = p.hints || { warnings: [], missing: [] };
    const L = { name: 'tên', phone: 'SĐT', address: 'địa chỉ', detail: 'số nhà / thôn', ward: 'xã / phường', qty: 'số lượng', total: 'tổng tiền' };
    const miss = h.missing.map((x) => L[x]).filter(Boolean);
    $('#hintBox', m.el).innerHTML = e.target.value.trim() && (miss.length || h.warnings.length)
      ? `<div class="warn soft">${miss.length ? `<b>Thiếu: ${esc(miss.join(', '))}</b>` : '<b>Kiểm tra lại</b>'}${h.warnings.map((w) => `<div>• ${esc(w)}</div>`).join('')}</div>` : '';
    checkDup();
  });
  async function checkDup() {
    const phone = OrderParser.normalizePhone(f.elements.phone.value);
    const box = $('#dupBox', m.el);
    if (phone.length !== 10) { box.innerHTML = ''; return; }
    const r = await api('GET', '/api/orders/check?phone=' + phone).catch(() => null);
    if (!r) return;
    let html = '';
    if (r.customer?.flag === 'bom') html += `<div class="warn">🚫 <b>SĐT này nằm trong SỔ ĐỎ</b> (từng phá / bom hàng). ${esc(r.customer.note)}</div>`;
    if (r.matches.length) html += `<div class="warn"><b>⚠️ SĐT này đã đặt trong ${S.settings.dup_days} ngày qua:</b>${r.matches.map((d) => `<div>${esc(d.code)} · ${dt(d.created_at)} · ${d.qty} hộp · ${money(d.total)} · ${esc(S.statuses[d.status])}</div>`).join('')}</div>`;
    box.innerHTML = html;
    $('#save', m.el).textContent = r.matches.length ? 'Vẫn lưu (đơn trùng)' : 'Lưu đơn';
  }
  f.elements.phone.addEventListener('change', checkDup);
  // tổng tiền tự theo bảng giá (Cài đặt → Giá theo số hộp) khi đổi số lượng, trừ khi đã tự gõ tổng tiền
  let totalTyped = false;
  let autoFilled = false; // tổng tiền hiện tại do bảng giá điền
  f.elements.total.addEventListener('input', () => { totalTyped = true; });
  function autoTotal() {
    if (totalTyped) return;
    const price = priceFor(f.elements.qty.value);
    if (price) { f.elements.total.value = num(price); autoFilled = true; }
    else if (autoFilled) { f.elements.total.value = ''; autoFilled = false; } // số hộp ngoài bảng giá: xóa giá cũ để tự điền
  }
  f.elements.qty.addEventListener('input', autoTotal);
  $('#save', m.el).addEventListener('click', async () => {
    const d = formData(f);
    d.total = OrderParser.parseMoney(d.total);
    try {
      const r = await api('POST', '/api/orders', d);
      toast(`Đã lưu ${r.order.code}`);
      m.close();
      refreshPages();
      onDone && onDone();
    } catch (e) { fail(e); }
  });
  $('#paste', m.el).focus();
}

// ---------------------------------------------------------------- chi tiết đơn
async function openOrder(id, onDone) {
  const r = await api('GET', '/api/orders/' + id).catch(fail);
  if (!r) return;
  const o = r.order;
  const admin = S.user.role === 'admin';
  const stOpts = Object.entries(S.statuses).filter(([k]) => admin || k !== 'huy')
    .map(([k, v]) => `<option value="${k}" ${o.status === k ? 'selected' : ''}>${v}</option>`).join('');
  const m = modal(`Đơn ${o.code}`, `
    ${r.customer?.flag === 'bom' ? `<div class="warn">🚫 <b>SĐT này nằm trong SỔ ĐỎ</b> (từng phá / bom hàng). ${esc(r.customer.note)}</div>` : ''}
    ${o.dup_codes ? `<div class="warn">⚠️ Trùng với: ${esc(o.dup_codes)}</div>` : ''}
    <div class="cols">
      <div>
        <form class="form" id="f">
          ${admin ? orderFields(o) : `<div class="full"><b>${esc(o.name)}</b> · ${esc(o.phone)}<div>${esc(o.address)}</div><div>${o.qty} hộp · ${money(o.total)}</div></div>`}
          <label>Trạng thái<select name="status">${stOpts}</select></label>
          <label id="rrBox" ${o.status === 'hoan' ? '' : 'hidden'}>Lý do hoàn<input name="return_reason" list="rrList" value="${esc(o.return_reason)}" placeholder="Chọn hoặc gõ lý do"><datalist id="rrList">${returnReasons().map((x) => `<option value="${esc(x)}">`).join('')}</datalist></label>
          ${admin && S.khos.length ? `<label>Kho gửi đơn này<select name="kho_id">${whOptions(o.kho_id || '')}</select></label>` : ''}
          <label>Mã vận đơn<input name="tracking_code" value="${esc(o.tracking_code)}"></label>
          <label>Phí ship<input name="ship_fee" value="${o.ship_fee ? num(o.ship_fee) : ''}" inputmode="numeric"></label>
          <label>Ghi chú kho<input name="kho_note" value="${esc(o.kho_note)}"></label>
          ${admin ? `<label class="check full"><input type="checkbox" name="cod_received" ${o.cod_received ? 'checked' : ''}> COD đã về${o.cod_at ? ` <span class="muted small">(${dt(o.cod_at)})</span>` : ''}</label>` : ''}
        </form>
        <div class="actions">
          ${admin ? '<button class="btn danger" id="del">Xóa đơn</button><span class="spacer"></span>' : ''}
          <button class="btn sec" id="copy">Chép</button>
          ${o.link ? `<a class="btn sec" href="${esc(o.link)}" target="_blank" rel="noopener">💬 Mở chat</a>` : ''}
          <button class="btn" id="save">Lưu</button>
        </div>
      </div>
      <div>
        <h2>Lịch sử đơn</h2>
        <ul class="timeline">${r.events.map((e) => `<li><span class="muted small">${dt(e.at)} · ${esc(e.user)}</span><br>${esc(e.action)}</li>`).join('')}</ul>
        ${admin ? `<h2 style="margin-top:14px">Đơn khác của khách (${r.history.length})</h2>` : ''}
        <ul class="timeline" ${admin ? '' : 'hidden'}>${r.history.map((h) => `<li><a href="#" data-open="${h.id}">${esc(h.code)}</a> · ${dt(h.created_at)} · ${h.qty} hộp · ${money(h.total)} ${badge(h.status)}</li>`).join('') || '<li class="muted">Chưa có</li>'}</ul>
      </div>
    </div>`, { wide: true });

  $('[name=status]', m.el).addEventListener('change', (e) => { $('#rrBox', m.el).hidden = e.target.value !== 'hoan'; });
  $('#save', m.el).addEventListener('click', async () => {
    const d = formData($('#f', m.el));
    d.ship_fee = OrderParser.parseMoney(d.ship_fee);
    if ('total' in d) d.total = OrderParser.parseMoney(d.total);
    let red = false;
    if (d.status === 'hoan' && o.status !== 'hoan' && !d.return_reason.trim()) {
      const a = await askReturn(o);
      if (!a) return;
      d.return_reason = a.return_reason;
      red = a.red;
    }
    try {
      await api('PATCH', '/api/orders/' + id, d);
      if (red) await addToRedBook(o, d.return_reason);
      toast('Đã lưu');
      m.close();
      onDone && onDone();
    } catch (e) { fail(e); }
  });
  $('#copy', m.el).addEventListener('click', (e) => copyText(orderLine(o), e.currentTarget));
  $('#del', m.el)?.addEventListener('click', async () => {
    if (!confirm(`Xóa hẳn đơn ${o.code}? Không khôi phục được. (Nên dùng trạng thái "Hủy" thay vì xóa)`)) return;
    try { await api('DELETE', '/api/orders/' + id); toast('Đã xóa'); m.close(); onDone && onDone(); } catch (e) { fail(e); }
  });
  $$('[data-open]', m.el).forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); m.close(); openOrder(Number(a.dataset.open), onDone); }));
}

// ================================================================ KHO
const khoState = { tab: 'moi', open: new Set(), sup: '' };
VIEWS.kho = async (root) => {
  const TABS = { moi: 'Chờ gửi', da_gui: 'Đã gửi', xong: 'Giao / Hoàn' };
  root.innerHTML = `
    <div class="page-head no-print">
      <div><h1>${S.user.role === 'admin' ? 'Kho gửi hàng' : 'Gửi hàng'}</h1><p class="page-sub" id="ksum"></p></div>
      <div class="kho-actions">
        <button class="btn sec sm" id="copyAll">Chép tất cả</button>
        <button class="btn sec sm" id="print">In danh sách</button>
        <button class="btn sec sm icon-only" id="reload" title="Tải lại" aria-label="Tải lại"><svg viewBox="0 0 24 24"><path d="M20 11a8 8 0 10-2.3 5.7M20 4v7h-7"/></svg></button>
      </div>
    </div>
    <div class="kho-bar no-print">
      <div class="tabs" id="tabs"></div>
      ${hasWh() ? `<select id="kwh" aria-label="Lọc theo kho">${whOptions(khoState.sup, { all: true })}</select>` : ''}
      <div class="search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
        <input id="kq" type="search" placeholder="Tìm tên, SĐT, mã đơn…" aria-label="Tìm đơn"></div>
    </div>
    <div class="klist" id="list"><div class="loading">Đang tải…</div></div>`;
  let lists = {};

  async function load() {
    const since = addDays(S.today, -14);
    const w = hasWh() && khoState.sup ? `&kho=${khoState.sup}` : '';
    const [a, b, c] = await Promise.all([
      api('GET', `/api/orders?status=moi&sort=asc&limit=1000${w}`),
      api('GET', `/api/orders?status=da_gui&from=${since}&limit=500${w}`),
      // 30 ngày: hàng hoàn thường về sau 1–2 tuần, cần tìm lại đơn Đã giao để bấm "Bị hoàn"
      api('GET', `/api/orders?status=da_giao,hoan&from=${addDays(S.today, -30)}&limit=1000${w}`),
    ]);
    lists = { moi: a.orders, da_gui: b.orders, xong: c.orders };
    render();
  }

  function visible() {
    const q = $('#kq').value.trim().toLowerCase();
    return (lists[khoState.tab] || []).filter((o) => !q || [o.code, o.name, o.phone, o.address, o.tracking_code].join(' ').toLowerCase().includes(q));
  }

  function render() {
    $('#tabs').innerHTML = Object.entries(TABS).map(([k, v]) =>
      `<button class="tab ${khoState.tab === k ? 'on' : ''}" data-tab="${k}">${v}<span class="n">${lists[k]?.length ?? 0}</span></button>`).join('');
    const rows = visible();
    const qty = rows.reduce((s, o) => s + (Number(o.qty) || 0), 0);
    const tot = rows.reduce((s, o) => s + (Number(o.total) || 0), 0);
    $('#ksum').textContent = (rows.length ? `${rows.length} đơn · ${num(qty)} hộp · ${money(tot)}` : 'Không có đơn');
    const q = $('#kq').value.trim();
    $('#list').innerHTML = rows.length
      ? `<div class="krow khead" aria-hidden="true"><div class="krow-main"><span class="k-no">#</span><span>Khách</span><span>Địa chỉ</span><span class="right">SL</span><span class="right">Tổng tiền</span><span>Trạng thái</span><span></span></div><div class="k-acts"></div></div>
         ${rows.map((o, i) => row(o, i + 1)).join('')}`
      : `<div class="empty">${q ? 'Không tìm thấy đơn phù hợp.' : khoState.tab === 'moi' ? 'Đã gửi hết. Đơn mới sẽ tự hiện ở đây.' : 'Chưa có đơn nào ở mục này.'}</div>`;
  }

  function row(o, no) {
    const open = khoState.open.has(o.id);
    const C = (v, label) => `<button class="chip" data-copy="${esc(v)}">${label}</button>`;
    const when = o.status === 'da_gui' ? o.shipped_at : (o.status === 'da_giao' || o.status === 'hoan') ? o.done_at : null;
    const whenLbl = { da_gui: 'Gửi lúc', da_giao: 'Giao lúc', hoan: 'Hoàn lúc' }[o.status];
    const primary = o.status === 'moi'
      ? `<button class="btn sm k-go" data-act="da_gui">Đã gửi</button>`
      : o.status === 'da_gui' ? `<button class="btn sm sec k-go" data-act="da_giao">Đã giao</button>`
      : o.status === 'da_giao' ? `<button class="btn sm danger k-go" data-act="hoan" title="Khách không nhận, hàng hoàn về">Bị hoàn</button>` : '';
    const shipFields = o.status === 'moi' || o.status === 'da_gui'
      ? `<div class="k-ship">
          <label>Mã vận đơn<input placeholder="VD: VTP123456789" data-f="tracking_code" value="${esc(o.tracking_code)}" autocomplete="off"></label>
          <label>Phí ship<input placeholder="VD: 32k" data-f="ship_fee" inputmode="numeric" value="${o.ship_fee ? num(o.ship_fee) : ''}"></label>
          <button class="btn sec" data-save>Lưu</button>
          ${o.status === 'da_gui' ? '<button class="btn danger" data-act="hoan">Bị hoàn</button>' : ''}
        </div>` : '';
    return `<div class="krow${open ? ' open' : ''}${o.dup_codes ? ' dup' : ''}" data-id="${o.id}">
      <button class="krow-main" data-toggle aria-expanded="${open}" aria-label="Đơn ${no}: ${esc(o.name)}, bấm để xem thêm">
        <span class="k-no">${no}</span>
        <span class="k-who"><b class="k-name">${esc(o.name) || '(chưa có tên)'}</b><span class="k-phone">${esc(o.phone)}</span></span>
        <span class="k-addr">${esc(o.address)}</span>
        <span class="k-qty"><b>${o.qty || '?'}</b> hộp</span>
        <span class="k-total">${money(o.total)}</span>
        <span class="k-st">${badge(o.status)}${o.return_reason ? `<span class="k-when">${esc(o.return_reason)}</span>` : ''}${o.cflag === 'bom' ? flagBadge('bom') : ''}${o.dup_codes ? `<span class="badge b-dup" title="Trùng: ${esc(o.dup_codes)}">Trùng đơn</span>` : ''}${when ? `<span class="k-when">${whenLbl} ${dt(when)}</span>` : ''}${hasWh() && !khoState.sup ? whBadge(o.kho_id) : ''}</span>
        <span class="chev" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg></span>
      </button>
      <div class="k-acts no-print">
        <button class="btn sec sm" data-copyall="${o.id}" title="Chép tên, SĐT, địa chỉ, số hộp, tổng tiền">Chép</button>
        ${primary}
      </div>
      <div class="k-detail">
        <div class="k-meta"><span>Mã đơn <b>${esc(o.code)}</b></span><span>Tạo lúc ${dt(o.created_at)}</span>${o.shipped_at ? `<span>Gửi lúc <b>${dt(o.shipped_at)}</b></span>` : ''}<span>${esc(o.product)}</span></div>
        ${o.note ? `<div class="note">Khách dặn: ${esc(o.note)}</div>` : ''}
        ${o.kho_note ? `<div class="note">Ghi chú kho: ${esc(o.kho_note)}</div>` : ''}
        ${o.tracking_code && o.status !== 'moi' && o.status !== 'da_gui' ? `<div class="k-track">Vận đơn <b>${esc(o.tracking_code)}</b>${o.ship_fee ? ` · ship ${money(o.ship_fee)}` : ''} ${C(o.tracking_code, 'Chép mã')}</div>` : ''}
        <div class="k-chips no-print"><span class="muted small">Chép từng mục:</span>${C(o.name, 'Tên')}${C(o.phone, 'SĐT')}${C(o.address, 'Địa chỉ')}${C(o.qty, 'Số hộp')}${C(o.total, 'Tổng tiền')}${o.tracking_code ? C(o.tracking_code, 'Mã vận đơn') : ''}<button class="chip ghost" data-detail="${o.id}">Xem chi tiết</button></div>
        ${shipFields}
      </div>
    </div>`;
  }

  async function setStatus(id, status, extra = {}) {
    await api('PATCH', '/api/orders/' + id, { status, ...extra });
  }

  root.addEventListener('click', async (e) => {
    const t = e.target.closest('button, a');
    if (!t || !root.contains(t)) return;
    if (t.dataset.tab) { khoState.tab = t.dataset.tab; render(); return; }
    if (t.dataset.copy != null) return copyText(t.dataset.copy, t);
    const all = [...lists.moi, ...lists.da_gui, ...lists.xong];
    if (t.dataset.copyall) { const o = all.find((x) => x.id === Number(t.dataset.copyall)); return copyText(orderLine(o), t); }
    if (t.dataset.detail) return openOrder(Number(t.dataset.detail), load);
    if (t.dataset.toggle != null) {
      const r = t.closest('.krow');
      const id = Number(r.dataset.id);
      const open = !khoState.open.has(id);
      if (open) khoState.open.add(id);
      else khoState.open.delete(id);
      r.classList.toggle('open', open);
      t.setAttribute('aria-expanded', open);
      return;
    }
    const r = t.closest('.krow');
    if (!r) return;
    const id = Number(r.dataset.id);
    const o = all.find((x) => x.id === id);
    const fields = {};
    for (const inp of $$('[data-f]', r)) fields[inp.dataset.f] = inp.dataset.f === 'ship_fee' ? OrderParser.parseMoney(inp.value) : inp.value.trim();

    if (t.dataset.save != null) {
      t.disabled = true;
      try { await api('PATCH', '/api/orders/' + id, fields); toast('Đã lưu mã vận đơn và phí ship'); await load(); } catch (err) { fail(err); t.disabled = false; }
      return;
    }
    if (t.dataset.act) {
      const st = t.dataset.act;
      let ret = null;
      if (st === 'hoan') {
        ret = await askReturn(o);
        if (!ret) return;
        fields.return_reason = ret.return_reason;
      }
      t.disabled = true;
      const before = o.status;
      try {
        await setStatus(id, st, fields);
        if (ret?.red) await addToRedBook(o, ret.return_reason).catch(fail);
        khoState.open.delete(id);
        await load();
        const who = o.name || o.phone;
        const msg = st === 'da_gui' ? `Đã gửi đơn của ${who} lúc ${new Date().toTimeString().slice(0, 5)}` : `Đơn của ${who}: ${S.statuses[st]}`;
        toast(msg, false, {
          label: 'Hoàn tác',
          run: async () => { try { await setStatus(id, before); await load(); toast('Đã hoàn tác'); } catch (err) { fail(err); } },
        });
      } catch (err) { fail(err); t.disabled = false; }
    }
  });
  $('#kq').addEventListener('input', render);
  $('#kwh')?.addEventListener('change', (e) => { khoState.sup = e.target.value; load().catch(fail); });
  $('#reload').addEventListener('click', () => load().then(() => toast('Đã tải lại')).catch(fail));
  $('#print').addEventListener('click', () => window.print());
  $('#copyAll').addEventListener('click', (e) => {
    const rows = visible();
    if (rows.length) copyText(ordersText(rows), e.currentTarget);
  });
  // tự làm mới mỗi 60 giây (khi không gõ dở)
  viewTimer = setInterval(() => {
    if (document.visibilityState === 'visible' && !$$('[data-f]').some((i) => i === document.activeElement)) load().catch(() => {});
  }, 60e3);
  await load();
};

// ================================================================ KHÁCH HÀNG
const cusState = { q: '', tab: 'all' };
VIEWS.customers = async (root) => {
  const TABS = { all: 'Tất cả', loyal: 'Khách quen', red: 'Sổ đỏ' };
  root.innerHTML = `
    <div class="toolbar page-title"><h1>Khách hàng</h1><span class="spacer"></span>
      <button class="btn danger sm" id="addRed">+ Thêm SĐT vào Sổ đỏ</button></div>
    <div class="tabs" id="ctabs">${Object.entries(TABS).map(([k, v]) => `<button class="tab ${cusState.tab === k ? 'on' : ''}" data-tab="${k}">${v}</button>`).join('')}</div>
    <div class="toolbar"><input class="grow" id="q" placeholder="Tìm tên, SĐT, địa chỉ…" value="${esc(cusState.q)}"></div>
    <p class="muted small" id="chint" style="margin:0 0 8px"></p>
    <div class="table-wrap" id="tbl"><div class="loading">Đang tải…</div></div>
    <div id="sus"></div>`;

  const HINT = {
    all: '',
    loyal: 'Khách có từ 2 đơn đã giao, mua nhiều nhất trước. "Chu kỳ" là số ngày trung bình giữa 2 lần mua; khách quá chu kỳ mà chưa đặt lại thì nên nhắn chăm sóc.',
    red: 'Số điện thoại từng tạo đơn ảo, cố tình phá hoặc bom hàng. Đặt đơn bằng SĐT này thì web và extension đều cảnh báo đỏ.',
  };
  const who = (c) => `<td>${esc(c.name) || '<span class="muted">(chưa có tên)</span>'} ${flagBadge(c.flag)}<div class="cell-sub mono">${esc(c.phone)}</div></td>`;

  function tableAll(list) {
    return `<table><thead><tr><th>Khách</th><th>Địa chỉ</th><th class="right">Số đơn</th><th class="right">Đã mua</th><th class="right">Hoàn</th><th>Lần cuối</th></tr></thead><tbody>
      ${list.map((c) => `<tr class="click" data-id="${c.id}">${who(c)}
        <td class="addr">${esc(c.address)}</td><td class="right">${c.orders}</td><td class="right">${money(c.spent)}</td>
        <td class="right">${c.returns || ''}</td><td class="small">${dt(c.last_order)}</td></tr>`).join('')}</tbody></table>`;
  }
  function tableLoyal(list) {
    return `<table><thead><tr><th>#</th><th>Khách</th><th class="right">Đơn đã giao</th><th class="right">Tổng hộp</th><th class="right">Tổng tiền</th><th class="right">Chu kỳ</th><th>Lần cuối đặt</th></tr></thead><tbody>
      ${list.map((c, i) => {
        const late = c.cycle_days && c.since_days > c.cycle_days * 1.3;
        return `<tr class="click" data-id="${c.id}"><td class="muted">${i + 1}</td>${who(c)}
        <td class="right"><b>${c.delivered}</b>${c.returns ? `<div class="cell-sub">${c.returns} hoàn</div>` : ''}</td>
        <td class="right">${num(c.boxes)}</td><td class="right nowrap">${money(c.spent)}</td>
        <td class="right nowrap">${c.cycle_days ? `${c.cycle_days} ngày` : '—'}</td>
        <td class="small">${dt(c.last_order)}<div class="cell-sub">${c.since_days} ngày trước${late ? ' · <b class="neg">quá chu kỳ</b>' : ''}</div></td></tr>`;
      }).join('')}</tbody></table>`;
  }
  function tableRed(list) {
    return `<table><thead><tr><th>Khách</th><th>Lý do</th><th class="right">Đơn</th><th class="right">Hoàn</th><th>Vào sổ đỏ</th></tr></thead><tbody>
      ${list.map((c) => `<tr class="click" data-id="${c.id}">${who(c)}
        <td class="small" style="white-space:pre-line">${esc(c.note) || '<span class="muted">—</span>'}</td>
        <td class="right">${c.orders}</td><td class="right">${c.returns || ''}</td>
        <td class="small">${dt(c.flagged_at)}</td></tr>`).join('')}</tbody></table>`;
  }

  async function load() {
    const tab = cusState.tab;
    const view = tab === 'all' ? '' : tab;
    const [r, sus] = await Promise.all([
      api('GET', `/api/customers?q=${encodeURIComponent(cusState.q)}&view=${view}`),
      tab === 'red' ? api('GET', '/api/customers/suspects') : null,
    ]);
    if (tab !== cusState.tab) return;
    $('#chint').textContent = HINT[tab];
    const empty = { all: 'Chưa có khách', loyal: 'Chưa có khách nào mua từ 2 lần trở lên', red: 'Sổ đỏ đang trống' }[tab];
    $('#tbl').innerHTML = r.customers.length
      ? (tab === 'loyal' ? tableLoyal : tab === 'red' ? tableRed : tableAll)(r.customers)
      : `<div class="empty">${empty}</div>`;
    $('#sus').innerHTML = sus && sus.customers.length ? `
      <h2 style="margin:18px 0 4px">Nghi vấn (${sus.customers.length})</h2>
      <p class="muted small" style="margin:0 0 8px">Chưa vào sổ đỏ nhưng có đơn hoàn vì "${esc(returnReasons()[0] || '')}", hoặc hoàn nhiều mà gần như không nhận đơn nào.</p>
      <div class="table-wrap"><table><thead><tr><th>Khách</th><th class="right">Đơn</th><th class="right">Đã nhận</th><th class="right">Hoàn</th><th>Lần cuối</th><th></th></tr></thead><tbody>
      ${sus.customers.map((c) => `<tr class="click" data-id="${c.id}">${who(c)}<td class="right">${c.orders}</td><td class="right">${c.delivered}</td>
        <td class="right"><b class="neg">${c.returns}</b>${c.fake_returns ? `<div class="cell-sub">${c.fake_returns} cố tình phá</div>` : ''}</td>
        <td class="small">${dt(c.last_order)}</td>
        <td class="right"><button class="btn danger sm" data-red="${c.id}">Vào sổ đỏ</button></td></tr>`).join('')}</tbody></table></div>` : '';
  }

  function addRedForm(prefill = {}) {
    const m = modal('Thêm vào Sổ đỏ', `
      <form class="form" id="rf">
        <label>Số điện thoại<input name="phone" inputmode="tel" value="${esc(prefill.phone || '')}" required></label>
        <label>Tên (nếu biết)<input name="name" value="${esc(prefill.name || '')}"></label>
        <label class="full">Lý do<input name="note" list="rrList2" placeholder="VD: tạo đơn ảo, đặt nhiều SĐT để phá"><datalist id="rrList2">${returnReasons().map((x) => `<option value="${esc(x)}">`).join('')}</datalist></label>
      </form>
      <div class="actions"><span class="spacer"></span><button class="btn danger" id="ok">Đưa vào Sổ đỏ</button></div>`);
    $('#ok', m.el).addEventListener('click', async () => {
      try {
        const r = await api('POST', '/api/customers/blacklist', formData($('#rf', m.el)));
        toast(`Đã đưa ${r.customer.phone} vào Sổ đỏ`);
        m.close();
        cusState.tab = 'red';
        route();
      } catch (e) { fail(e); }
    });
    $('[name=phone]', m.el).focus();
  }

  let t;
  $('#q').addEventListener('input', (e) => { cusState.q = e.target.value; clearTimeout(t); t = setTimeout(load, 300); });
  $('#ctabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]');
    if (!b) return;
    cusState.tab = b.dataset.tab;
    $$('#ctabs .tab').forEach((x) => x.classList.toggle('on', x === b));
    $('#tbl').innerHTML = '<div class="loading">Đang tải…</div>';
    $('#sus').innerHTML = '';
    load().catch(fail);
  });
  $('#addRed').addEventListener('click', () => addRedForm());
  root.addEventListener('click', async (e) => {
    const rb = e.target.closest('[data-red]');
    if (rb) {
      e.stopPropagation();
      const id = Number(rb.dataset.red);
      if (!confirm('Đưa khách này vào Sổ đỏ?')) return;
      try { await api('PATCH', '/api/customers/' + id, { flag: 'bom' }); toast('Đã đưa vào Sổ đỏ'); load(); } catch (err) { fail(err); }
      return;
    }
    const tr = e.target.closest('tr[data-id]');
    if (tr && root.contains(tr)) openCustomer(Number(tr.dataset.id), load);
  });
  await load();
};

async function openCustomer(id, onDone) {
  const r = await api('GET', '/api/customers/' + id).catch(fail);
  if (!r) return;
  const c = r.customer;
  const m = modal(`Khách ${c.phone}`, `
    <form class="form" id="f">
      <label>Tên<input name="name" value="${esc(c.name)}"></label>
      <label>Đánh dấu<select name="flag"><option value="">—</option><option value="vip" ${c.flag === 'vip' ? 'selected' : ''}>VIP</option><option value="bom" ${c.flag === 'bom' ? 'selected' : ''}>Sổ đỏ (phá / bom hàng)</option></select></label>
      <label class="full">Địa chỉ<textarea name="address" rows="2">${esc(c.address)}</textarea></label>
      <label class="full">Ghi chú${c.flag === 'bom' ? ' (lý do vào sổ đỏ)' : ''}<textarea name="note" rows="2">${esc(c.note)}</textarea></label>
      ${c.flagged_at ? `<p class="full muted small" style="margin:0">Vào sổ đỏ lúc ${dt(c.flagged_at)}</p>` : ''}
    </form>
    <div class="actions"><button class="btn" id="save">Lưu</button></div>
    <h2>Đơn hàng (${r.orders.length})</h2>
    <ul class="timeline">${r.orders.map((o) => `<li><a href="#" data-open="${o.id}">${esc(o.code)}</a> · ${dt(o.created_at)} · ${o.qty} hộp · ${money(o.total)} ${badge(o.status)}${o.return_reason ? ` <span class="small">(${esc(o.return_reason)})</span>` : ''} <span class="muted small">${esc(o.page)}</span></li>`).join('')}</ul>`, { wide: true });
  $('#save', m.el).addEventListener('click', async () => {
    try { await api('PATCH', '/api/customers/' + id, formData($('#f', m.el))); toast('Đã lưu'); m.close(); onDone && onDone(); } catch (e) { fail(e); }
  });
  $$('[data-open]', m.el).forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); m.close(); openOrder(Number(a.dataset.open)); }));
}

// ================================================================ WEBSITE (trungsaucannxi.com)
// Sửa nội dung website công khai: thông tin shop, sản phẩm, bài viết blog, chính sách.
const webState = { tab: 'traffic' };
// địa chỉ website công khai = tên miền cài ở Website → Thông tin shop; chạy thử trên máy → site.localhost
const siteUrl = () => (/^(localhost|127\.)/.test(location.hostname)
  ? `${location.protocol}//site.localhost${location.port ? ':' + location.port : ''}`
  : `https://${S.site_domain || location.hostname.replace(/^don\./, '')}`);

/** Thu nhỏ ảnh trước khi tải lên (cạnh dài ≤ 1600px, JPEG) → nhẹ, nhanh, không vượt 5 MB. */
async function uploadImage(file) {
  if (!/^image\//.test(file.type)) throw new Error('Chỉ chọn file ảnh');
  let data;
  if (file.type === 'image/gif' || file.size < 400 * 1024) {
    data = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(file); });
  } else {
    const img = await createImageBitmap(file);
    const k = Math.min(1, 1600 / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    data = c.toDataURL('image/jpeg', 0.85);
  }
  return (await api('POST', '/api/uploads', { data })).url;
}

/** Ô ảnh: xem trước + nút tải ảnh; giá trị nằm trong <input name>. */
function imgField(name, value, label) {
  return `<div class="fld img-fld" data-img="${esc(name)}"><span class="fld-l">${esc(label)}</span>
    <div class="img-row"><div class="img-prev">${value ? `<img src="${esc(value)}" alt="">` : '<span class="muted small">Chưa có ảnh</span>'}</div>
    <div><input type="hidden" name="${esc(name)}" value="${esc(value)}">
      <label class="btn sec sm">Tải ảnh<input type="file" accept="image/*" hidden></label>
      ${value ? '<button type="button" class="link" data-clear>Bỏ ảnh</button>' : ''}</div></div></div>`;
}
function bindImgFields(root) {
  root.addEventListener('change', async (e) => {
    const inp = e.target.closest('.img-fld input[type=file]');
    if (!inp || !inp.files[0]) return;
    const box = inp.closest('.img-fld');
    const lbl = inp.closest('label');
    lbl.classList.add('busy');
    try {
      const url = await uploadImage(inp.files[0]);
      $('input[type=hidden]', box).value = url;
      $('.img-prev', box).innerHTML = `<img src="${esc(url)}" alt="">`;
      toast('Đã tải ảnh lên. Bấm Lưu để áp dụng.');
    } catch (err) { fail(err); } finally { lbl.classList.remove('busy'); inp.value = ''; }
  });
  root.addEventListener('click', (e) => {
    const b = e.target.closest('.img-fld [data-clear]');
    if (!b) return;
    const box = b.closest('.img-fld');
    $('input[type=hidden]', box).value = '';
    $('.img-prev', box).innerHTML = '<span class="muted small">Chưa có ảnh</span>';
    b.remove();
  });
}

/** Ô soạn markdown có nút "Chèn ảnh" và "Xem trước". */
function mdField(name, value, label, rows = 12) {
  return `<div class="fld full md-fld"><div class="md-bar"><span class="fld-l">${esc(label)}</span><span class="spacer"></span>
      <label class="btn sec sm">Chèn ảnh<input type="file" accept="image/*" hidden data-mdimg></label>
      <button type="button" class="btn sec sm" data-preview>Xem trước</button></div>
    <textarea name="${esc(name)}" rows="${rows}" class="md">${esc(value)}</textarea>
    <div class="md-prev prose-admin" hidden></div>
    <span class="hint" style="margin-top:4px">## Tiêu đề mục · **chữ đậm** · - gạch đầu dòng · [chữ](link) · dòng trống để tách đoạn</span></div>`;
}
function bindMdFields(root) {
  root.addEventListener('change', async (e) => {
    const inp = e.target.closest('[data-mdimg]');
    if (!inp || !inp.files[0]) return;
    const ta = $('textarea.md', inp.closest('.md-fld'));
    try {
      const url = await uploadImage(inp.files[0]);
      const at = ta.selectionStart ?? ta.value.length;
      const snippet = `\n\n![${inp.files[0].name.replace(/\.[^.]+$/, '')}](${url})\n\n`;
      ta.value = ta.value.slice(0, at) + snippet + ta.value.slice(at);
      toast('Đã chèn ảnh');
    } catch (err) { fail(err); } finally { inp.value = ''; }
  });
  root.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-preview]');
    if (!b) return;
    const f = b.closest('.md-fld');
    const prev = $('.md-prev', f);
    const ta = $('textarea.md', f);
    if (!prev.hidden) { prev.hidden = true; ta.hidden = false; b.textContent = 'Xem trước'; return; }
    try {
      prev.innerHTML = (await api('POST', '/api/markdown', { text: ta.value })).html || '<p class="muted">(trống)</p>';
      prev.hidden = false; ta.hidden = true; b.textContent = 'Sửa tiếp';
    } catch (err) { fail(err); }
  });
}

// ---------------------------------------------------------------- Website → Truy cập & quảng cáo
const trafState = { range: null };
async function webTraffic(body) {
  trafState.range ||= makeRange('d7');
  const rp = rangePicker(trafState.range, () => webTraffic(body).catch(fail));
  const r = await api('GET', `/api/site/stats?from=${trafState.range.from}&to=${trafState.range.to}`);
  const T = r.totals;
  const site = siteUrl();
  const rate = (a, b) => (b ? pct(a / b) : '–');
  const labels = r.by_day.map((d) => dd(d.date));
  const tile = (label, value, sub) => `<div class="tile"><div class="tile-l">${label}</div><div class="tile-v">${value}</div><div class="tile-s">${sub}</div></div>`;
  const DEV_COLORS = { 'Điện thoại': '#2a78d6', 'Máy tính': '#1baf7a', 'Máy tính bảng': '#eda100' };
  const tbl = (head, rows, empty = 'Chưa có dữ liệu') => rows.length
    ? `<div class="table-wrap"><table class="tbl traf-tbl"><thead><tr>${head.map((h, i) => `<th${i ? ' class="num"' : ''}>${h}</th>`).join('')}</tr></thead>
      <tbody>${rows.map((c) => `<tr>${c.map((v, i) => `<td${i ? ' class="num"' : ''}>${v}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
    : `<div class="empty sm">${empty}</div>`;
  const funnel = [
    { label: 'Vào website', value: T.sessions },
    { label: 'Thấy form đặt', value: T.order_page_sessions },
    { label: 'Điền form', value: T.form_sessions },
    { label: 'Đặt xong', value: T.orders },
  ];
  const px = r.pixel || {};
  const utm = 'utm_source=facebook&utm_medium=paid&utm_campaign={{campaign.name}}&utm_content={{ad.name}}';
  const TYPE_TXT = { view: 'Xem', click: 'Bấm', order: 'ĐẶT HÀNG' };

  body.innerHTML = `
    <div class="page-head" style="margin-bottom:12px"><div><h2 style="margin:0">Lượt truy cập website</h2>
      <p class="page-sub">Tự đếm trên ${esc(site.replace(/^https?:\/\//, ''))}: không tính bot, không lưu IP. Số liệu bắt đầu từ lúc cập nhật bản này.</p></div>${rp.html}</div>
    <section class="tiles">
      ${tile('Khách truy cập', num(T.visitors), `${num(T.new_visitors)} khách mới · ${num(T.sessions)} lượt vào`)}
      ${tile('Lượt xem trang', num(T.views), `${T.sessions ? (T.views / T.sessions).toLocaleString('vi-VN', { maximumFractionDigits: 1 }) : 0} trang mỗi lượt vào · ${rate(T.bounce_sessions, T.sessions)} xem 1 trang rồi thoát`)}
      ${tile('Bấm liên hệ / đặt hàng', num(T.clicks), 'Gọi, Zalo, Messenger, nút Đặt, chọn combo')}
      ${tile('Đơn từ website', num(T.orders), `${money(T.revenue)} · ${rate(T.orders, T.visitors)} khách đặt hàng`)}
    </section>
    <section class="grid g-2-1">
      <div class="panel"><div class="panel-h"><h2>Theo ngày</h2><span class="panel-note">Khách truy cập · Lượt xem · Đơn</span></div><div class="chart" id="tDays"></div></div>
      <div class="panel"><div class="panel-h"><h2>Phễu đặt hàng</h2><span class="panel-note">% so với bước trước</span></div>
        ${Charts.hbars(funnel.map((f, i) => ({ label: f.label, value: f.value, sub: i ? rate(f.value, funnel[i - 1].value) : '' })), { fmt: num, color: '#1baf7a' })}</div>
    </section>
    <section class="grid g-2-1">
      <div class="panel"><div class="panel-h"><h2>Nguồn truy cập</h2><span class="panel-note">Khách đến từ đâu, nguồn nào ra đơn</span></div>
        ${tbl(['Nguồn', 'Khách', 'Lượt xem', 'Đơn', 'Tỉ lệ ra đơn', 'Doanh thu'], r.sources.map((s) => [esc(s.key), num(s.visitors), num(s.views), num(s.orders), rate(s.orders, s.visitors), money(s.revenue)]))}</div>
      <div class="panel"><div class="panel-h"><h2>Thiết bị</h2></div>
        ${Charts.stack(r.devices.map((d) => ({ key: d.key, label: d.key, value: d.visitors, color: DEV_COLORS[d.key] || '#b8b6ae' })), { fmt: (v) => num(v) + ' khách' })}
        ${r.devices.some((d) => d.orders) ? `<p class="small muted" style="margin:10px 0 0">Đơn: ${r.devices.filter((d) => d.orders).map((d) => `${esc(d.key)} ${num(d.orders)}`).join(' · ')}</p>` : ''}</div>
    </section>
    <section class="grid g-1-1">
      <div class="panel"><div class="panel-h"><h2>Trình duyệt / ứng dụng</h2><span class="panel-note">"Trong app Facebook" = bấm từ quảng cáo / bài đăng</span></div>
        ${Charts.hbars(r.browsers.map((b) => ({ label: b.key, value: b.visitors, sub: b.orders ? `${num(b.orders)} đơn` : '' })), { fmt: (v) => num(v) + ' khách' })}</div>
      <div class="panel"><div class="panel-h"><h2>Hệ điều hành</h2></div>
        ${Charts.hbars(r.os.map((b) => ({ label: b.key, value: b.visitors, sub: b.orders ? `${num(b.orders)} đơn` : '' })), { fmt: (v) => num(v) + ' khách', color: '#1baf7a' })}</div>
    </section>
    <section class="grid g-1-1">
      <div class="panel"><div class="panel-h"><h2>Trang được xem nhiều</h2></div>
        ${tbl(['Trang', 'Lượt xem', 'Khách'], r.pages.map((p) => [`<a href="${esc(site + p.key)}" target="_blank" rel="noopener">${esc(p.key)}</a>`, num(p.views), num(p.visitors)]))}</div>
      <div class="panel"><div class="panel-h"><h2>Khách bấm gì</h2></div>
        ${Charts.hbars(r.clicks.map((c) => ({ label: c.key, value: c.clicks })), { fmt: (v) => num(v) + ' lần', color: '#eb6834' })}
        <div class="panel-h" style="margin-top:18px"><h2>Giờ truy cập</h2></div><div class="chart" id="tHours"></div></div>
    </section>
    <div class="panel"><div class="panel-h"><h2>Chiến dịch quảng cáo (utm_campaign)</h2><span class="panel-note">Có số liệu khi quảng cáo gắn tham số URL bên dưới</span></div>
      ${tbl(['Chiến dịch', 'Khách', 'Lượt xem', 'Đơn', 'Tỉ lệ ra đơn', 'Doanh thu'], r.campaigns.map((s) => [esc(s.key), num(s.visitors), num(s.views), num(s.orders), rate(s.orders, s.visitors), money(s.revenue)]), 'Chưa có lượt vào từ link có utm_campaign')}</div>
    <div class="panel"><div class="panel-h"><h2>Vừa truy cập</h2><span class="panel-note">40 lượt gần nhất</span></div>
      ${r.recent.length ? `<div class="table-wrap"><table class="tbl traf-tbl"><thead><tr><th>Lúc</th><th>Việc</th><th>Trang / nút</th><th>Nguồn</th><th>Thiết bị</th></tr></thead><tbody>
        ${r.recent.map((h) => `<tr${h.type === 'order' ? ' class="traf-order"' : ''}><td class="nowrap small">${dd(h.at)} ${esc(h.at.slice(11, 16))}</td>
          <td class="small">${TYPE_TXT[h.type] || esc(h.type)}</td>
          <td class="small">${h.type === 'order' ? `<b>${esc(h.order_code)}</b> · ${money(h.value)}` : esc(h.label || h.path)}</td>
          <td class="small">${esc(h.source)}${h.campaign ? `<div class="cell-sub">${esc(h.campaign)}</div>` : ''}</td>
          <td class="small">${esc(h.device)}<div class="cell-sub">${esc(h.os)} · ${esc(h.browser)}</div></td></tr>`).join('')}</tbody></table></div>`
        : '<div class="empty sm">Chưa có lượt truy cập nào được ghi.</div>'}</div>

    <div class="card" id="pxCard">
      <h2 style="margin-top:0">Quảng cáo chuyển đổi (Facebook Pixel)</h2>
      <p class="hint">Cài xong thì Facebook biết khách nào <b>đặt hàng</b> trên website, để chạy quảng cáo mục tiêu <b>Doanh số → Mua hàng</b>. Hướng dẫn từng bước: <code>docs/quang-cao-chuyen-doi.md</code>.</p>
      <dl class="kv" style="margin:12px 0 14px">
        <dt>Pixel</dt><dd>${px.pixel_id ? `<span class="badge st-da_giao">Đã gắn</span> ${esc(px.pixel_id)}` : '<span class="badge">Chưa gắn</span>'}</dd>
        <dt>Conversions API</dt><dd>${px.capi ? '<span class="badge st-da_giao">Đã bật</span> máy chủ báo đơn cho Facebook' : '<span class="badge">Chưa bật</span> nên bật để Facebook nhận đủ đơn (iPhone, trình duyệt chặn quảng cáo)'}</dd>
        ${px.last?.at ? `<dt>Lần gửi gần nhất</dt><dd>${esc(px.last.at)} · ${esc(px.last.event)} · ${px.last.ok ? `✓ Facebook đã nhận${px.last.trace ? ` <span class="muted small">(fbtrace ${esc(px.last.trace)})</span>` : ''}` : `<span class="neg">Lỗi: ${esc(px.last.error)}</span>`}</dd>` : ''}
        ${px.test_code ? `<dt>Mã thử</dt><dd><span class="neg">Đang bật mã thử ${esc(px.test_code)}</span>: xóa khi kiểm tra xong, nếu không đơn gửi từ máy chủ chỉ hiện ở mục Kiểm tra sự kiện</dd>` : ''}
      </dl>
      <form class="form" id="pxf">
        <label>Pixel ID (dãy số)<input name="fb_pixel_id" value="${esc(px.pixel_id)}" inputmode="numeric" placeholder="VD: 1234567890123456"></label>
        <label>Mã thử sự kiện (chỉ khi đang kiểm tra)<input name="fb_test_code" value="${esc(px.test_code)}" placeholder="VD: TEST12345"></label>
        <label class="full">Mã truy cập Conversions API ${px.capi ? '(đã lưu, để trống = giữ nguyên)' : ''}<input name="fb_capi_token" type="password" autocomplete="off" placeholder="${px.capi ? '••••••••  (đã lưu)' : 'Dán mã tạo trong Trình quản lý sự kiện → Cài đặt'}"></label>
      </form>
      <div class="actions"><button class="btn sec sm" id="pxOff" ${px.capi ? '' : 'hidden'}>Xóa mã Conversions API</button><span class="spacer"></span><button class="btn" id="pxSave">Lưu</button></div>
      <h3 style="margin:18px 0 8px">Tham số URL cho quảng cáo</h3>
      <p class="hint">Dán vào ô <b>Tham số URL</b> (URL parameters) của mỗi quảng cáo, để bảng "Nguồn" và "Chiến dịch" ở trên biết khách đến từ quảng cáo nào.</p>
      <div class="copyrow"><label>Tham số URL<input readonly class="mono" value="${esc(utm)}"></label><button class="btn sec" data-cp="${esc(utm)}">Chép</button></div>
      <div class="copyrow"><label>Link đích của quảng cáo<input readonly value="${esc(site)}/dat-hang"></label><button class="btn sec" data-cp="${esc(site)}/dat-hang">Chép</button></div>
    </div>`;
  rp.bind(body);

  Charts.line($('#tDays', body), {
    labels, titles: r.by_day.map((d) => dd(d.date)), height: 240, int: true, fmt: (v) => Charts.short(v), valueFmt: num,
    series: [
      { name: 'Khách truy cập', color: '#2a78d6', values: r.by_day.map((d) => d.visitors), area: true },
      { name: 'Lượt xem', color: '#b8b6ae', values: r.by_day.map((d) => d.views) },
      { name: 'Đơn', color: '#1baf7a', values: r.by_day.map((d) => d.orders) },
    ],
  });
  Charts.bars($('#tHours', body), {
    labels: r.by_hour.map((h) => h.hour + 'h'), titles: r.by_hour.map((h) => `${h.hour}h – ${h.hour + 1}h`), every: 3, int: true,
    name: 'Lượt xem', values: r.by_hour.map((h) => h.views), color: '#2a78d6', fmt: (v) => num(v), valueFmt: (v) => num(v) + ' lượt xem', height: 160,
  });
  body.querySelectorAll('[data-cp]').forEach((b) => b.addEventListener('click', () => copyText(b.dataset.cp, b)));
  const savePx = async (data, btn) => {
    btn.disabled = true;
    try { await api('PUT', '/api/site', data); toast('Đã lưu. Website cập nhật ngay.'); await webTraffic(body); } catch (err) { fail(err); btn.disabled = false; }
  };
  $('#pxSave', body).addEventListener('click', (e) => {
    const d = formData($('#pxf', body));
    if (!d.fb_capi_token) delete d.fb_capi_token;
    savePx(d, e.currentTarget);
  });
  $('#pxOff', body).addEventListener('click', (e) => { if (confirm('Xóa mã Conversions API? Facebook sẽ chỉ nhận đơn qua Pixel trên trình duyệt.')) savePx({ fb_capi_token: '' }, e.currentTarget); });
}

VIEWS.website = async (root) => {
  const TABS = { traffic: 'Truy cập & quảng cáo', info: 'Thông tin shop', products: 'Sản phẩm', posts: 'Bài viết', policies: 'Chính sách' };
  root.innerHTML = `
    <div class="toolbar page-title"><h1>Website</h1><span class="spacer"></span>
      <a class="btn sec sm" href="${esc(siteUrl())}" target="_blank" rel="noopener">Xem website ↗</a></div>
    <p class="hint" style="margin:-8px 0 14px">Nội dung trang giới thiệu công khai <b>${esc(siteUrl().replace(/^https?:\/\//, ''))}</b>: khách, Facebook, TikTok, Google đều xem được.</p>
    <div class="tabs" id="wtabs">${Object.entries(TABS).map(([k, v]) => `<button class="tab ${webState.tab === k ? 'on' : ''}" data-tab="${k}">${v}</button>`).join('')}</div>
    <div id="wbody"><div class="loading">Đang tải…</div></div>`;
  bindImgFields(root);
  bindMdFields(root);
  $('#wtabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]');
    if (!b) return;
    webState.tab = b.dataset.tab;
    $$('#wtabs .tab').forEach((x) => x.classList.toggle('on', x === b));
    show().catch(fail);
  });

  async function show() {
    const body = $('#wbody');
    body.innerHTML = '<div class="loading">Đang tải…</div>';
    if (webState.tab === 'traffic') return webTraffic(body);
    if (webState.tab === 'posts') return showPosts(body);
    const { site, policies } = await api('GET', '/api/site');
    if (webState.tab === 'info') return showInfo(body, site);
    if (webState.tab === 'products') return showProducts(body, site);
    return showPolicies(body, site, policies);
  }

  async function save(data, btn) {
    btn.disabled = true;
    try { await api('PUT', '/api/site', data); toast('Đã lưu. Website cập nhật ngay.'); } catch (err) { fail(err); } finally { btn.disabled = false; }
  }

  function showInfo(body, s) {
    const T = (n, l, ph = '', full = false) => `<label${full ? ' class="full"' : ''}>${l}<input name="${n}" value="${esc(s[n])}" placeholder="${esc(ph)}"></label>`;
    body.innerHTML = `<form class="card form" id="wf">
      <div class="full form-sep">Tên miền</div>
      <label class="full">Tên miền website bán hàng<input name="domain" value="${esc(s.domain)}" placeholder="tenmien.com" spellcheck="false" autocapitalize="off">
        <span class="muted small">Đổi tên miền chỉ cần sửa ở đây. <b>${esc(s.domain || 'tenmien.com')}</b> và www.${esc(s.domain || 'tenmien.com')} mở website bán hàng, <b>don.${esc(s.domain || 'tenmien.com')}</b> mở trang quản lý đơn. Trên Cloudflare Tunnel cần trỏ cả 3 địa chỉ về <code>http://web:3000</code>.</span></label>
      <div class="full form-sep">Thương hiệu</div>
      ${T('brand', 'Tên thương hiệu')}${T('tagline', 'Khẩu hiệu (tiêu đề trang chủ)')}
      <label class="full">Giới thiệu ngắn ở trang chủ<textarea name="hero_text" rows="3">${esc(s.hero_text)}</textarea></label>
      ${imgField('hero_image', s.hero_image, 'Ảnh lớn trang chủ (ảnh trang trại / sản phẩm)')}${imgField('logo', s.logo, 'Logo (vuông)')}
      <div class="full form-sep">Liên hệ (hiện thành nút "Nhắn Messenger / Chat Zalo / Gọi")</div>
      ${T('phone', 'Số điện thoại', '09xx xxx xxx')}${T('zalo', 'Zalo (SĐT hoặc link zalo.me)', 'để trống = dùng SĐT')}
      ${T('messenger', 'Link Messenger', 'https://m.me/ten-page')}${T('fanpage', 'Link fanpage', 'https://facebook.com/…')}
      ${T('tiktok', 'Link TikTok', 'https://tiktok.com/@…')}${T('email', 'Email')}
      ${T('address', 'Địa chỉ', 'Xã…, Huyện…, Tỉnh…')}${T('map_url', 'Link Google Maps')}
      <div class="full form-sep">Thông tin kinh doanh (Facebook / TikTok hay kiểm tra)</div>
      ${T('business_name', 'Tên hộ kinh doanh', 'Hộ kinh doanh …')}${T('business_no', 'Số giấy chứng nhận ĐKHKD')}${T('tax_code', 'Mã số thuế')}
      <div class="full form-sep">Trang "Trang trại" và cách dùng sản phẩm</div>
      ${mdField('farm', s.farm, 'Nội dung trang Trang trại', 14)}
      ${mdField('usage', s.usage, 'Cách dùng và bảo quản (hiện ở trang chủ + trang Sản phẩm)', 8)}
    </form>
    <div class="actions"><span class="spacer"></span><button class="btn" id="wsave">Lưu thông tin</button></div>`;
    $('#wsave').addEventListener('click', async (e) => {
      const data = formData($('#wf'));
      await save(data, e.currentTarget);
      const b = await api('GET', '/api/bootstrap').catch(() => null);
      if (b && b.site_domain !== S.site_domain) { S.site_domain = b.site_domain; VIEWS.website(root).catch(fail); }
    });
  }

  function showProducts(body, s) {
    const row = (p, i) => `<div class="card prod-row" data-i="${i}">
      <div class="form">
        <label>Tên sản phẩm<input data-k="name" value="${esc(p.name)}"></label>
        <label>Quy cách<input data-k="spec" value="${esc(p.spec)}" placeholder="Hộp 35g"></label>
        <label>Giá (để 0 = "liên hệ")<input data-k="price" value="${p.price ? num(p.price) : ''}" inputmode="numeric" placeholder="VD: 65k"></label>
        ${imgField('img' + i, p.image, 'Ảnh sản phẩm')}
        <label class="full">Mô tả ngắn<textarea data-k="desc" rows="2">${esc(p.desc)}</textarea></label>
      </div>
      <div class="actions"><span class="spacer"></span><button type="button" class="link" data-del>Xóa sản phẩm này</button></div>
    </div>`;
    body.innerHTML = `<div id="plist">${s.products.map(row).join('')}</div>
      <div class="actions"><button class="btn sec" id="padd">+ Thêm sản phẩm</button><span class="spacer"></span><button class="btn" id="psave">Lưu sản phẩm</button></div>`;
    $('#padd').addEventListener('click', () => {
      const n = $$('.prod-row', body).length;
      $('#plist').insertAdjacentHTML('beforeend', row({ name: '', spec: '', price: 0, image: '', desc: '' }, n));
    });
    $('#plist').addEventListener('click', (e) => { if (e.target.closest('[data-del]') && confirm('Xóa sản phẩm này?')) e.target.closest('.prod-row').remove(); });
    $('#psave').addEventListener('click', (e) => save({
      products: $$('.prod-row', body).map((r) => ({
        name: $('[data-k=name]', r).value, spec: $('[data-k=spec]', r).value,
        price: OrderParser.parseMoney($('[data-k=price]', r).value), desc: $('[data-k=desc]', r).value,
        image: $('.img-fld input[type=hidden]', r).value,
      })),
    }, e.currentTarget));
  }

  function showPolicies(body, s, policies) {
    const keys = Object.keys(policies);
    let cur = keys.includes(webState.policy) ? webState.policy : keys[0];
    const draw = () => {
      body.innerHTML = `<div class="card">
        <div class="toolbar" style="margin-bottom:8px"><select id="pk">${keys.map((k) => `<option value="${k}" ${k === cur ? 'selected' : ''}>${esc(policies[k])}</option>`).join('')}</select>
          <span class="spacer"></span><a class="btn sec sm" href="${esc(siteUrl())}/chinh-sach/${cur}" target="_blank" rel="noopener">Xem trên web ↗</a></div>
        <p class="hint" style="margin:0 0 10px">Đây là bản nháp có sẵn, hãy đọc lại và sửa cho đúng với shop. <code>{{brand}}</code> tự thay bằng tên thương hiệu, <code>{{domain}}</code> bằng tên miền.</p>
        <form id="pf">${mdField('text', s.policies[cur], policies[cur], 18)}</form>
        <div class="actions"><span class="spacer"></span><button class="btn" id="polsave">Lưu chính sách</button></div></div>`;
      $('#pk').addEventListener('change', (e) => { cur = webState.policy = e.target.value; draw(); });
      $('#polsave').addEventListener('click', async (e) => {
        s.policies[cur] = $('#pf textarea').value;
        await save({ policies: { [cur]: s.policies[cur] } }, e.currentTarget);
      });
    };
    draw();
  }

  async function showPosts(body) {
    const { posts, categories = {} } = await api('GET', '/api/posts');
    body.innerHTML = `<div class="actions" style="margin:0 0 12px"><button class="btn" id="pnew">+ Viết bài mới</button>
        <span class="muted small">${posts.length} bài · ${posts.filter((p) => p.status === 'published').length} đã đăng</span></div>
      ${posts.length ? `<div class="table-wrap"><table><thead><tr><th>Bài viết</th><th>Chủ đề</th><th>Trạng thái</th><th>Ngày</th></tr></thead><tbody>
        ${posts.map((p) => `<tr class="click" data-id="${p.id}"><td><b>${esc(p.title)}</b><div class="cell-sub">${esc(p.summary)}</div></td>
          <td class="small nowrap">${esc(categories[p.category] || p.category || '')}</td>
          <td>${p.status === 'published' ? '<span class="badge st-da_giao">Đã đăng</span>' : '<span class="badge">Nháp</span>'}</td>
          <td class="small nowrap">${dt(p.published_at || p.updated_at)}</td></tr>`).join('')}</tbody></table></div>`
        : '<div class="empty">Chưa có bài viết nào. Bấm "Viết bài mới" để bắt đầu.</div>'}`;
    $('#pnew').addEventListener('click', () => editPost(null, categories));
    body.querySelector('tbody')?.addEventListener('click', (e) => { const tr = e.target.closest('tr[data-id]'); if (tr) editPost(Number(tr.dataset.id), categories); });
  }

  async function editPost(id, cats) {
    let p, categories = cats || {};
    if (id) {
      const res = await api('GET', '/api/posts/' + id);
      p = res.post;
      if (res.categories) categories = res.categories;
    } else {
      p = { title: '', slug: '', category: 'nuoi-sau', summary: '', body: '', cover: '', status: 'draft' };
      if (!Object.keys(categories).length) categories = (await api('GET', '/api/posts')).categories || {};
    }
    const catOpts = Object.entries(categories).map(([k, v]) => `<option value="${esc(k)}" ${(p.category || 'nuoi-sau') === k ? 'selected' : ''}>${esc(v)}</option>`).join('');
    const body = $('#wbody');
    body.innerHTML = `<div class="card">
      <div class="toolbar"><button class="link" id="pback">← Danh sách bài viết</button><span class="spacer"></span>
        ${p.status === 'published' ? `<a class="btn sec sm" href="${esc(siteUrl())}/blog/${esc(p.slug)}" target="_blank" rel="noopener">Xem trên web ↗</a>` : ''}</div>
      <form class="form" id="pf">
        <label class="full">Tiêu đề<input name="title" value="${esc(p.title)}" placeholder="VD: Cách cho gà đẻ ăn trứng sâu canxi" required></label>
        <label>Chủ đề<select name="category">${catOpts}</select></label>
        <label>Đường dẫn (tự tạo từ tiêu đề nếu để trống)<input name="slug" value="${esc(p.slug)}" placeholder="cach-cho-ga-de-an-trung-sau"></label>
        ${imgField('cover', p.cover, 'Ảnh bìa (hiện khi chia sẻ Facebook)')}
        <label class="full">Tóm tắt (1–2 câu, để trống thì tự lấy đầu bài)<textarea name="summary" rows="2">${esc(p.summary)}</textarea></label>
        ${mdField('body', p.body, 'Nội dung bài', 22)}
      </form>
      <div class="actions">
        ${id ? '<button class="btn danger" id="pdel">Xóa bài</button>' : ''}<span class="spacer"></span>
        ${p.status === 'published' ? '<button class="btn sec" data-st="draft">Gỡ xuống (về nháp)</button><button class="btn" data-st="published">Lưu</button>'
          : '<button class="btn sec" data-st="draft">Lưu nháp</button><button class="btn" data-st="published">Đăng bài</button>'}
      </div></div>`;
    $('#pback').addEventListener('click', () => showPosts(body));
    $('#pdel')?.addEventListener('click', async () => {
      if (!confirm('Xóa hẳn bài viết này?')) return;
      try { await api('DELETE', '/api/posts/' + id); toast('Đã xóa bài'); showPosts(body); } catch (err) { fail(err); }
    });
    $$('[data-st]', body).forEach((b) => b.addEventListener('click', async () => {
      const d = { ...formData($('#pf')), status: b.dataset.st };
      if (!d.title.trim()) { toast('Nhập tiêu đề', true); return; }
      b.disabled = true;
      try {
        const r = id ? await api('PATCH', '/api/posts/' + id, d) : await api('POST', '/api/posts', d);
        toast(d.status === 'published' ? 'Đã đăng bài lên website' : 'Đã lưu nháp');
        editPost(r.post.id, categories);
      } catch (err) { fail(err); b.disabled = false; }
    }));
  }

  await show();
};

// ================================================================ THU CHI
const finState = { range: null };
VIEWS.finance = async (root) => {
  finState.range ||= makeRange('month');
  const rp = rangePicker(finState.range, () => load());
  const cats = (type) => (type === 'thu' ? S.settings.thu_categories : S.settings.chi_categories);
  const catOpts = (type, sel) => cats(type).map((c) => `<option ${c === sel ? 'selected' : ''}>${esc(c)}</option>`).join('');
  root.innerHTML = `
    <div class="toolbar page-title"><h1>Thu chi</h1><span class="spacer"></span>${rp.html}</div>
    <div class="card" id="adsCard">
      <div class="ads-h"><h2>Chi quảng cáo theo ngày</h2>
        <span class="muted small">Gõ số tiền vào ô (vd <b>500k</b>), rời ô là tự lưu. <b>Enter</b> xuống ngày dưới. Nút <b>⇣</b> chép số của ngày hôm trước vào các ô còn trống.</span></div>
      <div id="ads"><div class="loading">Đang tải…</div></div>
    </div>
    <div class="fin-row">
    <div class="card">
      <h2>Thêm khoản thu / chi khác</h2>
      <form class="addtx" id="add">
        <div class="fld"><span class="fld-l">Loại</span>${UI.seg('type', [['chi', 'Khoản chi'], ['thu', 'Khoản thu']], 'chi')}</div>
        <label class="fld">Ngày<input type="date" name="date" value="${S.today}"></label>
        <label class="fld">Danh mục<select name="category">${catOpts('chi')}</select></label>
        <label class="fld">Số tiền<input name="amount" placeholder="VD: 500k" inputmode="numeric" required></label>
        <label class="fld">Page quảng cáo<input name="page" placeholder="Bỏ trống nếu không phải QC" list="pl"><datalist id="pl">${S.pages.map((p) => `<option value="${esc(p)}">`).join('')}</datalist></label>
        <label class="fld grow">Ghi chú<input name="note" placeholder="Không bắt buộc"></label>
        <button class="btn">Thêm khoản</button>
      </form>
    </div>
    <div class="card" id="costCard">
      <h2>Giá vốn 1 hộp</h2>
      <form class="cost-f" id="costF"><input name="cost_per_unit" value="${num(S.settings.cost_per_unit)}" inputmode="numeric" aria-label="Giá vốn 1 hộp"><button class="btn sec">Lưu</button></form>
      <p class="muted small" style="margin:8px 0 0">Tiền nhập 1 hộp, để tính <b>lãi ước tính</b> ở Tổng quan. Đổi giá thì lãi của mọi kỳ (cả kỳ cũ) tính theo giá mới.</p>
    </div>
    </div>
    <div class="kpis" id="sum"></div>
    <div class="table-wrap" id="tbl"><div class="loading">Đang tải…</div></div>`;
  rp.bind(root);
  $('#costF').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const r = await api('PUT', '/api/settings', { cost_per_unit: OrderParser.parseMoney(e.target.elements.cost_per_unit.value) });
      S.settings = r.settings;
      e.target.elements.cost_per_unit.value = num(S.settings.cost_per_unit);
      toast('Đã lưu giá vốn');
    } catch (err) { fail(err); }
  });

  // ---- bảng chi quảng cáo: hàng = ngày (mới nhất trên cùng), cột = page
  const PAGE0 = '(không ghi page)';
  const WD = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
  async function loadAds() {
    const { from, to } = finState.range;
    const end = to > S.today ? S.today : to;
    const box = $('#ads');
    if (end < from) { box.innerHTML = '<div class="empty sm">Kỳ này chưa tới.</div>'; return; }
    const r = await api('GET', `/api/ads?from=${from}&to=${end}`);
    const pages = r.pages.length ? r.pages : [''];
    const val = {};
    for (const c of r.cells) val[c.date + '|' + c.page] = c.amount;
    const dates = [];
    for (let d = end; d >= from && dates.length < 62; d = addDays(d, -1)) dates.push(d);
    box.innerHTML = `<div class="table-wrap flat ads-wrap"><table class="ads-t"><thead><tr><th>Ngày</th>${pages.map((p) => `<th class="right"><div class="ads-th" title="${esc(p || PAGE0)}">${esc(p || PAGE0)}</div></th>`).join('')}<th class="right ads-sum-col">Tổng ngày</th><th class="ads-act"></th><th class="ads-fill"></th></tr></thead>
      <tbody>${dates.map((d) => `<tr data-d="${d}"><td class="nowrap"><b>${WD[new Date(d + 'T00:00:00Z').getUTCDay()]}</b> ${dd(d)}${d === S.today ? ' <span class="badge st-da_giao">Hôm nay</span>' : ''}</td>
        ${pages.map((p, i) => `<td class="right"><input class="ads-in" data-p="${esc(p)}" data-c="${i}" inputmode="numeric" placeholder="—" value="${val[d + '|' + p] ? num(val[d + '|' + p]) : ''}"></td>`).join('')}
        <td class="right nowrap ads-sum ads-sum-col"></td><td class="ads-act">${d > from ? '<button class="btn sm sec ads-copy" title="Chép số của ngày hôm trước vào các ô còn trống">⇣</button>' : ''}</td><td class="ads-fill"></td></tr>`).join('')}</tbody>
      <tfoot><tr><td>Cả kỳ</td>${pages.map((_, i) => `<td class="right nowrap" data-tc="${i}"></td>`).join('')}<td class="right nowrap ads-sum-col" id="adsAll"></td><td class="ads-act"></td><td class="ads-fill"></td></tr></tfoot></table></div>
      ${dates.length === 62 ? '<p class="muted small">Chỉ hiện 62 ngày gần nhất của kỳ. Chọn kỳ ngắn hơn để xem ngày cũ.</p>' : ''}`;
    sumAds();
  }
  function sumAds() {
    const box = $('#ads');
    const cols = {};
    let all = 0;
    for (const tr of $$('tbody tr', box)) {
      let s = 0;
      for (const inp of $$('.ads-in', tr)) { const v = OrderParser.parseMoney(inp.value) || 0; s += v; cols[inp.dataset.c] = (cols[inp.dataset.c] || 0) + v; }
      $('.ads-sum', tr).textContent = s ? money(s) : '';
      all += s;
    }
    for (const td of $$('[data-tc]', box)) td.textContent = money(cols[td.dataset.tc] || 0);
    $('#adsAll', box).textContent = money(all);
  }
  async function saveAd(inp) {
    const amount = OrderParser.parseMoney(inp.value) || 0;
    if (String(amount) === inp.dataset.saved) return;
    const date = inp.closest('tr').dataset.d;
    inp.classList.remove('ok', 'bad');
    try {
      await api('PUT', '/api/ads', { date, page: inp.dataset.p, amount });
      inp.value = amount ? num(amount) : '';
      inp.dataset.saved = String(amount);
      inp.classList.add('ok');
      setTimeout(() => inp.classList.remove('ok'), 1200);
      sumAds();
      loadTx();
    } catch (err) { inp.classList.add('bad'); fail(err); }
  }
  const adsBox = $('#ads');
  adsBox.addEventListener('focusin', (e) => { if (e.target.classList.contains('ads-in')) { e.target.dataset.saved ??= String(OrderParser.parseMoney(e.target.value) || 0); e.target.select(); } });
  adsBox.addEventListener('change', (e) => { if (e.target.classList.contains('ads-in')) saveAd(e.target); });
  adsBox.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !e.target.classList.contains('ads-in')) return;
    e.preventDefault();
    const next = e.target.closest('tr').nextElementSibling?.querySelector(`.ads-in[data-c="${e.target.dataset.c}"]`);
    if (next) next.focus(); else e.target.blur();
  });
  adsBox.addEventListener('click', async (e) => {
    const b = e.target.closest('.ads-copy');
    if (!b) return;
    const tr = b.closest('tr');
    const prev = tr.nextElementSibling;
    if (!prev) return;
    for (const inp of $$('.ads-in', tr)) {
      const src = prev.querySelector(`.ads-in[data-c="${inp.dataset.c}"]`);
      if (!inp.value && src?.value) { inp.dataset.saved ??= '0'; inp.value = src.value; await saveAd(inp); }
    }
  });

  const add = $('#add');
  add.elements.type.addEventListener('change', (e) => { add.elements.category.innerHTML = catOpts(e.target.value); });
  add.addEventListener('submit', async (e) => {
    e.preventDefault();
    const d = formData(add);
    d.amount = OrderParser.parseMoney(d.amount);
    try {
      await api('POST', '/api/transactions', d);
      toast('Đã thêm');
      add.elements.amount.value = '';
      add.elements.note.value = '';
      add.elements.amount.focus();
      refreshPages();
      load();
    } catch (err) { fail(err); }
  });

  let rows = [];
  // cả trang: bảng quảng cáo + số tổng + danh sách khoản; lưu 1 ô quảng cáo chỉ tải lại phần dưới (không mất ô đang gõ)
  async function load() { await Promise.all([loadAds().catch(fail), loadTx()]); }
  async function loadTx() {
    const { from, to } = finState.range;
    const [t, rep] = await Promise.all([
      api('GET', `/api/transactions?from=${from}&to=${to}`),
      api('GET', `/api/report?from=${from}&to=${to}`),
    ]);
    rows = t.transactions;
    const thu = rows.filter((x) => x.type === 'thu').reduce((s, x) => s + x.amount, 0);
    const chi = rows.filter((x) => x.type === 'chi').reduce((s, x) => s + x.amount, 0);
    $('#sum').innerHTML = `
      <div class="kpi good"><div class="l">COD về trong kỳ</div><div class="v">${money(rep.cod_in.amount)}</div><div class="s">${rep.cod_in.count} đơn</div></div>
      <div class="kpi"><div class="l">COD chờ về</div><div class="v">${money(rep.cod_pending.amount)}</div><div class="s">${rep.cod_pending.count} đơn đã giao</div></div>
      <div class="kpi"><div class="l">Thu khác</div><div class="v">${money(thu)}</div></div>
      <div class="kpi bad"><div class="l">Tổng chi</div><div class="v">${money(chi)}</div><div class="s">${Object.entries(rep.chi_by_cat).map(([k, v]) => `${esc(k)}: ${money(v)}`).join(' · ')}</div></div>`;
    $('#tbl').innerHTML = rows.length ? `<table><thead><tr><th>Ngày</th><th>Loại</th><th>Danh mục</th><th class="right">Số tiền</th><th>Page</th><th>Ghi chú</th><th></th></tr></thead><tbody>
      ${rows.map((x) => `<tr><td class="nowrap">${dd(x.date)}/${x.date.slice(0, 4)}</td><td>${x.type === 'thu' ? '<span class="badge st-da_giao">Thu</span>' : '<span class="badge st-hoan">Chi</span>'}</td>
        <td>${esc(x.category)}</td><td class="right nowrap">${money(x.amount)}</td><td class="small">${esc(x.page)}</td><td class="small">${esc(x.note)}<div class="cell-sub">${esc(x.user)}</div></td>
        <td class="nowrap"><button class="btn sm sec" data-edit="${x.id}">Sửa</button> <button class="btn sm danger" data-del="${x.id}">Xóa</button></td></tr>`).join('')}</tbody></table>` : '<div class="empty">Chưa có khoản nào trong kỳ</div>';
  }
  $('#tbl').addEventListener('click', async (e) => {
    const del = e.target.dataset.del;
    const edit = e.target.dataset.edit;
    if (del && confirm('Xóa khoản này?')) {
      try { await api('DELETE', '/api/transactions/' + del); toast('Đã xóa'); load(); } catch (err) { fail(err); }
    }
    if (edit) {
      const x = rows.find((r) => r.id === Number(edit));
      const m = modal('Sửa khoản thu chi', `<form class="form" id="f">
        <label>Ngày<input type="date" name="date" value="${x.date}"></label>
        <div class="fld"><span class="fld-l">Loại</span>${UI.seg('type', [['chi', 'Khoản chi'], ['thu', 'Khoản thu']], x.type)}</div>
        <label>Danh mục<select name="category">${catOpts(x.type, x.category)}${cats(x.type).includes(x.category) ? '' : `<option selected>${esc(x.category)}</option>`}</select></label>
        <label>Số tiền<input name="amount" value="${num(x.amount)}"></label>
        <label>Page<input name="page" value="${esc(x.page)}"></label>
        <label>Ghi chú<input name="note" value="${esc(x.note)}"></label></form>
        <div class="actions"><button class="btn" id="save">Lưu</button></div>`);
      const f = $('#f', m.el);
      f.elements.type.addEventListener('change', (ev) => { f.elements.category.innerHTML = catOpts(ev.target.value); });
      $('#save', m.el).addEventListener('click', async () => {
        const d = formData(f);
        d.amount = OrderParser.parseMoney(d.amount);
        try { await api('PATCH', '/api/transactions/' + x.id, d); toast('Đã lưu'); m.close(); load(); } catch (err) { fail(err); }
      });
    }
  });
  await load();
};

// ================================================================ CÀI ĐẶT
const setState = { tab: 'ban' };
VIEWS.settings = async (root) => {
  const [u, sp, tk] = await Promise.all([api('GET', '/api/users'), api('GET', '/api/kho'), api('GET', '/api/me/api-token').catch(() => ({ token: '', extension: null }))]);
  S.khos = sp.khos.map(({ waiting, shipped, ...w }) => w);
  const s = S.settings;
  const sample = { name: 'Bùi Thanh Tâm', phone: '0949047192', address: 'Xã Nghĩa Đàn, Nghệ An', qty: 2, total: 240000 };
  const sw = supplierSwitch(() => route());
  const T = (title, desc, body, extra = '') => `<section class="scard" ${extra}><header><h2>${title}</h2>${desc ? `<p>${desc}</p>` : ''}</header><div class="scard-b">${body}</div></section>`;
  const saveBtn = '<div class="actions"><button class="btn" data-save>Lưu</button></div>';
  const TABS = [['ban', 'Bán hàng'], ['gui', 'Chép & gửi Zalo'], ['kho', 'Kho & tài khoản'], ['thuchi', 'Thu chi & hoàn'], ['khac', 'Extension & bảo mật']];
  if (!TABS.some(([k]) => k === setState.tab)) setState.tab = 'ban';
  root.innerHTML = `
    <h1>Cài đặt</h1>
    <div class="stabs" role="tablist">${TABS.map(([k, l]) => `<button class="stab${setState.tab === k ? ' on' : ''}" data-tab="${k}" role="tab">${l}</button>`).join('')}</div>

    <div class="spanel" data-panel="ban">
      ${T('Cửa hàng', 'Tên hiện trên web, sản phẩm mặc định khi tạo đơn, cách kiểm tra đơn trùng.', `
        <form class="form sform">
          <label class="full">Tên cửa hàng<input name="shop_name" value="${esc(s.shop_name)}"></label>
          <label class="full">Sản phẩm mặc định<input name="default_product" value="${esc(s.default_product)}"></label>
          <label><span>Kiểm tra trùng SĐT trong <span class="opt">(số ngày)</span></span><input name="dup_days" value="${s.dup_days}" inputmode="numeric"></label>
          <div class="fld" style="justify-content:flex-end"><span class="hint" style="margin:0">Giá vốn 1 hộp: chỉnh ở trang <a href="#/finance">Thu chi</a>.</span></div>
        </form>${saveBtn}`)}
      ${T('Giá theo số hộp', 'Nhập số hộp ở extension hoặc form tạo đơn là tổng tiền tự điền theo bảng này. Gõ tay ô tổng tiền thì không bị ghi đè.', `
        <form class="form sform">
          <label class="full"><span>Mỗi dòng: số hộp = giá <span class="opt">(vd 2 = 130000 hoặc 2 = 130k)</span></span>
            <textarea name="price_table" rows="5" placeholder="1 = 95000&#10;2 = 130000">${esc(s.price_table || '')}</textarea></label>
        </form>${saveBtn}`)}
      ${T('Các page Facebook', 'Extension dùng danh sách này để tự điền page cho từng đơn.', `
        <form class="form sform"><div class="full fld">${UI.tags('fb_pages', s.fb_pages || [], 'Nhập tên page, nhấn Enter')}</div></form>${saveBtn}`)}
    </div>

    <div class="spanel" data-panel="gui">
      ${T('Nội dung khi chép / gửi một đơn', 'Áp dụng cho nút Chép, Chép lần lượt và tin gửi Zalo.', `
        <form class="form sform" id="copyForm">
          <label>Ngăn cách các mục<select name="copy_sep">
            ${[['pipe', 'Gạch đứng  |'], ['dash', 'Gạch ngang  -'], ['semi', 'Chấm phẩy  ;'], ['tab', 'Tab (dán vào Excel thành cột)'], ['newline', 'Xuống dòng (mỗi mục 1 dòng)']]
              .map(([k, l]) => `<option value="${k}" ${s.copy_sep === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
          <label>Ghi tên mục<select name="copy_labels"><option value="0" ${Number(s.copy_labels) !== 1 ? 'selected' : ''}>Không, chỉ giá trị</option><option value="1" ${Number(s.copy_labels) === 1 ? 'selected' : ''}>Có (Tên: …, SĐT: …)</option></select></label>
          <div class="full copy-preview"><span class="fld-l">Xem trước</span><pre id="cpv"></pre></div>
        </form>${saveBtn}`)}
      <div id="zaloCard"><section class="scard"><header><h2>Gửi đơn báo kho qua Zalo</h2></header><div class="scard-b"><div class="loading">Đang tải…</div></div></section></div>
    </div>

    <div class="spanel" data-panel="kho">
      ${T('Chia đơn cho kho', 'Mỗi tài khoản <b>Kho</b> là 1 bên có hàng và <b>chỉ thấy đơn chia cho mình</b> (không thấy fanpage, link chat, giá vốn, đơn của kho khác). Đơn mới tự chia cho kho đang chọn.', `
        ${sp.khos.length ? `
        ${sp.khos.length > 1 || sp.unassigned ? `<div class="sup-bar">${sp.khos.length > 1 ? sw.html : ''}
          ${sp.unassigned ? `<a class="pill bad" href="#/orders" id="goUn">${sp.unassigned} đơn chờ gửi chưa chia cho kho nào</a>` : ''}</div>` : ''}
        <div class="table-wrap flat"><table class="tbl"><thead><tr><th>Kho</th><th>Tên đăng nhập</th><th class="right">Chờ gửi</th><th class="right">Đang gửi</th><th></th></tr></thead><tbody>
          ${sp.khos.map((w) => `<tr class="${w.active ? '' : 'is-huy'}"><td class="strong nowrap">${esc(w.name)}
              ${Number(S.settings.active_kho) === w.id || (sp.khos.filter((x) => x.active).length === 1 && w.active && !Number(S.settings.active_kho)) ? ' <span class="badge st-da_giao">Đang nhận đơn mới</span>' : ''}${w.active ? '' : ' <span class="badge st-huy">Đã khóa</span>'}</td>
            <td class="mono">${esc(w.username)}</td><td class="right">${w.waiting}</td><td class="right">${w.shipped}</td>
            <td class="right nowrap">${w.waiting && sp.khos.length > 1 ? `<button class="btn sm sec" data-movesup="${w.id}">Chuyển ${w.waiting} đơn chờ gửi…</button>` : ''}</td></tr>`).join('')}
        </tbody></table></div>`
        : '<div class="empty sm">Chưa có tài khoản kho nào. Tạo tài khoản quyền <b>Kho</b> ở khung bên dưới.</div>'}`, 'id="supCard"')}
      ${T('Tài khoản', 'Người đăng nhập vào web. Tài khoản đã có đơn thì chỉ khóa được, không xóa được.', `
        <div class="table-wrap flat"><table><thead><tr><th>Tên đăng nhập</th><th>Tên hiển thị</th><th>Quyền</th><th>Trạng thái</th><th></th></tr></thead><tbody>
        ${u.users.map((x) => `<tr><td class="mono">${esc(x.username)}</td><td>${esc(x.display_name)}</td><td>${x.role === 'admin' ? 'Chủ shop' : 'Kho'}</td>
          <td>${x.active ? '<span class="badge st-da_giao">Hoạt động</span>' : '<span class="badge st-huy">Đã khóa</span>'}</td>
          <td class="nowrap right">${x.id === S.user.id ? '<span class="muted small">(bạn)</span>' : `<button class="btn sm sec" data-pw="${x.id}">Đặt lại mật khẩu</button> <button class="btn sm ${x.active ? 'danger' : 'sec'}" data-active="${x.id}" data-v="${x.active ? 0 : 1}">${x.active ? 'Khóa' : 'Mở khóa'}</button> <button class="btn sm sec" data-deluser="${x.id}" data-name="${esc(x.display_name || x.username)}" title="Chỉ xóa được tài khoản chưa có đơn hay thao tác nào (tạo nhầm)">Xóa</button>`}</td></tr>`).join('')}
        </tbody></table></div>
        <div class="sub-h">Thêm tài khoản</div>
        <form class="form" id="newUser">
          <label>Tên đăng nhập<input name="username" placeholder="vd: kho" autocapitalize="none" required></label>
          <label>Tên hiển thị<input name="display_name" placeholder="vd: Kho Phú Thọ"></label>
          <label>Mật khẩu<input name="password" placeholder="ít nhất 6 ký tự" required></label>
          <label>Quyền<select name="role"><option value="kho">Kho</option><option value="admin">Chủ shop</option></select></label>
          <div class="full actions" style="margin-top:0"><button class="btn">+ Thêm tài khoản</button></div>
        </form>`)}
    </div>

    <div class="spanel" data-panel="thuchi">
      ${T('Danh mục thu chi', 'Các mục để chọn nhanh khi nhập khoản thu, khoản chi.', `
        <form class="form sform">
          <div class="full fld"><span class="fld-l">Danh mục chi</span>${UI.tags('chi_categories', s.chi_categories, 'Thêm danh mục chi, nhấn Enter')}</div>
          <div class="full fld"><span class="fld-l">Danh mục thu</span>${UI.tags('thu_categories', s.thu_categories, 'Thêm danh mục thu, nhấn Enter')}</div>
        </form>${saveBtn}`)}
      ${T('Lý do hoàn', 'Chọn nhanh khi bấm Bị hoàn. Lý do <b>đầu tiên</b> được hiểu là "khách cố tình phá": chọn lý do này thì web gợi ý đưa SĐT vào Sổ đỏ.', `
        <form class="form sform"><div class="full fld">${UI.tags('return_reasons', s.return_reasons || [], 'Thêm lý do, nhấn Enter')}</div></form>${saveBtn}`)}
    </div>

    <div class="spanel" data-panel="khac">
      ${T('Chrome extension (bắt đơn Ctrl+C)', 'Cài được trên <b>bao nhiêu máy cũng được</b> (ở nhà, ở công ty…): mọi máy nhập cùng địa chỉ web và mã API bên dưới, đơn đều về chung một chỗ.', `
        <div class="ext-dl">
          ${tk.extension ? `<a class="btn" href="/api/extension.zip" download>⬇ Tải extension (bản ${esc(tk.extension.version)})</a>`
            : '<span class="warn soft" style="margin:0">Bản web này chưa kèm file extension. Trên server chép lại deploy.sh mới rồi deploy lại (xem docs/4-phat-hanh-cap-nhat.md).</span>'}
        </div>
        <ol class="steps">
          <li>Giải nén file vừa tải vào một thư mục <b>cố định</b> (vd <code>D:\\quanly-don-extension</code>). Đừng để trong thư mục Tải xuống rồi xóa.</li>
          <li>Mở Chrome, vào <code>chrome://extensions</code> → bật <b>Chế độ dành cho nhà phát triển</b> (góc phải).</li>
          <li>Bấm <b>Tải tiện ích đã giải nén</b> → chọn thư mục vừa giải nén.</li>
          <li>Bấm biểu tượng extension → <b>Cài đặt</b> → dán 2 dòng bên dưới.</li>
        </ol>
        <p class="small muted" style="margin:0 0 14px">Có bản mới: tải lại file, giải nén <b>đè</b> vào đúng thư mục cũ, rồi bấm ⟳ ở <code>chrome://extensions</code>. Máy nào cũng làm như vậy.</p>
        <div class="copyrow"><label>Địa chỉ web<input readonly value="${esc(location.origin)}"></label><button class="btn sec" data-cp="${esc(location.origin)}">Chép</button></div>
        <div class="copyrow"><label>Mã API<input readonly id="tok" class="mono" value="${esc(tk.token)}" placeholder="Chưa có mã: bấm “Tạo mã mới”"></label><button class="btn sec" id="cpTok" ${tk.token ? '' : 'disabled'}>Chép</button></div>
        <div class="actions"><span class="muted small" style="margin-right:auto">Tạo mã mới thì mã cũ hết hiệu lực: <b>mọi máy</b> đang dùng mã cũ phải dán lại mã mới.</span><button class="btn sec" id="newTok">Tạo mã mới</button></div>`)}
      ${T('Sao lưu dữ liệu', 'Server tự sao lưu mỗi ngày (giữ 30 bản). Nên tải thêm 1 bản về máy thỉnh thoảng.', `
        <a class="btn sec" href="/api/backup">⬇ Tải bản sao lưu</a>`)}
      ${passwordCard()}
    </div>`;

  const showTab = (k) => {
    setState.tab = k;
    $$('.stab', root).forEach((b) => b.classList.toggle('on', b.dataset.tab === k));
    $$('.spanel', root).forEach((p) => { p.hidden = p.dataset.panel !== k; });
  };
  showTab(setState.tab);
  $('.stabs', root).addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) showTab(b.dataset.tab); });

  // mỗi khung có nút Lưu riêng, chỉ lưu các mục trong khung đó
  root.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-save]');
    if (!b) return;
    const d = formData(b.closest('.scard').querySelector('.sform'));
    if ('cost_per_unit' in d) d.cost_per_unit = OrderParser.parseMoney(d.cost_per_unit);
    b.disabled = true;
    try {
      const r = await api('PUT', '/api/settings', d);
      S.settings = r.settings;
      $('#brand').textContent = S.settings.shop_name;
      await refreshPages();
      toast('Đã lưu');
    } catch (err) { fail(err); }
    b.disabled = false;
  });
  const shop = $('#copyForm', root);
  const preview = () => {
    const d = formData(shop);
    $('#cpv').textContent = orderLine(sample, d) + '\n\nChép tất cả:\n' + ordersText([sample, { ...sample, name: 'Trần Thị Mai', phone: '0916012577', qty: 1, total: 130000 }], d);
  };
  preview();
  shop.addEventListener('change', preview);

  function moveForm(from) {
    const f = sp.khos.find((x) => x.id === from);
    const m = modal(`Chuyển đơn chờ gửi của ${f.name}`, `<form class="form" id="mvf">
        <p class="full" style="margin:0">${f.waiting} đơn <b>chờ gửi</b> của ${esc(f.name)} sẽ chuyển sang kho khác. Mã vận đơn, phí ship và ghi chú kho cũ đã nhập sẽ được xóa để kho mới không thấy. Đơn đã gửi giữ nguyên.</p>
        <label class="full">Chuyển sang<select name="to">${whOptions('', { noneLabel: '' }).replace(`<option value="${from}"`, `<option disabled value="${from}"`)}</select></label>
      </form>
      <div class="actions"><button class="btn sec" data-close>Hủy</button><button class="btn" id="mvGo">Chuyển ${f.waiting} đơn</button></div>`);
    $('#mvGo', m.el).addEventListener('click', async () => {
      const to = $('#mvf', m.el).elements.to.value;
      try {
        const r = await api('POST', '/api/kho/move', { from, to });
        toast(`Đã chuyển ${r.updated} đơn sang ${whName(Number(to))}`);
        m.close(); route();
      } catch (e) { fail(e); }
    });
  }
  sw.bind(root);
  $('#goUn')?.addEventListener('click', () => { ordState.kho = 'none'; ordState.status = 'moi'; });

  $('#newTok').addEventListener('click', async () => {
    if (!confirm('Tạo mã mới? Mã cũ sẽ hết hiệu lực: mọi máy đang cài extension phải dán lại mã mới.')) return;
    const r = await api('POST', '/api/me/api-token').catch(fail);
    if (r) { $('#tok').value = r.token; $('#cpTok').disabled = false; copyText(r.token); }
  });
  $('#cpTok').addEventListener('click', (e) => copyText($('#tok').value, e.currentTarget));
  root.addEventListener('click', (e) => { const b = e.target.closest('[data-cp]'); if (b) copyText(b.dataset.cp, b); });
  $('#newUser').addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await api('POST', '/api/users', formData(e.target)); toast('Đã tạo tài khoản'); route(); } catch (err) { fail(err); }
  });
  root.addEventListener('click', async (e) => {
    const mv = e.target.closest('[data-movesup]');
    if (mv) return moveForm(Number(mv.dataset.movesup));
    const pw = e.target.dataset.pw;
    const ac = e.target.dataset.active;
    const del = e.target.dataset.deluser;
    try {
      if (del) {
        if (!confirm(`Xóa hẳn tài khoản "${e.target.dataset.name}"? Không khôi phục được.`)) return;
        await api('DELETE', '/api/users/' + del);
        toast('Đã xóa tài khoản');
        route();
        return;
      }
      if (pw) {
        const p = prompt('Mật khẩu mới (≥ 6 ký tự):');
        if (!p) return;
        await api('PATCH', '/api/users/' + pw, { password: p });
        toast('Đã đặt lại mật khẩu');
      }
      if (ac) {
        await api('PATCH', '/api/users/' + ac, { active: e.target.dataset.v === '1' });
        route();
      }
    } catch (err) { fail(err); }
  });
  bindPassword(root);
  zaloCard();
};

// ================================================================ MESSENGER (webhook, chatbot)
VIEWS.messenger = async (root) => {
  root.innerHTML = `<h1>Messenger</h1>
    <p class="muted small" style="margin:-6px 0 14px">Nhận tin khách nhắn vào page qua webhook, bước chuẩn bị cho chatbot. Hướng dẫn từng bước: thư mục <code>docs/chatbot</code>.</p>
    <div class="card" id="metaCard" style="max-width:1100px"><h2>Messenger (thử nghiệm)</h2><div class="loading">Đang tải…</div></div>`;
  await metaCard();
};

// ================================================================ ZALO (gửi đơn cho kho)
// Trong Cài đặt: 3 khung — cài đặt chung (giãn cách, tự chuyển Đã gửi), cách 1 extension trên Zalo Web,
// cách 2 web tự gửi bằng Zalo phụ (đăng nhập QR, chọn nhóm). Lỗi của cách 2 không được che mất 2 khung kia.
async function zaloCard() {
  const box = $('#zaloCard');
  if (!box) return;
  const z = await api('GET', '/api/zalo').catch((e) => ({ loadError: e.message }));
  if (!box.isConnected) return;
  if (z.loadError) {
    box.innerHTML = `<section class="scard"><header><h2>Gửi đơn báo kho qua Zalo</h2></header><div class="scard-b"><div class="warn">${esc(z.loadError)}</div>
      <div class="actions"><button class="btn sec" id="zRetry">Thử lại</button></div></div></section>`;
    $('#zRetry', box).addEventListener('click', () => zaloCard());
    return;
  }
  const waiting = ['starting', 'qr', 'scanned'].includes(z.status);
  const logged = ['on', 'saved'].includes(z.status);
  const expired = z.status === 'expired';
  const auto = Number(S.settings.zalo_auto_shipped) || 0; // 0 giữ Chờ gửi · 1 Đã gửi · 2 Đã giao
  box.innerHTML = `
    <section class="scard"><header><h2>Khi gửi đơn báo kho qua Zalo</h2><p>Mỗi đơn là <b>1 tin</b> vào nhóm Zalo của kho. Áp dụng cho mọi cách gửi: extension trên Zalo Web, web tự gửi bằng Zalo phụ, Chép lần lượt.</p></header>
    <div class="scard-b">
      <form class="form sform zgap" onsubmit="return false">
        <div class="full fld"><span class="fld-l">Giãn cách giữa các đơn</span></div>
        <label><span>Từ <span class="opt">(giây)</span></span>
          <input name="zalo_gap_min" type="number" min="2" max="60" step="1" inputmode="numeric" value="${Number(z.gap?.min) || 3}"></label>
        <label><span>Đến <span class="opt">(giây, tối đa 60)</span></span>
          <input name="zalo_gap_max" type="number" min="2" max="60" step="1" inputmode="numeric" value="${Number(z.gap?.max) || 5}"></label>
        <div class="full zgap-est small muted"></div>
        <label class="full">Số điện thoại trong tin Zalo
          <select name="zalo_phone_format" id="zPhoneFmt">
            ${[['raw', 'Giữ nguyên 0961251352 (Zalo tự kèm danh thiếp)'], ['space', 'Cách nhóm 0961 251 352 (chỉ gửi chữ)'], ['dot', 'Dấu chấm 0961.251.352 (chỉ gửi chữ)'], ['zw', 'Viết liền 0961251352 + ký tự ẩn (chỉ gửi chữ)']]
              .map(([k, l]) => `<option value="${k}" ${(S.settings.zalo_phone_format || 'raw') === k ? 'selected' : ''}>${l}</option>`).join('')}
          </select>
          <span class="hint" style="margin:2px 0 0" id="zPhoneEx"></span></label>
        <label class="full">Báo kho xong thì đơn
          <select name="zalo_auto_shipped">
            ${[[0, 'Giữ "Chờ gửi" (chỉ gắn nhãn Đã báo Zalo)'], [1, 'Tự chuyển sang "Đã gửi"'], [2, 'Coi như xong: "Đã giao" + đã có tiền (kho tự gửi, không dùng web)']]
              .map(([v, l]) => `<option value="${v}" ${auto === v ? 'selected' : ''}>${l}</option>`).join('')}
          </select>
          <span class="hint" style="margin:2px 0 0"><b>Coi như xong:</b> báo kho xong là đơn Đã giao và tính tiền luôn (không treo ở "COD chờ về"). Khách không nhận thì đổi đơn sang <b>Hoàn</b> (trang <b>Đơn hàng</b> → tab <b>Đã giao</b> → tìm SĐT → <b>Bị hoàn</b>): web tự trừ tiền đơn đó. Đơn không còn ở Chờ gửi (vd đã Hủy) thì giữ nguyên.</span></label>
      </form>
      <div class="actions"><button class="btn" data-save>Lưu</button></div>
    </div></section>

    <section class="scard"><header><h2>Cách 1 · Extension trên Zalo Web <span class="badge st-da_giao" style="vertical-align:2px">Không cần đăng nhập ở đây</span></h2>
      <p>Extension "Bắt đơn Mess" (bản <b>2.7.1</b> trở lên) gõ từng đơn vào ô chat và gửi bằng <b>chính Zalo đang đăng nhập trên trình duyệt</b>.</p></header>
    <div class="scard-b">
      <ol class="steps" style="margin:0">
        <li>Mở <a href="https://chat.zalo.me" target="_blank" rel="noopener">chat.zalo.me</a>, bấm vào <b>nhóm kho</b>.</li>
        <li>Bấm <b>icon extension</b> trên thanh Chrome để mở bảng bên cạnh → tab <b>Gửi Zalo</b> (tự mở khi đang ở Zalo Web; số trên tab = số đơn Chờ gửi chưa báo kho).</li>
        <li>Lần đầu: gõ tên nhóm kho vào ô <b>Nhóm kho</b> để extension kiểm tra mở đúng chat.</li>
        <li>Bấm <b>Gửi N đơn vào chat đang mở</b>. Để tab Zalo mở trên màn hình trong lúc gửi.</li>
      </ol>
    </div></section>

    <section class="scard"><header><h2>Cách 2 · Web tự gửi bằng Zalo phụ</h2>
      <p>Server đăng nhập một <b>tài khoản Zalo phụ</b> (đừng dùng Zalo chính) và tự gửi khi bấm <b>Gửi Zalo kho</b> ở trang Đơn hàng, không cần mở Zalo.</p></header>
    <div class="scard-b">
      ${expired ? `<div class="warn soft" style="margin:0 0 12px">Phiên Zalo phụ đã hết hạn hoặc bị đăng xuất (thường do đăng xuất trên điện thoại, hoặc mở Zalo Web của số đó ở chỗ khác). Bấm <b>Đăng nhập lại bằng mã QR</b> rồi quét bằng Zalo phụ.</div>`
        : z.error ? `<div class="warn soft" style="margin:0 0 12px">${esc(z.error)}</div>` : ''}
      ${!logged && !waiting && !expired ? '<p class="small muted" style="margin:0 0 4px">Chưa đăng nhập. Thêm Zalo phụ vào nhóm kho trước, rồi bấm nút bên dưới.</p>' : ''}
      ${z.status === 'starting' ? '<div class="loading">Đang lấy mã QR…</div>' : ''}
      ${z.status === 'qr' ? `<div style="text-align:center"><img alt="Mã QR đăng nhập Zalo" src="data:image/png;base64,${z.qr}" style="width:220px;max-width:100%;background:#fff;padding:8px;border-radius:8px">
        <p class="small">Mở <b>Zalo phụ</b> trên điện thoại → biểu tượng <b>quét mã QR</b> → quét mã này → bấm <b>Đăng nhập</b>. Mã hết hạn sau khoảng 1 phút.</p></div>` : ''}
      ${z.status === 'scanned' ? '<div class="loading">Đã quét. Bấm <b>Đăng nhập</b> trên điện thoại…</div>' : ''}
      ${logged ? `<dl class="kv">
          <dt>Tài khoản Zalo</dt><dd><b>${esc(z.account || '(không rõ tên)')}</b> ${z.status === 'on' ? '<span class="badge st-da_giao">✓ Sẵn sàng</span>' : '<span class="badge">Đã lưu phiên</span>'}</dd>
          <dt>Nhóm nhận đơn</dt><dd>${z.group ? `<b>${esc(z.group.name)}</b>` : '<span class="neg">Chưa chọn</span>'}</dd>
        </dl>
        <div id="zGroups"></div>` : ''}
      <div class="actions">
        ${logged ? '<button class="btn sec" id="zOut" style="margin-right:auto">Đăng xuất Zalo</button><button class="btn" id="zPick">Chọn nhóm nhận đơn</button>'
          : waiting ? '<button class="btn sec" id="zCancel">Hủy</button>'
          : `${expired ? '<button class="btn sec" id="zOut" style="margin-right:auto" title="Xóa phiên cũ đã hết hạn">Xóa phiên cũ</button>' : ''}<button class="btn" id="zIn">${expired ? 'Đăng nhập lại bằng mã QR' : 'Đăng nhập Zalo bằng mã QR'}</button>`}
      </div>
      <p class="note">Cách này không chính thức: Zalo có thể đăng xuất / khóa tài khoản phụ. Khi đó dùng Cách 1, hoặc nút <b>Chép lần lượt</b> ở trang Đơn hàng.</p>
    </div></section>`;
  // ước tính thời gian gửi, cập nhật khi gõ số giây
  const gapMin = $('[name=zalo_gap_min]', box);
  const gapMax = $('[name=zalo_gap_max]', box);
  const est = () => {
    let a = Math.min(60, Math.max(2, Number(gapMin.value) || 3));
    let b = Math.min(60, Math.max(2, Number(gapMax.value) || 5));
    if (a > b) [a, b] = [b, a];
    const sec = Math.round(19 * (a + b) / 2);
    $('.zgap-est', box).textContent = `Mỗi đơn chờ ngẫu nhiên ${a === b ? a : `${a}–${b}`} giây rồi mới gửi, cho giống người gửi. Gửi 20 đơn mất khoảng ${sec < 90 ? sec + ' giây' : Math.round(sec / 60) + ' phút'}. Lo Zalo chặn thì tăng số giây lên.`;
  };
  gapMin.addEventListener('input', est);
  gapMax.addEventListener('input', est);
  est();
  // xem trước tin Zalo với kiểu SĐT đang chọn
  const fmtSel = $('#zPhoneFmt', box);
  const phEx = () => {
    const sample = { name: 'Bùi Thanh Tâm', phone: '0949047192', address: 'Xã Nghĩa Đàn, Nghệ An', qty: 2, total: 130000 };
    $('#zPhoneEx', box).textContent = 'Tin gửi: ' + orderLine(sample, { ...S.settings, zalo_phone_format: fmtSel.value }, { zalo: true }).replace(/\n/g, ' ⏎ ')
      + (fmtSel.value === 'zw' ? ' (giữa 0949, 047, 192 có ký tự ẩn, nhìn không thấy). Kho chép số này dán vào app Viettel Post thì nên thử 1 lần xem app có nhận không.' : '.')
      + ' Chỉ áp dụng cho tin gửi Zalo; nút Chép thường vẫn giữ số liền để dán vào app vận chuyển.';
  };
  fmtSel.addEventListener('change', phEx);
  phEx();
  if (waiting) {
    // đang chờ quét QR: hỏi lại trạng thái mỗi 2 giây (đang gõ số giây thì đợi, không vẽ lại mất chữ)
    const tick = () => { if (!box.isConnected) return; if (box.querySelector('.zgap')?.contains(document.activeElement)) return setTimeout(tick, 2000); zaloCard(); };
    setTimeout(tick, 2000);
  }
  $('#zIn', box)?.addEventListener('click', async (e) => {
    e.target.disabled = true;
    try { await api('POST', '/api/zalo/login'); } catch (err) { fail(err); }
    zaloCard();
  });
  $('#zCancel', box)?.addEventListener('click', async () => { await api('POST', '/api/zalo/logout').catch(fail); zaloCard(); });
  $('#zOut', box)?.addEventListener('click', async () => {
    if (!confirm('Đăng xuất Zalo khỏi web? Muốn gửi lại phải quét mã QR.')) return;
    await api('POST', '/api/zalo/logout').catch(fail);
    zaloCard();
  });
  $('#zPick', box)?.addEventListener('click', async (e) => {
    e.target.disabled = true;
    const out = $('#zGroups', box);
    out.innerHTML = '<div class="loading">Đang tải danh sách nhóm…</div>';
    try {
      const { groups } = await api('GET', '/api/zalo/groups');
      out.innerHTML = groups.length ? `<form class="form" style="margin-top:8px"><label class="full">Nhóm của kho<select id="zSel">
          ${groups.map((g) => `<option value="${esc(g.id)}" ${z.group?.id === g.id ? 'selected' : ''}>${esc(g.name)} (${g.members} người)</option>`).join('')}</select></label></form>
          <div class="actions"><button class="btn sm" id="zSave">Lưu nhóm</button></div>`
        : '<div class="warn soft">Zalo này chưa ở trong nhóm nào. Thêm Zalo phụ vào nhóm kho rồi bấm lại.</div>';
      $('#zSave', out)?.addEventListener('click', async () => {
        try { await api('POST', '/api/zalo/group', { id: $('#zSel', out).value }); toast('Đã lưu nhóm nhận đơn'); zaloCard(); } catch (err) { fail(err); }
      });
    } catch (err) { out.innerHTML = ''; fail(err); zaloCard(); }
    e.target.disabled = false;
  });
}

// Gửi tự động: mỗi đơn 1 tin, theo thứ tự đơn cũ trước. onDone(): tải lại danh sách.
async function zaloSend(list, onDone) {
  list = [...list].sort((a, b) => a.id - b.id);
  const z = await api('GET', '/api/zalo').catch(fail);
  if (!z) return;
  if (!['on', 'saved'].includes(z.status) || !z.group) {
    if (confirm('Chưa đăng nhập Zalo hoặc chưa chọn nhóm nhận đơn (Cài đặt → Gửi đơn qua Zalo).\n\nDùng "Chép lần lượt" thay thế?')) zaloCopy(list, onDone);
    return;
  }
  const again = list.filter((o) => o.zalo_sent_at).length;
  if (!confirm(`Gửi ${list.length} đơn vào nhóm "${z.group.name}", mỗi đơn 1 tin?${again ? `\n\n${again} đơn trong số này ĐÃ gửi Zalo trước đó, sẽ gửi lại.` : ''}`)) return;
  let stop = false;
  const m = modal('Gửi đơn qua Zalo', `<p id="zProg">Đang gửi…</p><div class="zbar"><i id="zBar"></i></div>
    <div class="actions"><button class="btn sec" id="zStop">Dừng</button></div>`);
  $('#zStop', m.el).addEventListener('click', () => { stop = true; m.close(); });
  let sent = 0;
  for (const o of list) {
    if (stop || !m.el.isConnected) { stop = true; break; } // bấm Dừng hoặc ✕
    $('#zProg', m.el).innerHTML = `Đang gửi đơn ${sent + 1}/${list.length}: <b>${esc(o.name)}</b><div class="small muted">Mỗi đơn cách nhau ngẫu nhiên ${z.gap?.min}–${z.gap?.max} giây (đổi ở Cài đặt → Chép & gửi Zalo)</div>`;
    $('#zBar', m.el).style.width = `${(sent / list.length) * 100}%`;
    try {
      await api('POST', '/api/zalo/send', { id: o.id, text: orderLine(o, S.settings, { zalo: true }) });
      sent++;
    } catch (e) {
      const rest = list.slice(sent);
      m.el.innerHTML = `<div class="warn">${esc(e.message)}</div><p>Đã gửi ${sent}/${list.length} đơn. Còn ${rest.length} đơn chưa gửi.</p>
        <div class="actions"><button class="btn sec" data-close>Đóng</button><button class="btn" id="zFall">Chép lần lượt ${rest.length} đơn còn lại</button></div>`;
      $('#zFall', m.el).addEventListener('click', () => { m.close(); zaloCopy(rest, onDone); });
      onDone && onDone();
      return;
    }
  }
  m.close();
  toast(stop ? `Đã dừng: gửi ${sent}/${list.length} đơn` : `Đã gửi ${sent} đơn vào nhóm Zalo`);
  onDone && onDone();
}

// Chép lần lượt (dự phòng): chép đơn 1 → bạn sang Zalo dán, gửi → quay lại web là đơn tiếp theo đã được chép sẵn.
function zaloCopy(list, onDone) {
  list = [...list].sort((a, b) => a.id - b.id);
  document.querySelector('.zseq')?.remove();
  const bar = document.createElement('div');
  bar.className = 'zseq';
  document.body.appendChild(bar);
  let i = 0;
  let left = false; // đã rời trang (sang Zalo) sau khi chép đơn hiện tại
  const done = new Set();
  const canShare = !!navigator.share && matchMedia('(pointer:coarse)').matches;
  const draw = () => {
    const o = list[i];
    bar.innerHTML = `<div><b>Đơn ${i + 1}/${list.length} đã chép:</b> ${esc(o.name)} · ${esc(o.phone)}
        <div class="small muted">${canShare ? 'Bấm <b>Chia sẻ</b> → Zalo → chọn nhóm kho → Gửi, rồi quay lại đây.' : 'Sang Zalo: <b>Ctrl+V</b>, <b>Enter</b>, rồi quay lại đây (Alt+Tab): đơn tiếp theo tự được chép.'}</div></div>
      <span class="spacer"></span>
      ${canShare ? '<button class="btn sm" data-z="share">Chia sẻ</button>' : ''}
      <button class="btn sm sec" data-z="again">Chép lại</button>
      <button class="btn sm sec" data-z="next">${i + 1 < list.length ? 'Đơn tiếp' : 'Xong'}</button>
      <button class="btn sm sec" data-z="stop">Dừng</button>`;
  };
  const copyCur = () => copyText(orderLine(list[i], S.settings, { zalo: true }), false);
  const finish = async () => {
    window.removeEventListener('blur', onBlur);
    window.removeEventListener('focus', onFocus);
    bar.remove();
    if (done.size) {
      await api('POST', '/api/zalo/mark', { ids: [...done] }).catch(fail);
      toast(`Đã chép ${done.size}/${list.length} đơn, đánh dấu đã báo kho qua Zalo`);
    }
    onDone && onDone();
  };
  const next = () => {
    done.add(list[i].id);
    left = false;
    if (++i >= list.length) return finish();
    copyCur(); draw();
  };
  const onBlur = () => { left = true; };
  const onFocus = () => { if (left) setTimeout(next, 150); }; // đợi trang lấy lại focus rồi mới ghi clipboard
  // điện thoại dùng nút Chia sẻ (bảng chia sẻ cũng làm mất focus → không tự nhảy đơn ở đây)
  if (!canShare) {
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
  }
  bar.addEventListener('click', async (e) => {
    const a = e.target.closest('[data-z]')?.dataset.z;
    if (a === 'again') copyCur();
    if (a === 'next') next();
    if (a === 'stop') finish();
    if (a === 'share') {
      try { await navigator.share({ text: orderLine(list[i], S.settings, { zalo: true }) }); next(); } catch { /* bấm hủy */ }
    }
  });
  copyCur(); draw();
}

// Thẻ kiểm tra Messenger webhook: tin Meta gửi tới + nút gửi tin trả lời thử
async function metaCard() {
  const box = $('#metaCard');
  if (!box) return;
  const r = await api('GET', '/api/meta/events').catch((e) => ({ error: e.message }));
  if (!box.isConnected) return;
  if (r.error) { box.innerHTML = `<h2>Messenger (thử nghiệm)</h2><div class="warn">${esc(r.error)}</div>`; return; }
  const ok = (v, label) => `<span class="badge ${v ? 'st-da_giao' : 'st-huy'}">${v ? '✓' : '✗'} ${label}</span>`;
  const tp = r.token_page;
  const other = tp?.id ? (r.seen_pages || []).filter((p) => p.page_id !== tp.id) : [];
  const pageName = (id) => (tp?.id === id ? tp.name : id);
  const KIND = { message: 'Khách nhắn', echo: 'Page gửi', postback: 'Bấm nút', test: 'Tin mẫu (nút Thử nghiệm)', rejected: '⚠ Bị từ chối', other: '⚠ Lạ', standby: 'Khách nhắn (standby)', verify: '✓ Xác minh URL' };
  box.innerHTML = `<h2>Messenger (thử nghiệm)</h2>
    <p class="small" style="margin-top:0">Kiểm tra app Meta có nhận / trả lời được <b>khách thật</b> không. URL gọi lại dán vào Meta → Webhooks → Page:</p>
    <form class="form"><label class="full">URL gọi lại<input readonly value="${esc(r.webhook_url)}"></label></form>
    <div style="display:flex;gap:6px;flex-wrap:wrap;margin:8px 0">${ok(r.status.verify_token, 'META_VERIFY_TOKEN')}${ok(r.status.app_secret, 'META_APP_SECRET')}${ok(r.status.page_token, 'META_PAGE_TOKEN')}</div>
    <details id="metaCfg"${r.status.verify_token && r.status.app_secret && r.status.page_token ? '' : ' open'} style="margin:4px 0 10px">
      <summary class="small" style="cursor:pointer"><b>Nhập / đổi mã Meta</b> <span class="muted">— lấy cả 3 mã từ <b>cùng một app</b></span></summary>
      <form class="form" id="metaCfgForm" style="margin-top:8px" autocomplete="off">
        ${[['verify_token', 'META_VERIFY_TOKEN', 'Chuỗi tự đặt, dán giống hệt vào ô "Xác minh mã" ở Meta → Webhooks'],
           ['app_secret', 'META_APP_SECRET', 'Cài đặt ứng dụng → Thông tin cơ bản → Khóa bí mật của ứng dụng'],
           ['page_token', 'META_PAGE_TOKEN', 'Messenger → Cài đặt API Messenger → Tạo mã (của page)']].map(([f, k, hint]) => {
          const src = r.status[f];
          const now = src ? `đang dùng ${esc(r.status.tail[f])}` : 'chưa có';
          return `<label class="full">${k} <span class="muted small">· ${now}</span>
            <input type="password" name="${f}" placeholder="${src ? 'Để trống = giữ mã đang dùng' : 'Dán mã vào đây'}" spellcheck="false">
            <span class="muted small">${hint}${src ? ` · <a href="#" data-clear="${f}">xóa mã này</a>` : ''}</span></label>`;
        }).join('')}
        <div class="actions full"><button class="btn sm" type="submit">Lưu mã</button><span class="muted small">Mã chỉ lưu trên server, không hiện lại đầy đủ.</span></div>
      </form>
    </details>
    ${tp ? (tp.error ? `<div class="warn">META_PAGE_TOKEN không dùng được: ${esc(tp.error)}</div>` : `<div class="small" style="margin:4px 0;line-height:1.7">
      ${tp.app ? `<div>Mã page thuộc app: <b>${esc(tp.app.name)}</b> <span class="mono muted">(${esc(tp.app.id)})</span></div>` : ''}
      ${tp.id ? `<div>Của page: <b>${esc(tp.name || '(không đọc được tên)')}</b> <span class="mono muted">(${esc(tp.id)})</span></div>` : ''}
      ${tp.scopes ? `<div>Quyền của mã: ${tp.scopes.map((x) => `<span class="badge${x === 'pages_messaging' ? ' st-da_giao' : ''}">${esc(x)}</span>`).join(' ')}</div>` : ''}
      </div>
      ${tp.secret_ok === false ? `<div class="warn">META_APP_SECRET đã nhập <b>không phải khóa bí mật của app ${esc(tp.app?.name || '')}</b>. Meta sẽ ký tin nhắn bằng khóa của app này nên web sẽ từ chối hết. Copy lại khóa ở Cài đặt ứng dụng → Thông tin cơ bản của đúng app này rồi dán vào ô bên trên.</div>` : ''}
      ${tp.valid === false ? '<div class="warn">Mã page đã hết hạn hoặc bị thu hồi. Tạo mã mới ở Messenger → Cài đặt API.</div>' : ''}
      ${tp.scopes && !tp.scopes.includes('pages_messaging') ? '<div class="warn">Mã page <b>thiếu quyền pages_messaging</b> nên không gửi được tin. Tạo lại mã và cho phép quyền nhắn tin.</div>' : ''}`) : ''}
    ${other.length ? `<div class="warn soft">Có tin đến từ page khác với page của mã (${other.map((p) => `<span class="mono">${esc(p.page_id)}</span>: ${p.n} tin`).join(', ')}). Mã người nhắn chỉ dùng được với đúng page họ nhắn vào, nên "Trả lời thử" các tin đó sẽ báo lỗi (#100). Muốn thử page nào thì đặt META_PAGE_TOKEN của page đó.</div>` : ''}
    ${tp?.id ? `<div class="actions" style="margin:6px 0"><button class="btn sec sm" id="metaSubs">Kiểm tra page đăng ký nhận tin</button></div><div id="metaSubsOut"></div>` : ''}
    ${r.events.some((e) => e.kind === 'standby') ? `<div class="warn soft">Có tin <b>standby</b>: page đang để một app/công cụ khác (Pancake, Botcake, ManyChat…) giữ quyền chính với hộp thư. App này chỉ xem được, chưa trả lời được. Muốn chatbot trả lời: Business Suite → Cài đặt → Hộp thư / Tin nhắn nâng cao → chọn app <b>trungsau_canxi</b> làm ứng dụng nhận tin chính.</div>` : ''}
    <div class="actions" style="margin-top:4px"><span class="muted small">${r.events.length ? `${r.events.length} tin gần nhất` : 'Chưa nhận được tin nào'}</span><span class="spacer"></span><button class="btn sec sm" id="metaReload">Tải lại</button></div>
    ${r.events.length ? `<div class="table-wrap" style="max-height:320px;overflow:auto"><table><thead><tr><th>Lúc</th><th>Page</th><th>Loại</th><th>Người</th><th>Nội dung</th><th></th></tr></thead><tbody>
      ${r.events.map((e) => `<tr><td class="small nowrap">${dt(e.at)}</td><td class="small${tp?.id && e.page_id && e.page_id !== '0' && e.page_id !== tp.id ? ' neg' : ''}">${e.page_id === '0' ? '<span class="muted">(mẫu)</span>' : esc(pageName(e.page_id))}</td><td class="small">${KIND[e.kind] || e.kind}</td><td class="mono small">${esc(e.sender_id)}</td>
        <td class="small${e.kind === 'rejected' || e.kind === 'other' ? ' neg' : ''}">${esc(e.text)}</td><td>${e.kind === 'message' && (!tp?.id || e.page_id === tp.id) ? `<button class="btn sm sec" data-reply="${esc(e.sender_id)}">Trả lời thử</button>` : ''}</td></tr>`).join('')}
      </tbody></table></div>` : ''}`;
  $('#metaReload', box).addEventListener('click', () => metaCard());
  $('#metaCfgForm', box).addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.target));
    if (!Object.values(body).some((v) => v.trim())) return toast('Chưa nhập mã nào');
    try { await api('PUT', '/api/meta/config', body); toast('Đã lưu mã Meta'); metaCard(); } catch (err) { fail(err); }
  });
  box.querySelectorAll('[data-clear]').forEach((a) => a.addEventListener('click', async (e) => {
    e.preventDefault();
    if (!confirm('Xóa mã này? Messenger sẽ ngừng chạy cho tới khi nhập mã mới.')) return;
    try { await api('PUT', '/api/meta/config', { clear: [a.dataset.clear] }); toast('Đã xóa'); metaCard(); } catch (err) { fail(err); }
  }));
  const showSubs = (s) => {
    if (s.need_metadata) {
      $('#metaSubsOut', box).innerHTML = `<div class="warn soft" style="font-size:13px;margin-bottom:8px;line-height:1.7">
        Mã page chưa có quyền <b>pages_manage_metadata</b> nên web không xem / tự đăng ký được. <b>Không bắt buộc</b> — làm 1 trong 2 cách:
        <div style="margin-top:6px"><b>Cách 1 (nhanh, làm trên Meta):</b> app <b>${esc(s.app?.name || '')}</b> → <b>Cài đặt API Messenger</b> → mục <b>Định cấu hình webhook / Tạo mã truy cập</b>, ở dòng của Trang bấm <b>Thêm đăng ký</b> (Add subscriptions) → tích <b>messages</b>, <b>messaging_postbacks</b> → Xác nhận. Xong nhắn thử vào Trang rồi bấm Tải lại.</div>
        <div style="margin-top:4px"><b>Cách 2 (để nút này dùng được):</b> app → <b>Trường hợp sử dụng</b> → Messenger → <b>Tùy chỉnh</b> → <b>Quyền</b>: thêm <b>pages_manage_metadata</b> → quay lại Cài đặt API Messenger → <b>Tạo mã</b> lại cho Trang (tích đủ quyền) → dán mã mới vào ô META_PAGE_TOKEN ở trên.</div>
      </div>`;
      return;
    }
    const mine = s.apps.find((a) => a.id === s.app.id);
    const missing = mine ? s.want.filter((f) => !mine.fields.includes(f)) : s.want;
    $('#metaSubsOut', box).innerHTML = `<div class="${mine && !missing.length ? '' : 'warn soft'}" style="font-size:13px;margin-bottom:8px">
      ${s.apps.length ? s.apps.map((a) => `<div><b>${esc(a.name || a.id)}</b>${a.id === s.app.id ? ' <span class="badge st-da_giao">app này</span>' : ' <span class="badge">app khác</span>'}: ${a.fields.length ? esc(a.fields.join(', ')) : '<i>không nhận trường nào</i>'}</div>`).join('') : '<div>Page <b>chưa đăng ký app nào</b> nhận tin.</div>'}
      ${mine && !missing.length ? '<div style="margin-top:6px">✓ Page đã đăng ký đủ cho app này.</div>'
        : `<div style="margin-top:6px">App này ${mine ? `còn thiếu: <b>${esc(missing.join(', '))}</b>` : '<b>chưa được page đăng ký</b>'}.</div><button class="btn sm" id="metaSubDo" style="margin-top:6px">Đăng ký page nhận tin cho app này</button>`}
    </div>`;
    $('#metaSubDo', box)?.addEventListener('click', async (e) => {
      e.target.disabled = true;
      try { showSubs(await api('POST', '/api/meta/subscribe')); toast('Đã đăng ký. Nhắn thử vào page rồi bấm Tải lại.'); } catch (err) { fail(err); e.target.disabled = false; }
    });
  };
  $('#metaSubs', box)?.addEventListener('click', async (e) => {
    e.target.disabled = true;
    try { showSubs(await api('GET', '/api/meta/subscriptions')); } catch (err) { fail(err); } finally { e.target.disabled = false; }
  });
  if (box.dataset.bound) return; // thẻ được vẽ lại nhiều lần, chỉ gắn sự kiện 1 lần
  box.dataset.bound = '1';
  box.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-reply]');
    if (!b) return;
    const text = prompt('Nội dung gửi thử cho người này:', 'Shop đã nhận được tin nhắn của bạn ạ (tin tự động thử nghiệm).');
    if (!text) return;
    b.disabled = true;
    try { await api('POST', '/api/meta/test-reply', { sender_id: b.dataset.reply, text }); toast('Đã gửi. Người đó nhận được là app trả lời được khách này.'); setTimeout(metaCard, 1500); }
    catch (err) { fail(err); b.disabled = false; }
  });
}

function passwordCard() {
  return `<section class="scard"><header><h2>Đổi mật khẩu của bạn</h2></header><div class="scard-b">
    <form class="form" id="pwForm">
      <label>Mật khẩu hiện tại<input type="password" name="old_password" autocomplete="current-password" required></label>
      <label>Mật khẩu mới<input type="password" name="new_password" autocomplete="new-password" required></label>
    </form>
    <div class="actions"><button class="btn" id="pwSave">Đổi mật khẩu</button></div></div></section>`;
}
function bindPassword(root) {
  $('#pwSave', root).addEventListener('click', async () => {
    try {
      await api('POST', '/api/me/password', formData($('#pwForm', root)));
      toast('Đã đổi mật khẩu');
      $('#pwForm', root).reset();
    } catch (e) { fail(e); }
  });
}

VIEWS.account = async (root) => {
  root.innerHTML = `<h1>Tài khoản</h1><div style="max-width:460px">${passwordCard()}</div>`;
  bindPassword(root);
};

boot();
