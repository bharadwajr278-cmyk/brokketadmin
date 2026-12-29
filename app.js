const API = '/api/proxy';
const state = { data: null, live: false, groupBy: 'day', cityNames: {}, cityPage: 0, cityPageSize: 10, rosterPage: 0, rosterAutopay: '', customRange: null, lastPreset: '30', refreshQueued: false };
const MARKET_CITIES = [
  { code: 'gurugram', name: 'Gurugram' },
  { code: 'faridabad', name: 'Faridabad' },
  { code: 'noida', name: 'Noida' }
];
const fmt = n => new Intl.NumberFormat('en-IN').format(n ?? 0);
const metricNumber = value => (typeof value === 'number' || typeof value === 'string' && value.trim()) && Number.isFinite(Number(value)) ? Number(value) : null;
const metricText = value => value == null ? 'Unavailable' : fmt(value);
const money = n => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(n ?? 0);
const crore = n => `₹${new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2, minimumFractionDigits: 2 }).format((Number(n) || 0) / 10000000)} Cr`;
const qs = s => document.querySelector(s);
const countUpAnimations = new WeakMap();

function setCountUp(target, value, formatter = number => fmt(Math.round(number))) {
  const element = typeof target === 'string' ? qs(target) : target;
  if (!element) return;
  const activeFrame = countUpAnimations.get(element);
  if (activeFrame) cancelAnimationFrame(activeFrame);
  const end = metricNumber(value);
  if (end === null) {
    countUpAnimations.delete(element);
    delete element.dataset.countValue;
    element.classList.remove('counting');
    element.textContent = 'Unavailable';
    return;
  }
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const stored = Number(element.dataset.countValue);
  const start = element.dataset.countValue === undefined || !Number.isFinite(stored) ? 0 : stored;
  element.dataset.countValue = String(end);
  if (reducedMotion || start === end) {
    element.textContent = formatter(end);
    element.classList.remove('counting');
    return;
  }
  element.classList.add('counting');
  const startedAt = performance.now();
  const duration = 900;
  const frame = now => {
    const progress = Math.min(1, (now - startedAt) / duration);
    const eased = 1 - Math.pow(1 - progress, 3);
    element.textContent = formatter(start + (end - start) * eased);
    if (progress < 1) countUpAnimations.set(element, requestAnimationFrame(frame));
    else {
      element.textContent = formatter(end);
      element.classList.remove('counting');
      countUpAnimations.delete(element);
    }
  };
  countUpAnimations.set(element, requestAnimationFrame(frame));
}

function dateRange() {
  if (qs('#periodSelect').value === 'custom') {
    const today = istToday();
    return state.customRange ? { ...state.customRange } : { fromDate: today, toDate: today };
  }
  const days = Number(qs('#periodSelect').value);
  const toDate = istToday();
  const from = new Date(`${toDate}T00:00:00Z`);
  from.setUTCDate(from.getUTCDate() - days + 1);
  return { fromDate: from.toISOString().slice(0, 10), toDate };
}

function istToday() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

function openCustomDatePanel() {
  const today = istToday();
  const range = state.customRange || { fromDate: today, toDate: today };
  qs('#customFromDate').max = today;
  qs('#customToDate').max = today;
  qs('#customFromDate').value = range.fromDate;
  qs('#customToDate').value = range.toDate;
  qs('#customDateError').textContent = '';
  qs('#customDatePanel').hidden = false;
}

function closeCustomDatePanel() {
  qs('#customDatePanel').hidden = true;
  if (!state.customRange && qs('#periodSelect').value === 'custom') qs('#periodSelect').value = state.lastPreset;
}
function params(extra = {}, options = {}) {
  const p = new URLSearchParams(options.dates === false ? extra : { ...dateRange(), ...extra });
  const city = qs('#citySelect').value;
  if (city && options.city !== false) p.set('cityCode', city);
  return p;
}
async function api(path, extra = {}, options = {}) {
  const query = params(extra, options);
  query.set('route', path.replace(/^\/+/, ''));
  const response = await fetch(`${API}?${query}`, {
    signal: AbortSignal.timeout(22000),
    cache: 'no-store'
  });
  const body = await response.json().catch(() => null);
  if (response.status === 401) {
    lockDashboard('Your session expired. Please sign in again.');
  }
  if (!response.ok || !body?.success) throw new Error(body?.message || `API request failed (${response.status})`);
  return body.data;
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>'"]/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[character]);
}

async function reportsApi(method = 'GET', payload) {
  const response = await fetch('/api/reports', {
    method, cache: 'no-store', credentials: 'same-origin',
    headers: payload ? { 'Content-Type': 'application/json' } : undefined,
    body: payload ? JSON.stringify(payload) : undefined,
    signal: AbortSignal.timeout(method === 'POST' && payload?.action === 'generate' ? 290000 : 20000),
  });
  const body = await response.json().catch(() => null);
  if (response.status === 401) lockDashboard('Your session expired. Please sign in again.');
  if (!response.ok || !body?.success) throw new Error(body?.message || `Report request failed (${response.status})`);
  return body.data;
}

function setReportHealth(id, ready, readyText, missingText) {
  const element = qs(id); element.textContent = ready ? readyText : missingText;
  element.classList.toggle('ready', ready); element.classList.toggle('needs-config', !ready);
  element.classList.remove('error');
}

function showReportLoadError(error) {
  ['#reportStorageState', '#reportEmailState', '#reportSchedulerState'].forEach(id => {
    const element = qs(id);
    element.textContent = 'Unavailable';
    element.classList.remove('ready', 'needs-config');
    element.classList.add('error');
  });
  const message = error?.message || 'Report service is temporarily unavailable.';
  qs('#reportRows').innerHTML = `<div class="report-empty">${escapeHtml(message)}</div>`;
  qs('#reportFeedback').classList.add('error');
  qs('#reportFeedback').textContent = `${message} The reporting date is not the cause; retry after the service recovers.`;
}

