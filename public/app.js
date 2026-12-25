'use strict';
// Single page front end. Every screen is drawn by a render function, and every write goes through
// the API and redraws in place: no full page reloads.

const state = {
  lang: localStorage.getItem('rp_lang') || 'ar',
  user: null,
  route: '#/dashboard',
  data: {},
};

const DICTIONARY = window.DICT;

function t(key) {
  const table = DICTIONARY[state.lang] || DICTIONARY.ar;
  return table[key] || (DICTIONARY.en && DICTIONARY.en[key]) || key;
}

function esc(value) {
  return String(value === null || value === undefined ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function money(value) {
  if (value === null || value === undefined) return '—';
  const amount = Number(value);
  // Western digits and a dot decimal in both languages: the prices sit in a column next to dates and
  // counts that are already written that way, and the Arabic-Indic form is wider and clips the column.
  const text = Number.isFinite(amount)
    ? amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : '—';
  // Kept left to right inside the line so a minus sign and the currency do not swap sides in Arabic.
  return '<bdi dir="ltr">' + esc(text) + '</bdi> ' + esc(t('currency'));
}

// dd/mm/yyyy in both languages. ICU's ar-EG short pattern puts the month first, which reads as a US date
// inside an Arabic screen, and the isolate keeps the time after the date in a right-to-left line.
function when(iso) {
  if (!iso) return t('never');
  const date = new Date(iso);
  if (isNaN(date.getTime())) return t('never');
  function pad(n) { return String(n).padStart(2, '0'); }
  return '\u2066' + pad(date.getDate()) + '/' + pad(date.getMonth() + 1) + '/' + date.getFullYear() +
    ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes()) + '\u2069';
}

async function api(path, options) {
  const opts = Object.assign({ method: 'GET', headers: {} }, options || {});
  if (opts.body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(opts.body);
  }
  const response = await fetch('/api' + path, opts);
  let payload = null;
  try { payload = await response.json(); } catch (error) { payload = null; }
  if (!response.ok) {
    const code = payload && payload.error ? payload.error.code : 'failed';
    const error = new Error(code);
    error.code = code;
    error.status = response.status;
    throw error;
  }
  return payload;
}

function toast(message) {
  const element = document.getElementById('toast');
  element.textContent = message;
  element.classList.remove('hidden');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(function () { element.classList.add('hidden'); }, 2600);
}

function can(permission) {
  return !!(state.user && state.user.permissions && state.user.permissions.includes(permission));
}

function go(route) {
  if (location.hash === route) {
    render();
  } else {
    location.hash = route;
  }
}

// Shell ----------------------------------------------------------------------
const NAV = [
  { route: '#/dashboard', label: 'dashboard' },
  { route: '#/products', label: 'products' },
  { route: '#/competitors', label: 'competitors' },
  { route: '#/watches', label: 'watches' },
  { route: '#/alerts', label: 'alerts' },
  { route: '#/settings', label: 'settings' },
];

function shell(content) {
  const active = state.route;
  return (
    '<div class="flex min-h-screen">' +
    '<aside class="w-60 shrink-0 border-e border-slate-200 bg-white p-4">' +
    '<div class="mb-6">' +
    '<div class="text-lg font-bold text-teal-800">' + esc(t('appName')) + '</div>' +
    '<div class="text-xs text-slate-500">' + esc(state.user ? state.user.businessName : '') + '</div>' +
    '</div>' +
    '<nav class="space-y-1">' +
    NAV.map(function (item) {
      return '<a href="' + item.route + '" class="nav-link ' + (active === item.route ? 'nav-link-active' : '') + '">' + esc(t(item.label)) + '</a>';
    }).join('') +
    '</nav>' +
    '<div class="mt-8 border-t border-slate-200 pt-4 text-xs text-slate-500">' +
    '<div class="mb-2">' + esc(state.user ? state.user.name : '') + ' · ' + esc(state.user ? state.user.role : '') + '</div>' +
    '<button id="lang-toggle" class="btn-ghost w-full">' + (state.lang === 'ar' ? 'English' : 'العربية') + '</button>' +
    '<button id="logout" class="btn-ghost mt-2 w-full">' + esc(t('logout')) + '</button>' +
    '</div>' +
    '</aside>' +
    '<main class="flex-1 p-6">' + content + '</main>' +
    '</div>'
  );
}

function kpi(labelKey, value, route) {
  return (
    '<button class="kpi text-start" data-go="' + route + '">' +
    '<div class="kpi-label">' + esc(t(labelKey)) + '</div>' +
    '<div class="kpi-value">' + esc(value) + '</div>' +
    '</button>'
  );
}

// Screens --------------------------------------------------------------------
function loginScreen(message) {
  return (
    '<div class="flex min-h-screen items-center justify-center p-6">' +
    '<div class="card w-full max-w-md card-pad">' +
    '<div class="mb-1 text-xl font-bold text-teal-800">' + esc(t('appName')) + '</div>' +
    '<div class="mb-5 text-sm text-slate-500">' + esc(t('tagline')) + '</div>' +
    '<form id="login-form" class="space-y-3">' +
    '<div><label class="label">' + esc(t('email')) + '</label><input class="input" name="email" type="email" autocomplete="username" required /></div>' +
    '<div><label class="label">' + esc(t('password')) + '</label><input class="input" name="password" type="password" autocomplete="current-password" required /></div>' +
    (message ? '<div class="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">' + esc(message) + '</div>' : '') +
    '<button class="btn-primary w-full" type="submit">' + esc(t('signIn')) + '</button>' +
    '</form>' +
    '</div>' +
    '</div>'
  );
}

function dashboardScreen() {
  const data = state.data.dashboard || { summary: {}, positions: [], alerts: [] };
  const summary = data.summary || {};
  return (
    '<h1 class="mb-4 text-xl font-bold">' + esc(t('dashboard')) + '</h1>' +
    '<div class="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-5">' +
    kpi('kpiProducts', summary.products || 0, '#/watches') +
    kpi('kpiCheaper', summary.cheaperThanMarket || 0, '#/watches') +
    kpi('kpiDearer', summary.dearerThanMarket || 0, '#/watches') +
    kpi('kpiOutOfStock', summary.outOfStock || 0, '#/watches') +
    kpi('kpiAlerts', summary.unreadAlerts || 0, '#/alerts') +
    '</div>' +
    '<div class="card mb-6">' +
    '<div class="card-pad border-b border-slate-200"><h2 class="font-semibold">' + esc(t('position')) + '</h2></div>' +
    (data.positions && data.positions.length
      ? '<table class="table"><thead><tr>' +
        '<th>' + esc(t('product')) + '</th><th>' + esc(t('ourPrice')) + '</th><th>' + esc(t('marketMedian')) + '</th>' +
        '<th>' + esc(t('difference')) + '</th><th>' + esc(t('margin')) + '</th><th>' + esc(t('undercut')) + '</th></tr></thead><tbody>' +
        data.positions.map(function (row) {
          const dearer = row.difference > 0;
          return '<tr>' +
            '<td class="font-medium">' + esc(row.product) + '</td>' +
            '<td>' + money(row.ourPrice) + '</td>' +
            '<td>' + money(row.marketMedian) + '</td>' +
            '<td class="' + (dearer ? 'text-rose-600' : 'text-emerald-600') + '">' + money(row.difference) + '</td>' +
            '<td>' + money(row.margin) + ' <span class="text-xs text-slate-400">' + esc(row.marginPercent) + '%</span></td>' +
            '<td>' + (row.undercutPercent === null ? '—' : '<bdi dir="ltr">' + esc(row.undercutPercent) + '%</bdi>') + '</td>' +
            '</tr>';
        }).join('') +
        '</tbody></table>'
      : '<div class="card-pad text-sm text-slate-500">' + esc(t('noPositions')) + '</div>') +
    '</div>' +
    '<div class="card">' +
    '<div class="card-pad border-b border-slate-200"><h2 class="font-semibold">' + esc(t('recentAlerts')) + '</h2></div>' +
    (data.alerts && data.alerts.length ? alertsTable(data.alerts) : '<div class="card-pad text-sm text-slate-500">' + esc(t('noAlerts')) + '</div>') +
    '</div>'
  );
}

function alertsTable(alerts) {
  return (
    '<table class="table"><thead><tr><th>' + esc(t('product')) + '</th><th>' + esc(t('status')) + '</th><th></th><th></th></tr></thead><tbody>' +
    alerts.map(function (alert) {
      const params = alert.params || {};
      const label = alert.kind === 'out_of_stock' ? t('outOfStock')
        : (params.delta < 0 ? t('priceDown') : t('priceUp'));
      const detail = alert.kind === 'out_of_stock' ? ''
        : money(params.from) + ' → ' + money(params.to);
      return '<tr>' +
        '<td class="font-medium">' + esc(alert.product || '—') + '</td>' +
        '<td><span class="pill ' + (alert.severity === 'urgent' ? 'bg-rose-100 text-rose-700' : 'bg-slate-100 text-slate-600') + '">' + esc(label) + '</span> ' + detail + '</td>' +
        '<td class="text-xs text-slate-400">' + esc(alert.competitor || '') + '</td>' +
        '<td class="text-xs text-slate-400">' + esc(when(alert.at)) + '</td>' +
        '</tr>';
    }).join('') +
    '</tbody></table>'
  );
}

function productsScreen() {
  const products = (state.data.products && state.data.products.products) || [];
  return (
    '<div class="mb-4 flex items-center justify-between"><h1 class="text-xl font-bold">' + esc(t('products')) + '</h1>' +
    (can('write') ? '<button class="btn-primary" data-go="#/products/new">' + esc(t('addProduct')) + '</button>' : '') +
    '</div>' +
    (state.data.showProductForm ? productForm() : '') +
    '<div class="card">' +
    (products.length
      ? '<table class="table"><thead><tr><th>' + esc(t('sku')) + '</th><th>' + esc(t('name')) + '</th><th>' + esc(t('cost')) + '</th><th>' + esc(t('price')) + '</th><th>' + esc(t('margin')) + '</th></tr></thead><tbody>' +
        products.map(function (product) {
          return '<tr><td>' + esc(product.sku) + '</td><td class="font-medium">' + esc(product.name) + '<div class="text-xs text-slate-400">' + esc(product.nameAr) + '</div></td>' +
            '<td>' + money(product.cost) + '</td><td>' + money(product.price) + '</td><td>' + money(product.margin) + '</td></tr>';
        }).join('') + '</tbody></table>'
      : '<div class="card-pad text-sm text-slate-500">' + esc(t('noProducts')) + '</div>') +
    '</div>'
  );
}

function productForm() {
  return (
    '<form id="product-form" class="card card-pad mb-4 grid grid-cols-2 gap-3 lg:grid-cols-3">' +
    '<div><label class="label">' + esc(t('sku')) + '</label><input class="input" name="sku" required /></div>' +
    '<div><label class="label">' + esc(t('name')) + '</label><input class="input" name="name" required /></div>' +
    '<div><label class="label">' + esc(t('nameAr')) + '</label><input class="input" name="name_ar" /></div>' +
    '<div><label class="label">' + esc(t('cost')) + '</label><input class="input" name="cost" inputmode="decimal" required /></div>' +
    '<div><label class="label">' + esc(t('price')) + '</label><input class="input" name="price" inputmode="decimal" required /></div>' +
    '<div class="flex items-end gap-2"><button class="btn-primary" type="submit">' + esc(t('save')) + '</button>' +
    '<button class="btn-ghost" type="button" data-go="#/products">' + esc(t('cancel')) + '</button></div>' +
    '</form>'
  );
}

function competitorsScreen() {
  const competitors = (state.data.competitors && state.data.competitors.competitors) || [];
  return (
    '<div class="mb-4 flex items-center justify-between"><h1 class="text-xl font-bold">' + esc(t('competitors')) + '</h1>' +
    (can('write') ? '<button class="btn-primary" data-go="#/competitors/new">' + esc(t('addCompetitor')) + '</button>' : '') +
    '</div>' +
    (state.data.showCompetitorForm
      ? '<form id="competitor-form" class="card card-pad mb-4 grid grid-cols-2 gap-3">' +
        '<div><label class="label">' + esc(t('name')) + '</label><input class="input" name="name" required /></div>' +
        '<div><label class="label">' + esc(t('site')) + '</label><input class="input" name="site" placeholder="example.com" /></div>' +
        '<div class="col-span-2 flex gap-2"><button class="btn-primary" type="submit">' + esc(t('save')) + '</button>' +
        '<button class="btn-ghost" type="button" data-go="#/competitors">' + esc(t('cancel')) + '</button></div>' +
        '</form>'
      : '') +
    '<div class="card">' +
    (competitors.length
      ? '<table class="table"><thead><tr><th>' + esc(t('name')) + '</th><th>' + esc(t('site')) + '</th></tr></thead><tbody>' +
        competitors.map(function (competitor) {
          return '<tr><td class="font-medium">' + esc(competitor.name) + '</td><td class="text-slate-500">' + esc(competitor.site) + '</td></tr>';
        }).join('') + '</tbody></table>'
      : '<div class="card-pad text-sm text-slate-500">' + esc(t('noCompetitors')) + '</div>') +
    '</div>'
  );
}

function watchesScreen() {
  const watches = (state.data.watches && state.data.watches.watches) || [];
  const products = (state.data.products && state.data.products.products) || [];
  const competitors = (state.data.competitors && state.data.competitors.competitors) || [];
  return (
    '<div class="mb-4 flex items-center justify-between"><h1 class="text-xl font-bold">' + esc(t('watches')) + '</h1>' +
    '<div class="flex gap-2">' +
    (can('write') ? '<button id="check-now" class="btn-ghost">' + esc(t('checkNow')) + '</button>' : '') +
    '<a class="btn-ghost" href="/api/export/prices.csv">' + esc(t('exportCsv')) + '</a>' +
    (can('write') ? '<button class="btn-primary" data-go="#/watches/new">' + esc(t('addWatch')) + '</button>' : '') +
    '</div></div>' +
    (state.data.showWatchForm
      ? '<form id="watch-form" class="card card-pad mb-4 grid grid-cols-2 gap-3">' +
        '<div><label class="label">' + esc(t('chooseProduct')) + '</label><select class="input" name="product_id">' +
        products.map(function (product) { return '<option value="' + esc(product.id) + '">' + esc(product.name) + '</option>'; }).join('') +
        '</select></div>' +
        '<div><label class="label">' + esc(t('chooseCompetitor')) + '</label><select class="input" name="competitor_id">' +
        competitors.map(function (competitor) { return '<option value="' + esc(competitor.id) + '">' + esc(competitor.name) + '</option>'; }).join('') +
        '</select></div>' +
        '<div class="col-span-2"><label class="label">' + esc(t('url')) + '</label><input class="input" name="url" placeholder="https://" /></div>' +
        '<div class="col-span-2 flex gap-2"><button class="btn-primary" type="submit">' + esc(t('save')) + '</button>' +
        '<button class="btn-ghost" type="button" data-go="#/watches">' + esc(t('cancel')) + '</button></div>' +
        '</form>'
      : '') +
    '<div class="card">' +
    (watches.length
      ? '<table class="table"><thead><tr><th>' + esc(t('product')) + '</th><th>' + esc(t('competitors')) + '</th>' +
        '<th>' + esc(t('ourPrice')) + '</th><th>' + esc(t('rivalPrice')) + '</th><th>' + esc(t('lastSeen')) + '</th><th></th></tr></thead><tbody>' +
        watches.map(function (watch) {
          return '<tr>' +
            '<td class="font-medium">' + esc(watch.productName) + '</td>' +
            '<td>' + esc(watch.competitorName) + '</td>' +
            '<td>' + money(watch.ourPrice) + '</td>' +
            '<td>' + money(watch.lastPrice) + '</td>' +
            '<td class="text-xs text-slate-400">' + esc(when(watch.lastSeenAt)) + '</td>' +
            '<td class="flex gap-2">' + '<button class="btn-ghost" data-history="' + esc(watch.id) + '">' + esc(t('history')) + '</button>' +
            (can('write') ? '<button class="btn-ghost" data-capture="' + esc(watch.id) + '">' + esc(t('capture')) + '</button>' : '') + '</td>' +
            '</tr>';
        }).join('') + '</tbody></table>'
      : '<div class="card-pad text-sm text-slate-500">' + esc(t('noWatches')) + '</div>') +
    '</div>' +
    '<form id="capture-form" class="card card-pad mt-4 hidden grid grid-cols-3 gap-3">' +
    '<div class="col-span-3 text-sm font-semibold" id="capture-title"></div>' +
    '<div><label class="label">' + esc(t('price')) + '</label><input class="input" name="price" inputmode="decimal" /></div>' +
    '<div class="flex items-end gap-2"><button class="btn-primary" type="submit">' + esc(t('save')) + '</button></div>' +
    '</form>' +
    '<div id="history-panel" class="card mt-4 hidden"></div>'
  );
}

function sparkline(points) {
  if (!points.length) return '';
  const width = 720;
  const height = 140;
  const prices = points.map(function (point) { return point.price; });
  const min = Math.min.apply(null, prices);
  const max = Math.max.apply(null, prices);
  const span = max - min || 1;
  const step = points.length > 1 ? width / (points.length - 1) : width;
  const path = points.map(function (point, index) {
    const x = Math.round(index * step);
    const y = Math.round(height - ((point.price - min) / span) * (height - 20) - 10);
    return (index === 0 ? 'M' : 'L') + x + ' ' + y;
  }).join(' ');
  return '<svg viewBox="0 0 ' + width + ' ' + height + '" class="w-full h-36" preserveAspectRatio="none">' +
    '<path d="' + path + '" fill="none" stroke="#0f766e" stroke-width="2" /></svg>' +
    '<div class="flex justify-between text-xs text-slate-400"><span>' + money(min) + '</span><span>' + money(max) + '</span></div>';
}

function historyPanel(points) {
  const ordered = points.slice().reverse();
  const shown = points.slice(0, 12);
  return '<div class="card-pad border-b border-slate-200 flex items-center justify-between"><h2 class="font-semibold">' + esc(t('priceOverTime')) + '</h2>' +
    '<button class="btn-ghost" id="history-close">' + esc(t('close')) + '</button></div>' +
    '<div class="card-pad">' + sparkline(ordered) + '</div>' +
    '<table class="table"><thead><tr><th>' + esc(t('price')) + '</th><th>' + esc(t('status')) + '</th><th>' + esc(t('lastSeen')) + '</th></tr></thead><tbody>' +
    shown.map(function (point) {
      return '<tr><td>' + money(point.price) + '</td><td class="text-slate-500">' + esc(point.source) + '</td><td class="text-xs text-slate-400">' + esc(when(point.at)) + '</td></tr>';
    }).join('') + '</tbody></table>' +
    (points.length > shown.length
      ? '<div class="card-pad text-xs text-slate-500">' + esc(points.length) + ' / ' + esc(shown.length) + '</div>'
      : '');
}

function alertsScreen() {
  const alerts = (state.data.alerts && state.data.alerts.alerts) || [];
  return (
    '<h1 class="mb-4 text-xl font-bold">' + esc(t('alerts')) + '</h1>' +
    '<div class="card">' +
    (alerts.length
      ? '<table class="table"><thead><tr><th>' + esc(t('product')) + '</th><th>' + esc(t('status')) + '</th><th></th><th></th><th></th></tr></thead><tbody>' +
        alerts.map(function (alert) {
          const params = alert.params || {};
          const label = alert.kind === 'out_of_stock' ? t('outOfStock') : (params.delta < 0 ? t('priceDown') : t('priceUp'));
          const detail = alert.kind === 'out_of_stock' ? '' : money(params.from) + ' → ' + money(params.to);
          return '<tr class="' + (alert.read ? 'opacity-60' : '') + '">' +
            '<td class="font-medium">' + esc(alert.product || '—') + '</td>' +
            '<td><span class="pill ' + (alert.severity === 'urgent' ? 'bg-rose-100 text-rose-700' : 'bg-slate-100 text-slate-600') + '">' + esc(label) + '</span> ' + detail + '</td>' +
            '<td class="text-xs text-slate-400">' + esc(alert.competitor || '') + '</td>' +
            '<td class="text-xs text-slate-400">' + esc(when(alert.at)) + '</td>' +
            '<td>' + (alert.read || !can('write') ? '' : '<button class="btn-ghost" data-read="' + esc(alert.id) + '">' + esc(t('markRead')) + '</button>') + '</td>' +
            '</tr>';
        }).join('') + '</tbody></table>'
      : '<div class="card-pad text-sm text-slate-500">' + esc(t('noAlerts')) + '</div>') +
    '</div>'
  );
}

function settingsScreen() {
  const users = (state.data.users && state.data.users.users) || [];
  return (
    '<h1 class="mb-4 text-xl font-bold">' + esc(t('settings')) + '</h1>' +
    (can('settings')
      ? '<form id="settings-form" class="card card-pad mb-6 grid grid-cols-3 gap-3">' +
        '<div><label class="label">' + esc(t('shopName')) + '</label><input class="input" name="name" value="' + esc(state.user.businessName) + '" /></div>' +
        '<div><label class="label">' + esc(t('language')) + '</label><select class="input" name="lang">' +
        '<option value="ar"' + (state.user.lang === 'ar' ? ' selected' : '') + '>العربية</option>' +
        '<option value="en"' + (state.user.lang === 'en' ? ' selected' : '') + '>English</option></select></div>' +
        '<div><label class="label">' + esc(t('checkHours')) + '</label><input class="input" name="check_hours" inputmode="numeric" value="24" /></div>' +
        '<div class="col-span-3"><button class="btn-primary" type="submit">' + esc(t('save')) + '</button></div>' +
        '</form>'
      : '') +
    (can('users')
      ? '<div class="card mb-6"><div class="card-pad border-b border-slate-200 flex items-center justify-between">' +
        '<h2 class="font-semibold">' + esc(t('users')) + '</h2>' +
        '<button class="btn-primary" data-go="#/settings/new">' + esc(t('addUser')) + '</button></div>' +
        (state.data.showUserForm
          ? '<form id="user-form" class="card-pad grid grid-cols-4 gap-3 border-b border-slate-100">' +
            '<div><label class="label">' + esc(t('name')) + '</label><input class="input" name="name" required /></div>' +
            '<div><label class="label">' + esc(t('email')) + '</label><input class="input" name="email" type="email" required /></div>' +
            '<div><label class="label">' + esc(t('password')) + '</label><input class="input" name="password" type="password" required /></div>' +
            '<div><label class="label">' + esc(t('role')) + '</label><select class="input" name="role">' +
            '<option value="viewer">' + esc(t('viewer')) + '</option>' +
            '<option value="manager">' + esc(t('manager')) + '</option>' +
            '<option value="owner">' + esc(t('owner')) + '</option></select></div>' +
            '<div class="col-span-4 flex gap-2"><button class="btn-primary" type="submit">' + esc(t('save')) + '</button>' +
            '<button class="btn-ghost" type="button" data-go="#/settings">' + esc(t('cancel')) + '</button></div>' +
            '</form>'
          : '') +
        '<table class="table"><thead><tr><th>' + esc(t('name')) + '</th><th>' + esc(t('email')) + '</th><th>' + esc(t('role')) + '</th><th>' + esc(t('active')) + '</th></tr></thead><tbody>' +
        users.map(function (user) {
          return '<tr><td class="font-medium">' + esc(user.name) + '</td><td class="text-slate-500">' + esc(user.email) + '</td>' +
            '<td><select class="input" data-role="' + esc(user.id) + '">' +
            ['owner', 'manager', 'viewer'].map(function (role) {
              return '<option value="' + role + '"' + (user.role === role ? ' selected' : '') + '>' + esc(t(role)) + '</option>';
            }).join('') + '</select></td>' +
            '<td><input type="checkbox" data-active="' + esc(user.id) + '"' + (user.active ? ' checked' : '') + ' /></td></tr>';
        }).join('') + '</tbody></table></div>'
      : '') +
    '<div class="card card-pad space-y-2 text-sm">' +
    '<div><span class="text-slate-500">' + esc(t('email')) + ': </span>' + esc(state.user.email) + '</div>' +
    '<div><span class="text-slate-500">' + esc(t('currency')) + ': </span>' + esc(state.user.currency) + '</div>' +
    '<div><span class="text-slate-500">' + esc(t('status')) + ': </span>' + esc(t(state.user.role)) + '</div>' +
    '</div>'
  );
}

// Rendering and events --------------------------------------------------------
function render() {
  const app = document.getElementById('app');
  document.documentElement.lang = state.lang;
  document.documentElement.dir = state.lang === 'ar' ? 'rtl' : 'ltr';

  if (!state.user) {
    app.innerHTML = loginScreen(state.loginError);
    bindLogin();
    return;
  }

  let screen = dashboardScreen;
  if (state.route === '#/products' || state.route === '#/products/new') screen = productsScreen;
  else if (state.route === '#/competitors' || state.route === '#/competitors/new') screen = competitorsScreen;
  else if (state.route === '#/watches' || state.route === '#/watches/new') screen = watchesScreen;
  else if (state.route === '#/alerts') screen = alertsScreen;
  else if (state.route === '#/settings' || state.route === '#/settings/new') screen = settingsScreen;

  state.data.showProductForm = state.route === '#/products/new';
  state.data.showCompetitorForm = state.route === '#/competitors/new';
  state.data.showWatchForm = state.route === '#/watches/new';
  state.data.showUserForm = state.route === '#/settings/new';

  app.innerHTML = shell(screen());
  bindShell();
  bindScreen();
}

function bindShell() {
  const langButton = document.getElementById('lang-toggle');
  if (langButton) langButton.addEventListener('click', function () {
    state.lang = state.lang === 'ar' ? 'en' : 'ar';
    localStorage.setItem('rp_lang', state.lang);
    render();
  });
  const logout = document.getElementById('logout');
  if (logout) logout.addEventListener('click', async function () {
    await api('/auth/logout', { method: 'POST' });
    state.user = null;
    state.data = {};
    render();
  });
}

function bindScreen() {
  document.querySelectorAll('[data-go]').forEach(function (element) {
    element.addEventListener('click', function () { go(element.getAttribute('data-go')); });
  });

  const loginForm = document.getElementById('login-form');
  if (loginForm) loginForm.addEventListener('submit', async function (event) {
    event.preventDefault();
    const form = new FormData(loginForm);
    try {
      const result = await api('/auth/login', { method: 'POST', body: { email: form.get('email'), password: form.get('password') } });
      state.user = result.user;
      state.loginError = null;
      await loadAll();
      go('#/dashboard');
    } catch (error) {
      state.loginError = error.code === 'account_locked' ? t('accountLocked') : t('badCredentials');
      render();
    }
  });

  const productForm = document.getElementById('product-form');
  if (productForm) productForm.addEventListener('submit', async function (event) {
    event.preventDefault();
    const form = new FormData(productForm);
    try {
      await api('/products', {
        method: 'POST',
        body: { sku: form.get('sku'), name: form.get('name'), name_ar: form.get('name_ar'), cost: form.get('cost'), price: form.get('price') },
      });
      toast(t('saved'));
      await loadAll();
      go('#/products');
    } catch (error) { toast(t('failed') + ': ' + error.code); }
  });

  const competitorForm = document.getElementById('competitor-form');
  if (competitorForm) competitorForm.addEventListener('submit', async function (event) {
    event.preventDefault();
    const form = new FormData(competitorForm);
    try {
      await api('/competitors', { method: 'POST', body: { name: form.get('name'), site: form.get('site') } });
      toast(t('saved'));
      await loadAll();
      go('#/competitors');
    } catch (error) { toast(t('failed') + ': ' + error.code); }
  });

  const watchForm = document.getElementById('watch-form');
  if (watchForm) watchForm.addEventListener('submit', async function (event) {
    event.preventDefault();
    const form = new FormData(watchForm);
    try {
      await api('/watches', {
        method: 'POST',
        body: { product_id: Number(form.get('product_id')), competitor_id: Number(form.get('competitor_id')), url: form.get('url') },
      });
      toast(t('saved'));
      await loadAll();
      go('#/watches');
    } catch (error) { toast(t('failed') + ': ' + error.code); }
  });

  document.querySelectorAll('[data-capture]').forEach(function (button) {
    button.addEventListener('click', function () {
      const form = document.getElementById('capture-form');
      form.classList.remove('hidden');
      form.dataset.watch = button.getAttribute('data-capture');
      document.getElementById('capture-title').textContent = t('captureHint');
      form.querySelector('input[name="price"]').focus();
    });
  });

  const captureForm = document.getElementById('capture-form');
  if (captureForm) captureForm.addEventListener('submit', async function (event) {
    event.preventDefault();
    const form = new FormData(captureForm);
    try {
      const result = await api('/watches/' + captureForm.dataset.watch + '/capture', { method: 'POST', body: { price: form.get('price') } });
      toast(result.alert ? t('priceDown') : t('saved'));
      await loadAll();
      render();
    } catch (error) { toast(t('failed') + ': ' + error.code); }
  });

  const checkNow = document.getElementById('check-now');
  if (checkNow) checkNow.addEventListener('click', async function () {
    checkNow.disabled = true;
    try {
      const result = await api('/checks/run', { method: 'POST' });
      toast(t('checked') + ': ' + result.checked + ' · ' + t('changed') + ': ' + result.changed);
      await loadAll();
      render();
    } catch (error) { toast(t('failed') + ': ' + error.code); }
    finally { const again = document.getElementById('check-now'); if (again) again.disabled = false; }
  });

  document.querySelectorAll('[data-history]').forEach(function (button) {
    button.addEventListener('click', async function () {
      try {
        const result = await api('/watches/' + button.getAttribute('data-history') + '/history');
        const panel = document.getElementById('history-panel');
        panel.innerHTML = historyPanel(result.history);
        panel.classList.remove('hidden');
        const close = document.getElementById('history-close');
        if (close) close.addEventListener('click', function () { panel.classList.add('hidden'); });
      } catch (error) { toast(t('failed') + ': ' + error.code); }
    });
  });

  const settingsForm = document.getElementById('settings-form');
  if (settingsForm) settingsForm.addEventListener('submit', async function (event) {
    event.preventDefault();
    const form = new FormData(settingsForm);
    try {
      const result = await api('/settings', { method: 'PATCH', body: { name: form.get('name'), lang: form.get('lang'), check_hours: Number(form.get('check_hours')) } });
      state.user.businessName = result.settings.name;
      state.user.lang = result.settings.lang;
      toast(t('saved'));
      render();
    } catch (error) { toast(t('failed') + ': ' + error.code); }
  });

  const userForm = document.getElementById('user-form');
  if (userForm) userForm.addEventListener('submit', async function (event) {
    event.preventDefault();
    const form = new FormData(userForm);
    try {
      await api('/users', { method: 'POST', body: { name: form.get('name'), email: form.get('email'), password: form.get('password'), role: form.get('role') } });
      toast(t('saved'));
      await loadAll();
      go('#/settings');
    } catch (error) { toast(t('failed') + ': ' + error.code); }
  });

  document.querySelectorAll('[data-role]').forEach(function (select) {
    select.addEventListener('change', async function () {
      try {
        await api('/users/' + select.getAttribute('data-role'), { method: 'PATCH', body: { role: select.value } });
        toast(t('saved'));
        await loadAll();
        render();
      } catch (error) { toast(error.code === 'last_owner' ? t('lastOwner') : t('failed') + ': ' + error.code); await loadAll(); render(); }
    });
  });

  document.querySelectorAll('[data-active]').forEach(function (box) {
    box.addEventListener('change', async function () {
      try {
        await api('/users/' + box.getAttribute('data-active'), { method: 'PATCH', body: { active: box.checked } });
        toast(t('saved'));
        await loadAll();
        render();
      } catch (error) { toast(error.code === 'last_owner' ? t('lastOwner') : t('failed') + ': ' + error.code); await loadAll(); render(); }
    });
  });

  document.querySelectorAll('[data-read]').forEach(function (button) {
    button.addEventListener('click', async function () {
      try {
        await api('/alerts/' + button.getAttribute('data-read') + '/read', { method: 'POST' });
        await loadAll();
        render();
      } catch (error) { toast(t('failed') + ': ' + error.code); }
    });
  });
}

async function loadAll() {
  const [dashboard, products, competitors, watches, alerts] = await Promise.all([
    api('/dashboard'), api('/products'), api('/competitors'), api('/watches'), api('/alerts'),
  ]);
  state.data.dashboard = dashboard;
  state.data.products = products;
  state.data.competitors = competitors;
  state.data.watches = watches;
  state.data.alerts = alerts;
  if (can('users')) {
    try { state.data.users = await api('/users'); } catch (error) { state.data.users = { users: [] }; }
  }
}

function bindLogin() {
  bindScreen();
}

window.addEventListener('hashchange', function () {
  state.route = location.hash || '#/dashboard';
  if (state.user) render();
});

(async function boot() {
  state.route = location.hash || '#/dashboard';
  try {
    const me = await api('/auth/me');
    state.user = me.user;
    await loadAll();
  } catch (error) {
    state.user = null;
  }
  render();
})();