function renderReportHistory(reports = []) {
  const statusLabels = {
    'sent-to-mail-server': 'Sent to mail server',
    'partially-sent-to-mail-server': 'Partially accepted',
    'duplicate-prevented': 'Duplicate prevented',
    'delivery-failed': 'Sending failed',
    delivered: 'Sent to mail server',
    'partially-delivered': 'Partially accepted',
  };
  qs('#reportRows').innerHTML = reports.length ? reports.map(report => {
    const recipients = (report.recipients || []).join(', ') || 'Not requested';
    const generated = report.generatedAt ? new Date(report.generatedAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '—';
    const status = String(report.status || 'generated');
    const reportUrl = `/api/reports?download=${encodeURIComponent(report.pathname)}&view=1`;
    return `<div class="report-row" role="row"><span><b>${escapeHtml(formatDate(report.date))}</b></span><span><i class="report-status ${escapeHtml(status)}">${escapeHtml(statusLabels[status] || status.replaceAll('-', ' '))}</i></span><span title="${escapeHtml(recipients)}">${escapeHtml(recipients)}</span><span>${escapeHtml(generated)}</span><span><a class="report-download" href="${reportUrl}" target="_blank" rel="noopener">Open PDF</a></span></div>`;
  }).join('') : '<div class="report-empty">No reports generated yet.</div>';
}

async function loadReports() {
  const data = await reportsApi();
  const configuration = data.configuration || {};
  setReportHealth('#reportStorageState', configuration.storage, 'Ready', 'Setup required');
  setReportHealth('#reportEmailState', configuration.email, 'Ready', 'Setup required');
  setReportHealth('#reportSchedulerState', configuration.scheduler, 'Active', 'Setup required');
  qs('#reportRecipients').value = (data.settings?.recipients || []).join('\n');
  qs('#reportSendEmail').checked = data.settings?.sendEmail !== false;
  renderReportHistory(data.reports || []);
  qs('#reportFeedback').classList.remove('error');
  qs('#reportFeedback').textContent = '';
  if (!configuration.storage || !configuration.email || !configuration.scheduler) {
    qs('#reportFeedback').textContent = 'Complete the missing production configuration shown above before the daily automation can run end-to-end.';
  }
}

function reportRecipients() {
  return qs('#reportRecipients').value.split(/[\n,;]+/).map(value => value.trim()).filter(Boolean);
}

async function saveReportSettings() {
  const button = qs('#saveReportSettings'); button.disabled = true;
  qs('#reportFeedback').classList.remove('error'); qs('#reportFeedback').textContent = 'Saving recipient settings…';
  try {
    await reportsApi('POST', { action: 'settings', recipients: reportRecipients(), sendEmail: qs('#reportSendEmail').checked });
    qs('#reportFeedback').textContent = 'Recipient settings saved securely.'; await loadReports();
  } catch (error) { qs('#reportFeedback').classList.add('error'); qs('#reportFeedback').textContent = error.message; }
  button.disabled = false;
}

async function generateDailyReport() {
  const button = qs('#generateReport');
  button.disabled = true;
  button.textContent = 'Generating…';
  qs('#reportFeedback').classList.remove('error'); qs('#reportFeedback').textContent = 'Collecting APIs, validating metrics, rendering PDF and recording delivery status…';
  try {
    const reportDate = qs('#reportDate').value;
    if (!reportDate) throw new Error('Choose a reporting date.');
    if (reportDate > istToday()) throw new Error('The reporting date cannot be in the future.');
    await reportsApi('POST', { action: 'settings', recipients: reportRecipients(), sendEmail: qs('#reportSendEmail').checked });
    const email = qs('#reportSendEmail').checked;
    const updatedRoleReport = email && qs('#updatedRoleReport').checked;
    const report = await reportsApi('POST', { action: 'generate', date: reportDate, email, updatedRoleReport });
    qs('#reportFeedback').textContent = report.status === 'sent-to-mail-server'
      ? 'Report generated, archived and accepted by the mail server. Inbox delivery is not confirmed.' +
        (report.sourceErrors?.length ? ' Unavailable data sources are listed in the PDF.' : '')
      : report.status === 'duplicate-prevented'
        ? 'Report generated and archived. A duplicate email was prevented.'
        : `Report generated with status: ${report.status}. ${report.delivery?.message || ''}`;
    await loadReports();
  } catch (error) { qs('#reportFeedback').classList.add('error'); qs('#reportFeedback').textContent = error.message; }
  button.disabled = false;
  button.textContent = 'Generate report';
}

async function propertyActivityApi() {
  const query = params();
  const response = await fetch(`/api/property-activities?${query}`, {
    signal: AbortSignal.timeout(30000),
    cache: 'no-store',
    credentials: 'same-origin'
  });
  const body = await response.json().catch(() => null);
  if (response.status === 401) lockDashboard(body?.message || 'Your session expired. Please sign in again.');
  if (!response.ok || !body?.success) throw new Error(body?.message || `Property activity request failed (${response.status})`);
  return body.data;
}

async function memberSummaryApi(summaryOnly = false, query = params({ groupBy: state.groupBy })) {
  if (summaryOnly) query.set('summaryOnly', '1');
  const response = await fetch(`/api/members?${query}`, {
    signal: AbortSignal.timeout(60000), cache: 'no-store', credentials: 'same-origin'
  });
  const body = await response.json().catch(() => null);
  if (response.status === 401) lockDashboard(body?.message || 'Your session expired. Please sign in again.');
  if (!response.ok || !body?.success) throw new Error(body?.message || `CRM member request failed (${response.status})`);
  return body.data;
}

async function paymentSummaryApi() {
  const response = await fetch('/api/payments', {
    signal: AbortSignal.timeout(25000), cache: 'no-store', credentials: 'same-origin'
  });
  const body = await response.json().catch(() => null);
  if (response.status === 401) lockDashboard(body?.message || 'Your session expired. Please sign in again.');
  if (!response.ok || !body?.success) throw new Error(body?.message || `Payment request failed (${response.status})`);
  return body.data;
}

async function amplitudeApi() {
  const query = params({}, { city: false });
  const response = await fetch(`/api/amplitude?${query}`, {
    signal: AbortSignal.timeout(25000), cache: 'no-store', credentials: 'same-origin'
  });
  const body = await response.json().catch(() => null);
  if (response.status === 401) lockDashboard('Your session expired. Please sign in again.');
  if (!response.ok || !body?.success) throw new Error(body?.message || `Amplitude request failed (${response.status})`);
  return body.data;
}

async function amplitudeLiveApi() {
  const query = params({ liveOnly: '1' }, { city: false });
  const response = await fetch(`/api/amplitude?${query}`, {
    signal: AbortSignal.timeout(25000), cache: 'no-store', credentials: 'same-origin'
  });
  const body = await response.json().catch(() => null);
  if (response.status === 401) lockDashboard('Your session expired. Please sign in again.');
  if (!response.ok || !body?.success) throw new Error(body?.message || `Amplitude request failed (${response.status})`);
  return body.data;
}

function unlockDashboard() {
  document.body.classList.remove('auth-pending');
  document.body.classList.add('authenticated');
  qs('#loginError').textContent = '';
}

function lockDashboard(message = '') {
  document.body.classList.remove('authenticated');
  document.body.classList.add('auth-pending');
  qs('#loginError').textContent = message;
  qs('#loginPassword').value = '';
  window.setTimeout(() => qs('#loginNumber').focus(), 50);
}

async function startDashboard() {
  const response = await fetch('/api/auth', { cache: 'no-store' });
  const session = await response.json().catch(() => ({}));
  if (!session.authenticated) {
    lockDashboard();
    return;
  }
  unlockDashboard();
  qs('#reportDate').value = istToday();
  qs('#reportDate').max = istToday();
  qs('#reportDateHelp').textContent = `Today (${formatDate(istToday())}) and earlier dates are valid.`;
  await loadCities().catch(() => {});
  await refresh();
  await loadReports().catch(showReportLoadError);
  scheduleAutoRefresh();
  scrollToCurrentSection();
}

function scheduleAutoRefresh() {
  window.clearInterval(window.dashboardRefreshTimer);
  window.clearInterval(window.amplitudeLiveRefreshTimer);
  window.dashboardRefreshTimer = window.setInterval(() => {
    if (document.body.classList.contains('authenticated') && !qs('#refreshBtn').classList.contains('loading')) refresh();
  }, 5 * 60 * 1000);
  window.amplitudeLiveRefreshTimer = window.setInterval(() => {
    if (document.body.classList.contains('authenticated')) refreshAmplitudeLive();
  }, 60 * 1000);
}

function scrollToCurrentSection() {
  const target = window.location.hash && document.querySelector(window.location.hash);
  if (target) target.scrollIntoView({ block: 'start' });
}
async function loadCities() {
  const cities = await api('/filters/cities');
  mergeKnownCities(cities, true);
  renderMarketOptions();
}

function mergeKnownCities(cities = [], overwrite = false) {
  for (const city of cities) {
    const code = normalizeCityCode(city.cityCode ?? city.code);
    const name = String(city.cityName ?? city.name ?? '').trim();
    if (!code || ['unknown', 'unk', 'null', 'other'].includes(code) || !name || /^unknown$/i.test(name)) continue;
    if (overwrite || !state.cityNames[code]) state.cityNames[code] = name;
  }

}

function renderMarketOptions() {
  const select = qs('#citySelect');
  const selected = select.value;
  const options = MARKET_CITIES.map(city => ({ ...city, name: state.cityNames[city.code] || city.name }));
  select.replaceChildren(new Option('All cities', ''), ...options.map(city => new Option(city.name, city.code)));
  select.value = options.some(city => city.code === selected) ? selected : '';
}

function normalizeCityCode(value) {
  return String(value || '').trim().toLowerCase().replace(/\s+/g, '_');
}

function cleanCityName(value, code) {
  const canonical = state.cityNames[code];
  if (canonical) return canonical;
  const name = String(value || '').trim();
  if (name && !/^unknown$/i.test(name) && !/^null$/i.test(name)) return name;
  return code.split('_').map(part => part ? part[0].toUpperCase() + part.slice(1) : '').join(' ');
}

function groupCityRows(rows = []) {
  const grouped = {};
  let excluded = 0;
  for (const row of rows) {
    const code = normalizeCityCode(row.cityCode);
    const count = Number(row.count) || 0;
    if (!code || ['unknown', 'unk', 'null', 'other'].includes(code)) {
      excluded += count;
      continue;
    }
    if (!grouped[code]) grouped[code] = { code, name: cleanCityName(row.cityName, code), count: 0 };
    grouped[code].count += count;
  }
  return { grouped, excluded };
}
function rangeBuckets() {
  const { fromDate, toDate } = dateRange();
  const buckets = [];
  if (state.groupBy === 'month') {
    const cursor = new Date(`${fromDate.slice(0, 7)}-01T00:00:00Z`);
    const end = toDate.slice(0, 7);
    while (cursor.toISOString().slice(0, 7) <= end) {
      buckets.push(cursor.toISOString().slice(0, 7));
      cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    }
  } else {
    const cursor = new Date(`${fromDate}T00:00:00Z`);
    const end = new Date(`${toDate}T00:00:00Z`);
    while (cursor <= end) {
      buckets.push(cursor.toISOString().slice(0, 10));
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
  }
  return buckets;
}

function dailyBuckets(fromDate, toDate) {
  const buckets = [];
  const cursor = new Date(`${fromDate}T00:00:00Z`);
  const end = new Date(`${toDate}T00:00:00Z`);
  while (cursor <= end) {
    buckets.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return buckets;
}

function normalizeTemporalRows(rows = [], valueKey = 'count', domain = rangeBuckets()) {
  const byLabel = new Map();
  for (const row of rows) {
    const rawLabel = String(row?.label || '');
    const label = state.groupBy === 'month' && domain[0]?.length === 7 ? rawLabel.slice(0, 7) : rawLabel.slice(0, 10);
    if (!label) continue;
    byLabel.set(label, (byLabel.get(label) || 0) + (Number(row?.[valueKey]) || 0));
  }
  return domain.map(label => ({ label, [valueKey]: byLabel.get(label) || 0 }));
}

function pointX(index, length, start, end) {
  return length <= 1 ? (start + end) / 2 : start + index * (end - start) / (length - 1);
}

function bucketLabel(label) {
  if (state.groupBy === 'month') {
    return new Date(`${label}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'short', year: '2-digit', timeZone: 'UTC' });
  }
  return new Date(`${label}T00:00:00Z`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', timeZone: 'UTC' });
}

function chart(svgId, aRows = [], bRows = null, compact = false) {
  const svg = qs(svgId), h = compact ? 180 : 260, w = 760, p = 30;
  if (!aRows?.length && !bRows?.length) {
    svg.textContent = '';
    const label = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    label.setAttribute('x', '50%');
    label.setAttribute('y', '50%');
    label.setAttribute('text-anchor', 'middle');
    label.setAttribute('class', 'axis-label');
    label.textContent = aRows === null || !compact && bRows === null ? 'Trend unavailable' : 'No activity in this range';
    svg.append(label);
    return;
  }
  const domain = rangeBuckets();
  const values = rows => normalizeTemporalRows(rows, 'count', domain).map(row => row.count);
  const a = aRows ? values(aRows) : null, b = bRows ? values(bRows) : null;
  const all = [...(a || []), ...(b || [])];
  const max = Math.max(1, ...all) * 1.12;
  const pts = vals => vals.map((v, i) => [pointX(i, vals.length, p, w - p), h - p - (v / max) * (h - p * 2)]);
  const path = vals => pts(vals).map((q, i) => `${i ? 'L' : 'M'}${q[0].toFixed(1)},${q[1].toFixed(1)}`).join(' ');
  const area = vals => vals.length > 1 ? `${path(vals)} L${w-p},${h-p} L${p},${h-p} Z` : '';
  const grids = [0,.25,.5,.75,1].map(v => `<line class="grid-line" x1="${p}" y1="${p+v*(h-p*2)}" x2="${w-p}" y2="${p+v*(h-p*2)}"/><text class="axis-label" x="2" y="${p+v*(h-p*2)+4}">${Math.round(max*(1-v))}</text>`).join('');
  const step = Math.max(1, Math.ceil(domain.length / 5));
  const labels = domain.map((label,i) => i % step === 0 || i === domain.length - 1 ? `<text class="axis-label" text-anchor="middle" x="${pointX(i,domain.length,p,w-p)}" y="${h-5}">${bucketLabel(label)}</text>` : '').join('');
  const showCounts = domain.length <= 12;
  const points = (vals, series, name, offset) => pts(vals).map(([x,y],i) => {
    const labelY = Math.max(12, Math.min(h - 10, y + offset));
    return `<g><circle class="chart-point ${series}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4"><title>${bucketLabel(domain[i])} · ${name}: ${fmt(vals[i])}</title></circle>${showCounts ? `<text class="chart-value ${series}" text-anchor="middle" x="${x.toFixed(1)}" y="${labelY.toFixed(1)}">${fmt(vals[i])}</text>` : ''}</g>`;
  }).join('');
  const areaMarkup = a?.length > 1 ? `<path class="${compact ? 'area-like' : 'area-a'}" d="${area(a)}"/>` : '';
  const firstSeries = a ? `<path class="${compact ? 'line-like' : 'line-a'}" d="${path(a)}"/>${points(a,compact ? 'like' : 'registration',compact ? 'Likes' : 'Registered users',-10)}` : '';
  svg.innerHTML = `<defs><linearGradient id="limeFade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#a8df2d" stop-opacity=".18"/><stop offset="1" stop-color="#a8df2d" stop-opacity="0"/></linearGradient><linearGradient id="violetFade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9b87ff" stop-opacity=".22"/><stop offset="1" stop-color="#9b87ff" stop-opacity="0"/></linearGradient></defs>${grids}${areaMarkup}${firstSeries}${b?`<path class="line-b" d="${path(b)}"/>${points(b,'login','Daily unique logins',16)}`:''}${labels}`;
}

function renderRevenueChart(points = []) {
  const svg = qs('#revenueChart'), w = 760, h = 210, p = 34;
  if (!points.length) {
    svg.innerHTML = '<text x="50%" y="50%" text-anchor="middle" class="axis-label">No revenue activity in this range</text>';
    return;
  }
  points = normalizeTemporalRows(points, 'amount');
  const values = points.map(point => Number(point.amount) || 0);
  const min = Math.min(0, ...values), max = Math.max(0, ...values), range = Math.max(1, max - min);
  const y = value => p + (max - value) / range * (h - p * 2);
  const baseline = y(0), slot = (w - p * 2) / values.length, barWidth = Math.max(1, Math.min(28, slot * 0.58));
  const bars = values.map((value, index) => {
    const top = Math.min(y(value), baseline), height = value ? Math.max(2, Math.abs(y(value) - baseline)) : 0;
    return `<rect class="revenue-bar ${value < 0 ? 'negative' : ''}" x="${(p + index * slot + (slot - barWidth) / 2).toFixed(1)}" y="${top.toFixed(1)}" width="${barWidth.toFixed(1)}" height="${height.toFixed(1)}" rx="4"><title>${points[index].label}: ${money(value)}</title></rect>`;
  }).join('');
  const step = Math.max(1, Math.ceil(points.length / 5));
  const labels = points.map((point,index) => index % step === 0 || index === points.length - 1 ? `<text class="axis-label" text-anchor="middle" x="${(p + index * slot + slot / 2).toFixed(1)}" y="${h - 6}">${bucketLabel(point.label)}</text>` : '').join('');
  svg.innerHTML = `<line class="grid-line" x1="${p}" y1="${baseline}" x2="${w-p}" y2="${baseline}"/>${bars}${labels}`;
}

function renderActivityCostChart(data) {
  const rawPoints = data.dailyCosts || [];
  const svg = qs('#activityCostChart'), w = 760, h = 210, p = 34;
  if (!rawPoints.length) {
    svg.innerHTML = '<text x="50%" y="50%" text-anchor="middle" class="axis-label">No query cost activity in this range</text>';
    qs('#latestDailyCost').textContent = '—';
    return;
  }
  const activityDomain = dailyBuckets(data.trendFromDate || rawPoints[0].label, dateRange().toDate);
  const amounts = new Map(rawPoints.map(point => [String(point.label).slice(0, 10), point]));
  const points = activityDomain.map(label => ({ label, amount: Number(amounts.get(label)?.amount) || 0, interactions: Number(amounts.get(label)?.interactions) || 0 }));
  const values = points.map(point => Number(point.amount) || 0);
  const max = Math.max(1, ...values), slot = (w - p * 2) / values.length;
  const barWidth = Math.max(5, Math.min(28, slot * 0.58));
  const bars = values.map((value, index) => {
    const height = value ? Math.max(2, value / max * (h - p * 2)) : 0;
    const x = p + index * slot + (slot - barWidth) / 2;
    const y = h - p - height;
    return `<rect class="activity-cost-bar" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barWidth.toFixed(1)}" height="${height.toFixed(1)}" rx="4"><title>${formatDate(points[index].label)} · ${crore(value)} · ${fmt(points[index].interactions)} interactions</title></rect>`;
  }).join('');
  const step = Math.max(1, Math.ceil(points.length / 5));
  const labels = points.map((point, index) => index % step === 0 || index === points.length - 1
    ? `<text class="axis-label" text-anchor="middle" x="${(p + index * slot + slot / 2).toFixed(1)}" y="${h - 6}">${point.label.slice(5)}</text>` : '').join('');
  const grids = [0, .5, 1].map(value => `<line class="grid-line" x1="${p}" y1="${p + value * (h - p * 2)}" x2="${w - p}" y2="${p + value * (h - p * 2)}"/>`).join('');
  svg.innerHTML = `${grids}${bars}${labels}`;
  setCountUp('#latestDailyCost', values[values.length - 1], crore);
}

function renderPropertyActivity(data) {
  setCountUp('#activityCalled', data.called);
  setCountUp('#activityWhatsapped', data.whatsapped);
  setCountUp('#activityShared', data.shared);
  setCountUp('#activityTotal', data.totalInteractions);
  setCountUp('#activityCost', data.totalQueryCost, crore);
  const componentTotal = ['called', 'whatsapped', 'shared', 'clicked'].reduce((total, key) => total + (Number(data[key]) || 0), 0);
  const reconciles = componentTotal === Number(data.totalInteractions);
  qs('#activityError').hidden = reconciles;
  qs('#activityError').textContent = reconciles ? '' :
    `Data quality warning: action types total ${fmt(componentTotal)}, but the backend reports ${fmt(data.totalInteractions)} interactions.`;
  const scope = data.trendLimited
    ? `Daily cost from ${formatDate(data.trendFromDate)} · last ${data.trendDays} days of selected period`
    : 'Daily cost for the selected period';
  qs('#activityTrendScope').textContent = data.dailyCostIncomplete ? `${scope} · partial backend data` : scope;
  renderActivityCostChart(data);
}

function renderAmplitudeChart(selector, primary = [], secondary = null) {
  const svg = qs(selector), w = 760, h = 210, p = 34;
  if (!primary.length) {
    svg.innerHTML = '<text x="50%" y="50%" text-anchor="middle" class="axis-label">No Amplitude activity in this range</text>';
    return;
  }
  const { fromDate, toDate } = dateRange();
  const domain = dailyBuckets(fromDate, toDate);
  const normalizeDaily = rows => {
    const byDate = new Map(rows.map(point => [String(point.label).slice(0, 10), Number(point.count) || 0]));
    return domain.map(label => ({ label, count: byDate.get(label) || 0 }));
  };
  primary = normalizeDaily(primary);
  secondary = secondary ? normalizeDaily(secondary) : null;
  const labels = primary.map(point => point.label);
  const first = primary.map(point => Number(point.count) || 0);
  const second = secondary ? secondary.map(point => Number(point.count) || 0) : null;
  const max = Math.max(1, ...first, ...(second || []));
  const x = index => pointX(index, labels.length, p, w - p);
  const y = value => h - p - value / max * (h - p * 2);
  const path = values => values.map((value, index) => `${index ? 'L' : 'M'}${x(index).toFixed(1)},${y(value).toFixed(1)}`).join(' ');
  const grids = [0, .5, 1].map(value => `<line class="grid-line" x1="${p}" y1="${p + value * (h - p * 2)}" x2="${w - p}" y2="${p + value * (h - p * 2)}"/>`).join('');
  const step = Math.max(1, Math.ceil(labels.length / 5));
  const axisLabels = labels.map((label, index) => index % step === 0 || index === labels.length - 1
    ? `<text class="axis-label" text-anchor="middle" x="${x(index).toFixed(1)}" y="${h - 6}">${String(label).slice(5)}</text>` : '').join('');
  const dots = (values, className, title) => values.map((value, index) =>
    `<circle class="chart-point ${className}" cx="${x(index).toFixed(1)}" cy="${y(value).toFixed(1)}" r="3"><title>${formatDate(labels[index])} · ${title}: ${fmt(value)}</title></circle>`).join('');
  svg.innerHTML = `${grids}<path class="line-a" d="${path(first)}"/>${dots(first, 'registration', secondary ? 'Android' : 'Active users')}${second ? `<path class="line-b" d="${path(second)}"/>${dots(second, 'login', 'iOS')}` : ''}${axisLabels}`;
}

function renderDauChart(points = []) {
  const svg = qs('#dauChart'), w = 900, h = 300, left = 58, right = 28, top = 28, bottom = 46;
  if (!points.length) {
    svg.innerHTML = '<text x="50%" y="50%" text-anchor="middle" class="axis-label">No active-user activity in this range</text>';
    return;
  }
  const { fromDate, toDate } = dateRange();
  const domain = dailyBuckets(fromDate, toDate);
  const byDate = new Map(points.map(point => [String(point.label).slice(0, 10), Number(point.count) || 0]));
  points = domain.map(label => ({ label, count: byDate.get(label) || 0 }));
  const values = points.map(point => Number(point.count) || 0);
  const maxValue = Math.max(1, ...values);
  const ceiling = Math.max(100, Math.ceil(maxValue / 100) * 100);
  const x = index => pointX(index, points.length, left, w - right);
  const y = value => top + (ceiling - value) / ceiling * (h - top - bottom);
  const coordinates = values.map((value, index) => ({ x: x(index), y: y(value) }));
  const linePath = coordinates.reduce((path, point, index) => {
    if (!index) return `M${point.x.toFixed(1)},${point.y.toFixed(1)}`;
    const previous = coordinates[index - 1];
    const midpoint = (previous.x + point.x) / 2;
    return `${path} C${midpoint.toFixed(1)},${previous.y.toFixed(1)} ${midpoint.toFixed(1)},${point.y.toFixed(1)} ${point.x.toFixed(1)},${point.y.toFixed(1)}`;
  }, '');
  const baseY = h - bottom;
  const areaPath = points.length > 1 ? `${linePath} L${coordinates.at(-1).x.toFixed(1)},${baseY} L${coordinates[0].x.toFixed(1)},${baseY} Z` : '';
  const yTicks = [0, .25, .5, .75, 1].map(ratio => {
    const value = Math.round(ceiling * (1 - ratio));
    const lineY = top + ratio * (h - top - bottom);
    return `<line class="dau-grid" x1="${left}" y1="${lineY}" x2="${w - right}" y2="${lineY}"/><text class="dau-axis" text-anchor="end" x="${left - 12}" y="${lineY + 4}">${fmt(value)}</text>`;
  }).join('');
  const labelStep = Math.max(1, Math.ceil(points.length / 6));
  const xTicks = points.map((point, index) => index % labelStep === 0 || index === points.length - 1
    ? `<text class="dau-axis" text-anchor="middle" x="${x(index).toFixed(1)}" y="${h - 12}">${formatDate(point.label).replace(/\s\d{4}$/, '')}</text>` : '').join('');
  const peakIndex = values.indexOf(maxValue), latestIndex = values.length - 1;
  const markers = coordinates.map((point, index) => `<circle class="dau-hit" cx="${point.x.toFixed(1)}" cy="${point.y.toFixed(1)}" r="10"><title>${formatDate(points[index].label)} · ${fmt(values[index])} active users</title></circle>`).join('');
  const badge = (index, label, className) => {
    const point = coordinates[index], badgeY = Math.max(18, point.y - 18);
    return `<g class="dau-marker ${className}"><circle cx="${point.x.toFixed(1)}" cy="${point.y.toFixed(1)}" r="6"/><circle class="pulse" cx="${point.x.toFixed(1)}" cy="${point.y.toFixed(1)}" r="11"/><text text-anchor="middle" x="${point.x.toFixed(1)}" y="${badgeY.toFixed(1)}">${label} · ${fmt(values[index])}</text></g>`;
  };
  svg.innerHTML = `<defs><linearGradient id="dauArea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b9f13b" stop-opacity=".38"/><stop offset=".6" stop-color="#64a8ff" stop-opacity=".09"/><stop offset="1" stop-color="#64a8ff" stop-opacity="0"/></linearGradient><filter id="dauGlow" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="4" result="blur"/><feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>${yTicks}${areaPath ? `<path class="dau-area" d="${areaPath}"/>` : ''}<path class="dau-line-glow" d="${linePath}"/><path class="dau-line" d="${linePath}"/>${markers}${badge(peakIndex, points.length === 1 ? 'Today' : 'Peak', 'peak')}${latestIndex !== peakIndex ? badge(latestIndex, 'Latest', 'latest') : ''}${xTicks}`;
}

function renderAmplitude(data) {
  renderAmplitudeLive(data);
  setCountUp('#latestDau', data.latestDau);
  setCountUp('#averageDau', data.averageDau);
  setCountUp('#peakDau', data.peakDau);
  if (data.downloadsAvailable) {
    setCountUp('#totalDownloads', data.totalDownloads);
    setCountUp('#androidDownloads', data.androidDownloads);
    setCountUp('#iosDownloads', data.iosDownloads);
  } else ['#totalDownloads', '#androidDownloads', '#iosDownloads'].forEach(id => qs(id).textContent = '—');
  const liveNote = 'Live Events is an immediate ingestion stream; this card uses Amplitude’s supported analytics API and can lag that screen while the 5-minute interval is processed.';
  const downloadNote = !data.downloadsAvailable ? '' : data.otherDownloads
    ? `${fmt(data.otherDownloads)} daily unique installs were reported under platforms other than Android or iOS and are included only in the total.`
    : 'Download total reconciles to the Android and iOS daily series.';
  qs('#amplitudeScopeNote').textContent = [liveNote, downloadNote].filter(Boolean).join(' ');
  const downloadOnly = document.querySelectorAll('.download-only');
  downloadOnly.forEach(element => { element.hidden = !data.downloadsAvailable; });
  qs('#downloadAnalytics').hidden = !data.downloadsAvailable;
  qs('#analyticsKpis').classList.toggle('dau-only', !data.downloadsAvailable);
  qs('.analytics-layout').classList.toggle('dau-only', !data.downloadsAvailable);
  qs('#appAnalyticsTitle').textContent = data.downloadsAvailable ? 'Daily Active Users (DAU) & downloads' : 'Daily Active Users (DAU)';
  qs('#appAnalyticsNote').textContent = data.downloadsAvailable ? 'Amplitude · daily unique users and installs' : 'Amplitude · users active today and historical daily trend';
  const first = data.dau?.[0], last = data.dau?.at(-1);
  qs('#dauRangeSummary').textContent = first && last
    ? `${data.dau.length} daily points · ${formatDate(first.label)} to ${formatDate(last.label)}`
    : 'Unique active users per day';
  renderDauChart(data.dau);
  renderAmplitudeChart('#downloadsChart', data.downloadsAvailable ? data.android : [], data.downloadsAvailable ? data.ios : []);
  qs('#amplitudeError').hidden = true;
  qs('#amplitudeError').textContent = '';
}

function renderAmplitudeLive(data) {
  if (data.liveUsersAvailable) setCountUp('#liveUsers', data.liveUsers);
  else qs('#liveUsers').textContent = '—';
  qs('#liveUsersMeta').textContent = data.liveUsersAvailable
    ? `Latest processed 5-minute interval · ${data.liveUsersAsOf || 'time unavailable'} Amplitude project time · refreshes every 60s`
    : 'Amplitude real-time analytics source unavailable';
}

async function refreshAmplitudeLive() {
  try {
    renderAmplitudeLive(await amplitudeLiveApi());
  } catch (error) {
    qs('#liveUsers').textContent = '—';
    qs('#liveUsersMeta').textContent = 'Amplitude real-time analytics source unavailable';
  }
}

function renderSubscriptions(data) {
  const values = [
    ['#activeSubscribers', data.totalActiveSubscribers], ['#activeIncludingTrial', data.totalActiveIncludingTrial],
    ['#autopayOn', data.autopayOnCount], ['#autopayOff', data.autopayOffCount],
    ['#newPurchases', data.newPurchasesInRange], ['#renewals', data.renewalsInRange]
  ];
  values.forEach(([id, value]) => setCountUp(id, value));
  setCountUp('#revenueInRange', data.revenueInRange, money);
  setCountUp('#revenueAllTime', data.totalRevenueAllTime, money);
  qs('#planBreakdown').innerHTML = (data.byPlan || []).length ? data.byPlan.map(plan => `<div class="plan-row"><span><b>${plan.planName || plan.planCode}</b><small>${plan.planCode}</small></span><span><b>${fmt(plan.activeSubscribers)}</b><small>${money(plan.totalRevenueAllTime)}</small></span></div>`).join('') : '<p class="section-note">No active plan data</p>';
  const paidPlanTotal = (data.byPlan || []).filter(plan => String(plan.planCode).toUpperCase() !== 'TRIAL').reduce((total, plan) => total + (Number(plan.activeSubscribers) || 0), 0);
  const mismatch = paidPlanTotal !== Number(data.totalActiveSubscribers);
  qs('#subscriptionError').hidden = !mismatch;
  qs('#subscriptionError').textContent = mismatch
    ? `Data quality warning: Active paid is ${fmt(data.totalActiveSubscribers)}, but non-trial plan entitlements total ${fmt(paidPlanTotal)}. Treat plan counts as entitlements until the backend definitions are reconciled.`
    : '';
  qs('#subscriptionScopeNote').textContent = `All-city metric. ${data.scopeNote || ''}`;
}

function renderPaymentStatus(data) {
  setCountUp('#uniquePayers', data.customers);
  setCountUp('#subscriptionsSold', data.successful);
  const values = [
    ['All', data.all], ['Successful', data.successful], ['Failed', data.failed],
    ['Timed out', data.timedOut], ['Refunds', data.refunds], ['Customers', data.customers],
  ];
  qs('#paymentStatus').innerHTML = values.map(([label, value]) => `<span><i></i>${label}<b>${fmt(value)}</b></span>`).join('');
  const payments = data.successfulSubscriptions || { total: 0, content: [] };
  qs('#successfulPaymentCount').textContent = fmt(payments.total);
  qs('#successfulPaymentRows').innerHTML = payments.content.length ? payments.content.map(item => `<div class="roster-row" role="row"><span><b>${escapeHtml(item.fullName)}</b><small>${item.phoneLast4 ? `•••• ${escapeHtml(item.phoneLast4)}` : 'phone unavailable'}</small></span><span><b>${escapeHtml(item.planName)}</b><small>${escapeHtml(item.planCode)}</small></span><span>${escapeHtml(item.billingType)}${item.renewal ? '<small>Renewal</small>' : ''}</span><span><b>${money(item.amount)}</b></span><span>${formatDate(item.occurredAt)}</span></div>`).join('') : '<div class="roster-empty">No successful subscription payments found.</div>';
}

function renderContent(data) {
  setCountUp('#feedPosts', data.feedPostsInRange);
  setCountUp('#picturePosts', data.picturesUploadedInRange);
  setCountUp('#contentCreators', data.uniqueContentCreatorsInRange);
  qs('#contentScopeNote').textContent = data.scopeNote || '';
}

function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
}

function renderRoster(data) {
  qs('#rosterRows').innerHTML = (data.content || []).length ? data.content.map(item => `<div class="roster-row" role="row"><span><b>${item.fullName || 'Unnamed subscriber'}</b><small>•••• ${String(item.username || '').slice(-4)}</small></span><span><b>${item.planName || item.planCode || '—'}</b><small>${item.trial ? 'Trial' : item.planCode || ''}</small></span><span>${item.subscriptionPlanType || '—'}</span><span><i class="status-pill ${item.autopayOn ? 'on' : 'off'}">${item.autopayOn ? 'ON' : 'OFF'}</i></span><span>${item.recurringStatus || item.displayStatus || 'One-time'}</span><span>${formatDate(item.expiryDate)}</span></div>`).join('') : '<div class="roster-empty">No active subscribers match this filter.</div>';
  qs('#rosterCount').textContent = `${fmt(data.totalElements)} subscribers`;
  qs('#rosterPage').textContent = `Page ${Number(data.page) + 1} of ${Math.max(1, Number(data.totalPages) || 1)}`;
  qs('#rosterPrev').disabled = Number(data.page) <= 0;
  qs('#rosterNext').disabled = Number(data.page) + 1 >= Number(data.totalPages);
}

async function loadRoster() {
  try {
    const data = await api('/subscriptions/roster', { autopay: state.rosterAutopay, page: state.rosterPage, size: 10 }, { dates: false, city: false });
    renderRoster(data);
  } catch (error) {
    qs('#rosterRows').innerHTML = `<div class="roster-empty">${error.message}</div>`;
    qs('#rosterCount').textContent = 'Roster unavailable';
    qs('#rosterPage').textContent = '—';
    qs('#rosterPrev').disabled = true;
    qs('#rosterNext').disabled = true;
  }
}

function engagementTable(title, headers, rows, totalRow = false) {
  return rows.length
    ? `<div class="engagement-table-wrap"><table class="engagement-table"><caption>${escapeHtml(title)}</caption><thead><tr>` +
      headers.map(header => `<th scope="col">${escapeHtml(header)}</th>`).join('') + '</tr></thead><tbody>' +
      rows.map((row, index) => `<tr${totalRow && index === 0 ? ' class="engagement-total"' : ''}>` +
        row.map(value => `<td${typeof value === 'number' ? ' class="engagement-number"' : ''}>${escapeHtml(typeof value === 'number' ? fmt(value) : value)}</td>`).join('') +
        '</tr>').join('') + '</tbody></table></div>'
    : `<p class="engagement-note">No activity recorded for ${escapeHtml(title.toLowerCase())}.</p>`;
}

async function refreshDailyEngagement() {
  const date = istToday();
  qs('#dailyEngagementDate').textContent = `${formatDate(date)} · IST`;
  const filters = { fromDate: date, toDate: date };
  const metrics = items => '<div class="engagement-metrics">' + items.map(([label, value]) =>
    `<div><span>${escapeHtml(label)}</span><strong>${metricText(metricNumber(value))}</strong></div>`).join('') + '</div>';
  const sections = [
    ['#dailyCityEngagement', 'Likes and comments', '/engagement/by-city', { ...filters, period: 'custom', cityBasis: 'user' }, data =>
      metrics([['Likes', data.totalLikes], ['Comments', data.totalComments], ['Interactions', data.totalEngagement]]) +
      engagementTable('Engagement by user city', ['City', 'Likes', 'Comments', 'Total'], [
        ['All cities', data.totalLikes, data.totalComments, data.totalEngagement],
        ...cityEngagementRows(data, date, date).map(city => [city.cityName, city.likes, city.comments, city.total]),
      ], true)],
    ['#dailyClipActivity', 'Clips and Blinks', '/content/clips-blinks', filters, data => {
      const breakdown = publishingBreakdown(data);
      return metrics([['Clips', data.clipsPosted], ['Blinks', data.blinksPosted], ['Original posts', data.totalPosted]]) +
        (breakdown ? engagementTable('Posts by city', ['Post city', 'Clips', 'Blinks'], breakdown.cities) +
          engagementTable('Posts by author and city', ['Type', 'Post city', 'Author', 'Posts'], breakdown.authors) : '<p class="engagement-note">City and author breakdown unavailable.</p>');
    }],
  ];
  await Promise.all(sections.map(async ([selector, title, route, query, renderSection]) => {
    const heading = '<h4>' + title + '</h4>';
    try {
      const data = await api(route, query, { city: false });
      qs(selector).innerHTML = heading + renderSection(data);
    } catch {
      qs(selector).innerHTML = heading + '<p class="engagement-note">Unavailable from the source API.</p>';
    }
  }));
}

async function fetchCityRoleLogins(fromDate, toDate, market) {
  const data = await api('/city-stats/logins', { period: 'custom', fromDate, toDate, ...(market ? { cityCode: market } : {}) }, { city: false });
  if (data?.fromDate !== fromDate || data?.toDate !== toDate || !data.total ||
      !Array.isArray(data.mainCities) || !Array.isArray(data.otherCities)) {
    throw new Error('Login breakdown returned an unexpected range.');
  }
  return data;
}

function showCityRoleLogins(container, data, market, daily) {
  const cities = [...data.mainCities, ...data.otherCities];
  const selected = [data.selectedCity, ...cities].find(row => row && normalizeCityCode(row.cityCode) === market);
  const source = market ? (selected ? [selected] : []) : [data.total, ...cities];
  const rows = source.map(row => {
    const { counts, total } = cityRoleCounts(row);
    return [row.cityName || 'Unknown city', (daily ? total : metricNumber(row.logins)) ?? 'Unavailable',
      ...counts.map(count => count ?? 'Unavailable')];
  });
  container.innerHTML = engagementTable(daily ? 'Today’s successful logins' : 'Successful logins in selected period',
    ['City', daily ? 'Three-role total' : 'Total logins', 'Broker', 'Builder', 'Developer'], rows, !market);
}

async function refreshCityRoleLogins() {
  const { fromDate, toDate } = dateRange();
  const today = istToday();
  const market = qs('#citySelect').value;
  const dailyContainer = qs('#cityDailyRoleLoginRows');
  const periodContainer = qs('#cityRoleLoginRows');
  const sameDay = fromDate === today && toDate === today;
  const range = fromDate === toDate ? formatDate(fromDate) : `${formatDate(fromDate)} – ${formatDate(toDate)}`;
  qs('#cityDailyRoleLoginDate').textContent = `${formatDate(today)} · IST`;
  qs('#cityRoleLoginRange').textContent = `${range} · IST`;
  qs('#cityRoleLoginPeriod').hidden = sameDay;
  dailyContainer.textContent = 'Loading today’s successful logins…';
  periodContainer.textContent = 'Loading successful logins…';
  const dailyRequest = fetchCityRoleLogins(today, today, market);
  const periodRequest = sameDay ? null : fetchCityRoleLogins(fromDate, toDate, market);
  const renderResult = async (request, container, daily) => {
    try {
      showCityRoleLogins(container, await request, market, daily);
    } catch {
      container.textContent = 'City-wise login breakdown unavailable.';
    }
  };
  await Promise.all([renderResult(dailyRequest, dailyContainer, true),
    periodRequest && renderResult(periodRequest, periodContainer, false)]);
}

async function refreshAddendumData() {
  const dailyEngagement = refreshDailyEngagement();
  const [overviewResult, trendResult, contentResult, activityResult, amplitudeResult, paymentResult] = await Promise.allSettled([
    api('/subscriptions/overview', {}, { city: false }),
    api('/subscriptions/revenue-trend', { groupBy: state.groupBy }, { city: false }),
    api('/content/overview', {}, { city: false }),
    propertyActivityApi(),
    amplitudeApi(),
    paymentSummaryApi(),
    dailyEngagement,
    refreshCityRoleLogins(),
  ]);
  if (overviewResult.status === 'fulfilled') {
    qs('#subscriptionError').hidden = true;
    renderSubscriptions(overviewResult.value);
  } else {
    ['#activeSubscribers','#activeIncludingTrial','#autopayOn','#autopayOff','#uniquePayers','#subscriptionsSold','#revenueInRange','#revenueAllTime','#newPurchases','#renewals'].forEach(id => qs(id).textContent = '—');
    qs('#planBreakdown').innerHTML = '';
    qs('#subscriptionScopeNote').textContent = '';
    qs('#subscriptionError').hidden = false;
    qs('#subscriptionError').textContent = `Subscription metrics unavailable: ${overviewResult.reason.message}`;
  }
  if (paymentResult.status === 'fulfilled') renderPaymentStatus(paymentResult.value);
  else {
    ['#uniquePayers', '#subscriptionsSold'].forEach(id => { qs(id).textContent = '—'; });
    qs('#paymentStatus').innerHTML = '<span>Payment status unavailable</span>';
    qs('#successfulPaymentCount').textContent = '—';
    qs('#successfulPaymentRows').innerHTML = '<div class="roster-empty">Successful subscription buyers unavailable.</div>';
  }
  if (trendResult.status === 'fulfilled') renderRevenueChart(trendResult.value);
  else renderRevenueChart([]);
  if (contentResult.status === 'fulfilled') {
    qs('#contentError').hidden = true;
    renderContent(contentResult.value);
  } else {
    ['#feedPosts','#picturePosts','#contentCreators'].forEach(id => qs(id).textContent = '—');
    qs('#contentScopeNote').textContent = '';
    qs('#contentError').hidden = false;
    qs('#contentError').textContent = `Content metrics unavailable: ${contentResult.reason.message}`;
  }
  if (activityResult.status === 'fulfilled') {
    qs('#activityError').hidden = true;
    renderPropertyActivity(activityResult.value);
  } else {
    ['#activityCalled','#activityWhatsapped','#activityShared','#activityTotal','#activityCost','#latestDailyCost'].forEach(id => qs(id).textContent = '—');
    qs('#activityCostChart').innerHTML = '';
    qs('#activityTrendScope').textContent = 'Daily query cost unavailable';
    qs('#activityError').hidden = false;
    qs('#activityError').textContent = `Property activity unavailable: ${activityResult.reason.message}`;
  }
  if (amplitudeResult.status === 'fulfilled') {
    renderAmplitude(amplitudeResult.value);
  } else {
    ['#liveUsers','#latestDau','#averageDau','#peakDau','#totalDownloads','#androidDownloads','#iosDownloads'].forEach(id => qs(id).textContent = '—');
    qs('#liveUsersMeta').textContent = 'Real-time source unavailable';
    qs('#dauChart').innerHTML = '';
    qs('#downloadsChart').innerHTML = '';
    qs('#amplitudeScopeNote').textContent = '';
    qs('#amplitudeError').hidden = false;
    qs('#amplitudeError').textContent = `App analytics unavailable: ${amplitudeResult.reason.message}`;
  }
  await loadRoster();
}
function renderBars(rows = []) {
  const el = qs('#listingBars');
  if (!rows?.length) { el.textContent = rows === null ? 'Listing trend unavailable' : 'No activity in this range'; return; }
  const recent = normalizeTemporalRows(rows).slice(-10);
  const values = recent.map(row => Number(row.count) || 0);
  const max = Math.max(1, ...values);
  el.innerHTML = recent.map((row,i) => `<div class="bar-unit" data-day="${bucketLabel(row.label)}"><span style="height:${values[i] ? Math.max(3,values[i]/max*100) : 0}%" title="${bucketLabel(row.label)} · ${fmt(values[i])} listings"></span></div>`).join('');
}
function renderMix(obj, expectedTotal, complete) {
  const donut = qs('#supplyDonut');
  donut.style.background = '';
  donut.innerHTML = '<div><strong>—</strong></div>';
  if (!complete) {
    setCountUp('#mixTotal', expectedTotal);
    qs('#mixLegend').textContent = '';
    qs('#supplyDataNote').textContent = 'Transaction-type breakdown unavailable.';
    return;
  }
  const total = Object.values(obj).reduce((a,b) => a+b, 0), colors = ['#a8df2d','#64a8ff','#9b87ff','#ffad5b','#a6b0ac'];
  if (!total) { setCountUp('#mixTotal', expectedTotal); qs('#mixLegend').innerHTML=''; qs('#supplyDataNote').textContent='No classified listing activity in this range.'; return; }
  let acc = 0;
  const stops = Object.values(obj).map((v,i) => { const start=acc; acc+=v/total*100; return `${colors[i]} ${start}% ${acc}%`; });
  const lead = Object.entries(obj).sort((a,b)=>b[1]-a[1])[0];
  qs('#supplyDonut').style.background = `conic-gradient(${stops.join(',')})`;
  qs('#supplyDonut').innerHTML = `<div><strong>${Math.round(lead[1]/total*100)}%</strong><span>${lead[0]}</span></div>`;
  qs('#mixLegend').innerHTML = Object.entries(obj).map(([k,v],i) => `<div class="mix-item"><i style="background:${colors[i]}"></i><span>${k}</span><b>${fmt(v)}</b></div>`).join('');
  setCountUp('#mixTotal', expectedTotal || total);
  const unclassified = Number(obj.Unclassified) || 0;
  qs('#supplyDataNote').textContent = unclassified
    ? `${fmt(unclassified)} listings (${(unclassified / Math.max(1, expectedTotal) * 100).toFixed(1)}%) have no valid transaction type and are shown as Unclassified.`
    : 'Transaction-type totals reconcile to the listing headline.';
}
function renderContributors(items = []) {
  qs('#leaderboard').innerHTML = items?.length ? items.slice(0,5).map((x,i) => {
    const name=x.fullName||'Unnamed contributor', initials=name.split(' ').map(s=>s[0]).slice(0,2).join('');
    return `<li><span class="rank">0${i+1}</span><span class="avatar">${initials}</span><span><strong>${name}</strong><small>•••• ${String(x.username||'').slice(-4)}</small></span><span class="contrib-count">${fmt(x.count)}</span></li>`;
  }).join('') : items === null ? '<li>Contributors unavailable</li>' : '<li>No contributors in this range</li>';
}
function renderCities(items = []) {
  const totalPages = Math.max(1, Math.ceil(items.length / state.cityPageSize));
  state.cityPage = Math.min(Math.max(0, state.cityPage), totalPages - 1);
  const start = state.cityPage * state.cityPageSize;
  const visibleItems = items.slice(start, start + state.cityPageSize);
  qs('#cityRows').innerHTML = visibleItems.length ? visibleItems.map(x => `<div class="city-row" role="row"><span class="city-name"><i class="city-code">${escapeHtml(x.code)}</i><span class="city-label">${escapeHtml(x.name)}</span></span><span>${metricText(x.users)}</span><span>${metricText(x.logins)}</span><span>${metricText(x.listings)}</span><span>${metricText(x.likes)}</span><span class="momentum"><i class="momentum-bar"><i style="width:${x.score ?? 0}%"></i></i><b>${metricText(x.score)}</b></span></div>`).join('') : `<div class="city-row">${state.data?.cityPartial ? 'City data unavailable' : 'No city activity in this range'}</div>`;
  qs('#cityPage').textContent = `Page ${state.cityPage + 1} of ${totalPages}`;
  qs('#cityPrev').disabled = state.cityPage === 0 || !items.length;
  qs('#cityNext').disabled = state.cityPage + 1 >= totalPages || !items.length;
  const excluded = state.data?.excludedCities;
  const totals = state.data?.cityTotals || {};
  const coverage = (value, total) => `${fmt(value)} (${(value / Math.max(1, total) * 100).toFixed(1)}%)`;
  const parts = excluded ? [
    excluded.users ? `${coverage(excluded.users, totals.users)} users` : '',
    excluded.logins ? `${coverage(excluded.logins, totals.logins)} logins` : '',
    excluded.listings ? `${coverage(excluded.listings, totals.listings)} listings` : '',
    excluded.likes ? `${coverage(excluded.likes, totals.likes)} likes` : ''
  ].filter(Boolean) : [];
  qs('#geoDataNote').textContent = state.data?.cityPartial ? 'Some city metrics are unavailable.' : parts.length
    ? `Data quality note: ${parts.join(', ')} without a valid city are excluded from this comparison.`
    : 'All records in this comparison have valid city information.';
}
function render() {
  const d=state.data,o=d.overview;
  [['#totalUsers',o.totalUsers],['#newUsers',o.newUsersInRange],['#activeUsers',d.uniqueActiveUsers],['#activeListings',o.totalActiveListings],['#newListings',o.newListingsInRange],['#newLikes',d.trackedLikesInRange],['#demandLikes',d.trackedLikesInRange],['#uniqueUsers',d.uniqueActiveUsers]].forEach(([id,v]) => setCountUp(id,v));
  setCountUp('#registrationCount', o.newUsersInRange);
  setCountUp('#loginCount', d.logins?.reduce((total,point)=>total+(Number(point.count)||0),0));
  chart('#trendChart',d.registrations,d.logins);
  chart('#likesChart',d.likes,null,true);
  renderBars(d.listings);
  renderMix(d.listingMix, o.newListingsInRange, d.mixComplete);
  if (Number(d.trackedListingsInRange)) setCountUp('#likesPerListing', Number(d.trackedLikesInRange) / Number(d.trackedListingsInRange), value => value.toFixed(2));
  else qs('#likesPerListing').textContent = 'N/A';
  qs('#likesScopeNote').textContent = d.likesScopeNote;
  const periodWord = state.groupBy === 'month' ? 'Monthly' : 'Daily';
  qs('#growthChartSubtitle').textContent = `${periodWord} registered users and ${periodWord.toLowerCase()} unique successful logins`;
  qs('#listingChartSubtitle').textContent = `New listings by ${state.groupBy === 'month' ? 'month' : 'day'}`;
  qs('#likesChartSubtitle').textContent = `${periodWord} date-ranged likes`;
  renderContributors(d.contributors);
  renderCities(d.cities);
}

function renderReconciliationAudit({ memberSummary, loginOverview, registrationTrend, loginTrend, listingOverview, listingTrend, likeOverview, likeTrend, unavailable }) {
  const sum = rows => (rows || []).reduce((total, row) => total + (Number(row.count) || 0), 0);
  const issues = [];
  if (memberSummary && registrationTrend && Number(memberSummary.filteredMembers) !== sum(registrationTrend)) issues.push('CRM registered-user headline and graph differ');
  if (loginOverview && loginTrend && Number(loginOverview.successfulLogins) !== sum(loginTrend)) issues.push('successful-login headline and graph differ');
  if (!qs('#typeSelect').value && listingOverview && listingTrend && Number(listingOverview.newListingsInRange) !== sum(listingTrend)) issues.push('listing headline and graph differ');
  if (likeOverview && likeTrend && Number(likeOverview.totalLikesInRange) !== sum(likeTrend)) issues.push('likes headline and graph differ');
  const warning = qs('#dashboardAuditError');
  warning.hidden = !issues.length && !unavailable.length;
  warning.textContent = [
    unavailable.length ? `Temporarily unavailable: ${unavailable.join(', ')}. Use Refresh to retry.` : '',
    issues.length ? `Data reconciliation warning: ${issues.join('; ')}.` : '',
  ].filter(Boolean).join(' ');
}
function clearDashboard(message) {
  ['#totalUsers','#newUsers','#activeUsers','#activeListings','#newListings','#newLikes','#demandLikes','#uniqueUsers','#growthRate','#successRate','#mixTotal','#registrationCount','#loginCount','#likesPerListing'].forEach(id => setCountUp(id, null));
  ['#trendChart','#likesChart','#listingBars','#mixLegend','#leaderboard','#cityRows'].forEach(id => qs(id).innerHTML='');
  qs('#executiveInsight').textContent=message;
  qs('#dataMode').textContent='CONNECTION ERROR';
  qs('#serviceState').textContent='Live API unavailable';
  qs('#supplyDataNote').textContent='';
  qs('#cityPage').textContent='Page 1 of 1';
  qs('#cityPrev').disabled=true;
  qs('#cityNext').disabled=true;
  qs('.status-dot').style.background='#d65b55';
}
async function refresh() {
  const btn=qs('#refreshBtn');
  if (btn.classList.contains('loading')) {
    state.refreshQueued = true;
    return;
  }
  btn.classList.add('loading');
  qs('#dataMode').textContent='LOADING';
  try {
    const range=dateRange();
    const rangeDays=Math.floor((Date.parse(`${range.toDate}T00:00:00Z`)-Date.parse(`${range.fromDate}T00:00:00Z`))/86400000)+1;
    if (rangeDays > 100 && state.groupBy === 'day') {
      state.groupBy='month';
      document.querySelectorAll('.segmented button').forEach(button=>button.classList.toggle('active',button.dataset.group==='month'));
    }
    const filters = { groupBy: state.groupBy };
    const market = qs('#citySelect').value;
    const requests = {
      overview: ['overview totals', api('/overview')],
      members: ['CRM registration counts', memberSummaryApi(true)],
      loginOverview: ['login counts', api('/logins/overview')],
      logins: ['login trend', api('/logins/trend', filters)],
      listingOverview: ['listing counts', api('/listings/overview')],
      listings: ['listing trend', api('/listings/trend', { ...filters, transactionType: qs('#typeSelect').value })],
      contributors: ['top contributors', api('/listings/top-contributors', { limit: 5 })],
      likeOverview: ['like counts', api('/likes/overview')],
      likes: ['likes trend', api('/likes/trend', filters)],
      userCities: ['registration cities', api('/users/by-city')],
      loginCities: ['login cities', api('/logins/by-city')],
      listingCities: ['listing cities', api('/listings/by-city')],
      likeCities: ['like cities', api('/engagement/by-city', { period: 'custom', cityBasis: 'user', ...range }, { city: false })
        .then(data => cityEngagementRows(data, range.fromDate, range.toDate)
          .filter(city => !market || normalizeCityCode(city.cityCode) === market)
          .map(city => ({ ...city, count: city.likes })))],
    };
    const listingTypes = ['Sale', 'Rent', 'Mandate', 'Requirement'];
    for (const type of listingTypes) {
      requests[type] = [`${type} listings`, api('/listings/overview', { transactionType: type })];
    }
    const trendQuery = params(filters);
    const entries = Object.entries(requests);
    const results = await Promise.allSettled(entries.map(([, [, request]]) => request));
    if (!document.body.classList.contains('authenticated')) return;
    const unavailable = [];
    const data = Object.fromEntries(entries.map(([key, [label]], index) => {
      const result = results[index];
      const value = result.status === 'fulfilled' ? result.value : null;
      if (value == null) unavailable.push(label);
      return [key, value ?? null];
    }));
    if (unavailable.length === entries.length) throw new Error('Dashboard metrics are temporarily unavailable. Use Refresh to retry.');
    const { overview: rawOverview, members: memberSummary, loginOverview, logins, listingOverview, listings, contributors, likeOverview, likes, userCities, loginCities, listingCities, likeCities } = data;
    const overview = {
      totalUsers: metricNumber(memberSummary?.totalMembers) ?? metricNumber(rawOverview?.totalUsers),
      newUsersInRange: metricNumber(memberSummary?.filteredMembers),
      totalActiveListings: metricNumber(listingOverview?.totalActiveListings) ?? metricNumber(rawOverview?.totalActiveListings),
      newListingsInRange: metricNumber(listingOverview?.newListingsInRange) ?? metricNumber(rawOverview?.newListingsInRange),
    };
    const usersByCity=groupCityRows(userCities ?? []), loginsByCity=groupCityRows(loginCities ?? []), listingsByCity=groupCityRows(listingCities ?? []), likesByCity=groupCityRows(likeCities ?? []);
    const uc=usersByCity.grouped, lc=loginsByCity.grouped, sc=listingsByCity.grouped, kc=likesByCity.grouped;
    const codes=[...new Set([...Object.keys(uc),...Object.keys(lc),...Object.keys(sc),...Object.keys(kc)])];
    const maxima={users:Math.max(1,...Object.values(uc).map(x=>x.count)),logins:Math.max(1,...Object.values(lc).map(x=>x.count)),listings:Math.max(1,...Object.values(sc).map(x=>x.count)),likes:Math.max(1,...Object.values(kc).map(x=>x.count))};
    mergeKnownCities(codes.map(code => { const source=uc[code]||lc[code]||sc[code]||kc[code]; return { cityCode: code, cityName: source.name }; }));
    const citySources = { users: userCities, logins: loginCities, listings: listingCities, likes: likeCities };
    const cityMetrics = { users: uc, logins: lc, listings: sc, likes: kc };
    const cityPartial = Object.values(citySources).some(source => source === null);
    const cityRows = codes.map(code => {
      const source = uc[code] || lc[code] || sc[code] || kc[code];
      const counts = Object.keys(citySources).map(key => [key, citySources[key] === null ? null : cityMetrics[key][code]?.count ?? 0]);
      const score = cityPartial ? null : Math.round(25 * counts.reduce((total, [key, count]) => total + count / maxima[key], 0));
      return { code, name: state.cityNames[code] || source.name, ...Object.fromEntries(counts), score,
        volume: counts.reduce((total, [, count]) => total + (count ?? 0), 0) };
    }).sort((a, b) => b.volume - a.volume);
    const listingMix = Object.fromEntries(listingTypes.map(type => [type, metricNumber(data[type]?.newListingsInRange)]));
    const mixComplete = Object.values(listingMix).every(value => value !== null);
    if (mixComplete && overview.newListingsInRange !== null) {
      const classified = Object.values(listingMix).reduce((total, value) => total + value, 0);
      if (overview.newListingsInRange > classified) listingMix.Unclassified = overview.newListingsInRange - classified;
    }
    const cityTotals = Object.fromEntries(Object.entries(citySources).map(([key, rows]) =>
      [key, rows?.reduce((sum, row) => sum + (metricNumber(row.count) ?? 0), 0)]));
    const trackedListingsInRange = listingMix.Mandate !== null && listingMix.Requirement !== null
      ? listingMix.Mandate + listingMix.Requirement : null;
    const snapshot = {
      overview, uniqueActiveUsers: loginOverview?.uniqueActiveUsers, registrations: null, logins, likes, listings,
      listingMix, mixComplete, trackedListingsInRange, trackedLikesInRange: metricNumber(likeOverview?.totalLikesInRange),
      likesScopeNote: likeOverview?.scopeNote || 'Covers date-ranged likes on Mandate and Requirement listings only.',
      contributors, cities: cityRows, cityTotals, cityPartial,
      excludedCities: { users: usersByCity.excluded, logins: loginsByCity.excluded, listings: listingsByCity.excluded, likes: likesByCity.excluded },
    };
    state.data = snapshot;
    const audit = { memberSummary, loginOverview, loginTrend: logins, listingOverview, listingTrend: listings, likeOverview, likeTrend: likes, unavailable };
    renderReconciliationAudit(audit);
    setCountUp('#growthRate', null);
    setCountUp('#successRate', loginOverview?.successRatePercent, value => `${value.toFixed(1)}%`);
    render();
    state.live=true;
    const highlights = [[overview.newUsersInRange, 'registered users'], [overview.newListingsInRange, 'new listings']]
      .filter(([value]) => value !== null).map(([value, label]) => `${fmt(value)} ${label}`);
    qs('#executiveInsight').textContent = highlights.length ? `${highlights.join(' and ')} in the selected period.` : 'Some metrics are temporarily unavailable.';
    const updateStatus = () => {
      qs('#dataMode').textContent = unavailable.length ? 'PARTIAL DATA' : 'TEST API';
      qs('#serviceState').textContent = unavailable.length ? 'Some data sources unavailable' : 'Test API · auto-refresh 5m';
      qs('.status-dot').style.background = unavailable.length ? '#d6a855' : '#9de36d';
    };
    updateStatus();
    void memberSummaryApi(false, trendQuery).catch(() => null).then(result => {
      if (state.data !== snapshot || state.refreshQueued || !document.body.classList.contains('authenticated')) return;
      const reg = result?.trendComplete && Array.isArray(result.trend) ? result.trend : null;
      if (!reg) unavailable.push('CRM registration trend');
      snapshot.registrations = reg;
      if (reg) {
        chart('#trendChart', reg, logins);
        const first = metricNumber(reg[0]?.count);
        const last = metricNumber(reg.at(-1)?.count);
        setCountUp('#growthRate', first > 0 && last !== null ? (last - first) / first * 100 : null,
          value => `${value >= 0 ? '+' : ''}${value.toFixed(1)}%`);
      }
      renderReconciliationAudit({ ...audit, registrationTrend: reg });
      updateStatus();
    });
    showToast(unavailable.length ? 'Dashboard refreshed with available data' : 'Dashboard refreshed with live Brokket data');
  } catch (error) {
    state.data=null;
    state.live=false;
    clearDashboard(error.message);
    qs('#dashboardAuditError').hidden = true;
    showToast(error.message);
  }
  if (document.body.classList.contains('authenticated')) await refreshAddendumData();
  const now=new Date().toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Kolkata'});
  qs('#lastUpdated').textContent=`Fetched ${now} · Asia/Kolkata`;
  btn.classList.remove('loading');
  if (state.refreshQueued) {
    state.refreshQueued = false;
    refresh();
  }
}
function showToast(msg) {
  const t=qs('#toast');
  t.textContent=msg;
  t.classList.add('show');
  clearTimeout(window.toastTimer);
  window.toastTimer=setTimeout(()=>t.classList.remove('show'),3500);
}
document.querySelectorAll('.segmented button').forEach(b=>b.addEventListener('click',()=>{document.querySelectorAll('.segmented button').forEach(x=>x.classList.remove('active'));b.classList.add('active');state.groupBy=b.dataset.group;refresh()}));
qs('#periodSelect').addEventListener('change', event => {
  if (event.target.value === 'custom') {
    openCustomDatePanel();
    return;
  }
  state.lastPreset = event.target.value;
  state.customRange = null;
  state.cityPage = 0;
  const customOption = event.target.querySelector('option[value="custom"]');
  customOption.textContent = 'Custom range…';
  refresh();
});
['#citySelect','#typeSelect'].forEach(id=>qs(id).addEventListener('change',()=>{state.cityPage=0;refresh()}));
qs('#closeDatePanel').addEventListener('click', closeCustomDatePanel);
qs('#clearDateRange').addEventListener('click', () => {
  state.customRange = null;
  state.lastPreset = '30';
  state.cityPage = 0;
  qs('#periodSelect').value = '30';
  qs('#periodSelect').querySelector('option[value="custom"]').textContent = 'Custom range…';
  qs('#customDatePanel').hidden = true;
  refresh();
});
qs('#todayDateRange').addEventListener('click', () => {
  const today = istToday();
  qs('#customFromDate').value = today;
  qs('#customToDate').value = today;
  qs('#customDateError').textContent = '';
});
qs('#applyDateRange').addEventListener('click', () => {
  const fromDate = qs('#customFromDate').value;
  const toDate = qs('#customToDate').value;
  if (!fromDate || !toDate) {
    qs('#customDateError').textContent = 'Select both start and end dates.';
    return;
  }
  if (fromDate > toDate) {
    qs('#customDateError').textContent = 'Start date must be before or equal to end date.';
    return;
  }
  state.customRange = { fromDate, toDate };
  state.cityPage = 0;
  const option = qs('#periodSelect').querySelector('option[value="custom"]');
  option.textContent = `${fromDate} – ${toDate}`;
  qs('#periodSelect').value = 'custom';
  qs('#customDatePanel').hidden = true;
  refresh();
});
document.addEventListener('click', event => {
  if (!qs('.date-filter-wrap').contains(event.target) && !qs('#customDatePanel').hidden) closeCustomDatePanel();
});
qs('#autopayFilter').addEventListener('change', event => { state.rosterAutopay = event.target.value; state.rosterPage = 0; loadRoster(); });
qs('#rosterPrev').addEventListener('click', () => { if (state.rosterPage > 0) { state.rosterPage -= 1; loadRoster(); } });
qs('#rosterNext').addEventListener('click', () => { state.rosterPage += 1; loadRoster(); });
qs('#cityPrev').addEventListener('click', () => { if (state.cityPage > 0) { state.cityPage -= 1; renderCities(state.data?.cities || []); } });
qs('#cityNext').addEventListener('click', () => { const total = state.data?.cities?.length || 0; if ((state.cityPage + 1) * state.cityPageSize < total) { state.cityPage += 1; renderCities(state.data.cities); } });
qs('#saveReportSettings').addEventListener('click', saveReportSettings);
qs('#generateReport').addEventListener('click', generateDailyReport);
qs('#refreshReports').addEventListener('click', () => loadReports().catch(showReportLoadError));
qs('#refreshBtn').addEventListener('click',refresh);
qs('#scopeInfo').addEventListener('click',e=>e.currentTarget.setAttribute('aria-expanded',e.currentTarget.getAttribute('aria-expanded')!=='true'));
const mobileMenu = qs('.mobile-menu');
const sidebar = qs('.sidebar');
const closeMobileNavigation = () => {
  sidebar.classList.remove('open');
  mobileMenu.setAttribute('aria-expanded', 'false');
};
mobileMenu.addEventListener('click', () => {
  const isOpen = sidebar.classList.toggle('open');
  mobileMenu.setAttribute('aria-expanded', String(isOpen));
});
qs('#sidebarBackdrop').addEventListener('click', closeMobileNavigation);
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') closeMobileNavigation();
});
function syncActiveNav() {
  const target = window.location.hash || '#overview';
  document.querySelectorAll('.nav-item').forEach(item => {
    const active = item.getAttribute('href') === target;
    item.classList.toggle('active', active);
    if (active) item.setAttribute('aria-current', 'page');
    else item.removeAttribute('aria-current');
  });
}
document.querySelectorAll('.nav-item').forEach(a=>a.addEventListener('click',()=>{syncActiveNav();closeMobileNavigation()}));
window.addEventListener('hashchange', syncActiveNav);
syncActiveNav();
qs('#loginForm').addEventListener('submit', async event => {
  event.preventDefault();
  const submit = event.currentTarget.querySelector('button[type="submit"]');
  submit.disabled = true;
  submit.textContent = 'Signing in…';
  qs('#loginError').textContent = '';
  try {
    const response = await fetch('/api/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        countryCode: qs('#loginCountryCode').value,
        phone: qs('#loginNumber').value,
        password: qs('#loginPassword').value
      })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.message || 'Unable to sign in.');
    unlockDashboard();
    await loadCities().catch(() => {});
    await refresh();
    scheduleAutoRefresh();
    scrollToCurrentSection();
  } catch (error) {
    qs('#loginError').textContent = error.message;
  } finally {
    submit.disabled = false;
    submit.textContent = 'Sign in';
  }
});
qs('#logoutBtn').addEventListener('click', async () => {
  window.clearInterval(window.dashboardRefreshTimer);
  window.clearInterval(window.amplitudeLiveRefreshTimer);
  await fetch('/api/auth', { method: 'DELETE' }).catch(() => {});
  lockDashboard('You have signed out.');
});
startDashboard().catch(() => lockDashboard('Unable to verify your session. Please sign in.'));
