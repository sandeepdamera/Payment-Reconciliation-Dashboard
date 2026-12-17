{
const $ = id => document.getElementById(id);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const money = c => usd.format(c / 100);
const signed = c => (c > 0 ? '+' : c < 0 ? '−' : '') + usd.format(Math.abs(c) / 100);
const int = n => n.toLocaleString('en-US');
const PAGE = 20;
const CATS = {
  missing: { label: 'Missing settlement', color: 'var(--grey)' },
  duplicate: { label: 'Duplicate reference', color: 'var(--acc)' },
  amount: { label: 'Amount discrepancy', color: 'var(--blue)' }
};

let state = { mode: 'naive', cat: 'all', q: '', sort: 'ref', page: 0, sel: null, src: 'demo', runs: 2 };
let data, res, known, second;

function load() {
  if (state.src === 'paste') {
    const L = Recon.parseCsv($('led').value, 'ledger'), S = Recon.parseCsv($('set').value, 'settlement');
    const bad = [L.errors.length && 'ledger lines ' + L.errors.join(', '), S.errors.length && 'settlement lines ' + S.errors.join(', ')].filter(Boolean);
    $('pastenote').textContent = (bad.length ? 'Skipped ' + bad.join('; ') + '. ' : '') + int(L.rows.length) + ' ledger and ' + int(S.rows.length) + ' settlement rows reconciled.';
    data = { ledger: L.rows, settlements: S.rows };
    known = null;
    second = Recon.reconcile(Recon.parseCsv($('led').value, 'ledger').rows, Recon.parseCsv($('set').value, 'settlement').rows);
  } else {
    data = Recon.generate();
    known = data.known;
    const again = Recon.generate();
    second = Recon.reconcile(again.ledger, again.settlements);
  }
  res = Recon.reconcile(data.ledger, data.settlements);
}

function header() {
  const dup = res.categories.duplicate.count, pct = (res.overstatement * 100).toFixed(2);
  if (state.src === 'paste') {
    $('headline').textContent = dup
      ? int(dup) + ' duplicate reference' + (dup === 1 ? '' : 's') + ' overstated your ledger by ' + pct + '%'
      : 'No duplicate references in your data';
    $('srcnote').textContent = 'Your pasted data, reconciled in this browser. Amounts are whole cents.';
  } else {
    $('headline').textContent = int(dup) + ' duplicate references overstated the ledger by ' + pct + '%';
    $('srcnote').textContent = 'Synthetic data, generated in your browser from seed ' + data.seed + '. Amounts are whole cents.';
  }
  $('lede').textContent = 'A direct LEFT JOIN of ' + int(res.ledgerCount) + ' ledger entries to ' + int(res.settlementCount) +
    ' settlement records returns ' + int(res.naive.rows) + ' rows. Grouping settlements by payment reference first returns one row per ledger entry and keeps the duplicate count for review.';
}

function instrument() {
  const naive = state.mode === 'naive';
  const j = naive ? res.naive : res.grouped;
  const pct = res.ledgerTotal ? (j.total - res.ledgerTotal) / res.ledgerTotal * 100 : 0;
  $('m-naive').setAttribute('aria-pressed', naive);
  $('m-grouped').setAttribute('aria-pressed', !naive);
  $('r-rows').textContent = int(j.rows);
  $('r-total').textContent = money(j.total);
  const pe = $('r-pct');
  pe.textContent = (pct > 0 ? '+' : '') + pct.toFixed(2) + '%';
  pe.className = pct > 0.00001 ? 'hot' : '';
  $('modenote').textContent = naive
    ? int(res.naive.rows - res.ledgerCount) + ' extra rows from references settled more than once'
    : 'One row per ledger entry; dup_count kept for review';

  // scale
  const sc = $('scale'), w = sc.clientWidth || 600;
  const maxPct = res.overstatement * 100;
  const lo = -0.25, hi = Math.max(1.25, Math.ceil(maxPct * 4) / 4 + 0.25);
  const x = v => ((Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo) * 100) + '%';
  const step = (hi - lo) / 0.25 > 12 ? 1 : 0.25;
  const labelEvery = w < 520 ? 2 : 1;
  let html = '<div class="track"></div>';
  let k = 0;
  for (let v = lo; v <= hi + 1e-9; v += step, k++) {
    const show = k % labelEvery === 0;
    const edge = v <= lo + 1e-9 ? ' style="transform:none"' : v + step > hi + 1e-9 ? ' style="transform:translateX(-100%)"' : '';
    html += '<div class="tick' + (show ? '' : ' minor') + '" style="left:' + x(v) + '">' +
      (show ? '<i' + edge + '>' + (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(2) + '%</i>' : '') + '</div>';
  }
  html += '<div class="zero" style="left:' + x(0) + '"><i>Ledger ' + esc(money(res.ledgerTotal)) + '</i></div>';
  const right = pct > (hi - lo) * 0.6 + lo;
  html += '<div class="ptr" id="ptr" style="left:' + x(pct) + '"><i style="' + (right ? 'right:6px' : 'left:6px') + '">' +
    (naive ? 'Naive join ' : 'Grouped join ') + (pct > 0 ? '+' : '') + pct.toFixed(2) + '%</i></div>';
  if (sc.dataset.mode !== state.mode || sc.dataset.w !== String(Math.round(w / 40))) {
    const prev = sc.querySelector('#ptr')?.style.left;
    sc.innerHTML = html;
    if (prev) { const p = $('ptr'); const to = p.style.left; p.style.left = prev; p.offsetWidth; p.style.left = to; }
    sc.dataset.mode = state.mode; sc.dataset.w = String(Math.round(w / 40));
  }

  $('sql').innerHTML = naive
    ? '<span class="c">-- Naive: a reference settled twice yields two rows (' + int(res.naive.rows) + ' rows)</span>\n' +
      'SELECT l.payment_ref, l.amount_cents, s.amount_cents AS settled_cents\nFROM   dbo.Ledger l\nLEFT JOIN dbo.Settlements s ON s.payment_ref = l.payment_ref;'
    : '<span class="c">-- Grouped: one row per ledger entry, duplicates counted (' + int(res.grouped.rows) + ' rows)</span>\n' +
      'WITH s AS (\n  SELECT payment_ref, COUNT(*) AS dup_count, SUM(amount_cents) AS settled_cents\n  FROM   dbo.Settlements\n  GROUP BY payment_ref\n)\n' +
      'SELECT l.payment_ref, l.amount_cents, s.settled_cents, s.dup_count\nFROM   dbo.Ledger l\nLEFT JOIN s ON s.payment_ref = l.payment_ref;';
}

function totals() {
  const keys = ['matched', 'missing', 'duplicate', 'amount'];
  const names = { matched: 'Matched', missing: 'Missing settlements', duplicate: 'Duplicate references', amount: 'Amount discrepancies' };
  const colors = { matched: 'var(--ok)', missing: 'var(--grey)', duplicate: 'var(--acc)', amount: 'var(--blue)' };
  const max = Math.max(1, ...keys.map(k => Math.abs(res.categories[k].settlement - res.categories[k].ledger)));
  $('tot').tBodies[0].innerHTML = keys.map(k => {
    const c = res.categories[k], d = c.settlement - c.ledger, wpc = Math.abs(d) / max * 50;
    return '<tr><td><span class="dot" style="background:' + colors[k] + '"></span>' + names[k] + '</td><td>' + int(c.count) +
      '</td><td>' + money(c.ledger) + '</td><td>' + money(c.settlement) + '</td><td class="' + (d < 0 ? 'neg' : '') + '">' + signed(d) +
      '</td><td><div class="bar"><span style="background:' + colors[k] + ';' + (d < 0 ? 'right:50%' : 'left:50%') + ';width:' + wpc + '%"></span></div></td></tr>';
  }).join('');
  const d = res.settlementTotal - res.ledgerTotal;
  $('tot').tFoot.innerHTML = '<tr><td>Total</td><td>' + int(res.ledgerCount) + '</td><td>' + money(res.ledgerTotal) + '</td><td>' +
    money(res.settlementTotal) + '</td><td class="' + (d < 0 ? 'neg' : '') + '">' + signed(d) + '</td><td></td></tr>' +
    (res.orphans.length ? '<tr><td colspan="6" class="note" style="text-align:left;font-weight:400">' + int(res.orphans.length) +
      ' settlement records have no ledger entry and are not in the categories above.</td></tr>' : '');
}

function filtered() {
  const q = state.q.trim().toLowerCase();
  let list = res.exceptions.filter(e => (state.cat === 'all' || e.category === state.cat) &&
    (!q || e.ref.toLowerCase().includes(q) || String(e.ledger.counterparty).toLowerCase().includes(q)));
  const by = {
    ref: (a, b) => a.ref < b.ref ? -1 : a.ref > b.ref ? 1 : 0,
    abs: (a, b) => Math.abs(b.diff) - Math.abs(a.diff),
    date: (a, b) => (a.ledger.date < b.ledger.date ? -1 : a.ledger.date > b.ledger.date ? 1 : 0) || (a.ref < b.ref ? -1 : 1)
  };
  return list.slice().sort(by[state.sort] || by.ref);
}

function table() {
  const counts = { all: res.exceptions.length };
  res.exceptions.forEach(e => counts[e.category] = (counts[e.category] || 0) + 1);
  $('chips').innerHTML = [['all', 'All']].concat(Object.keys(CATS).map(k => [k, CATS[k].label])).map(([k, l]) =>
    '<button class="chip" data-cat="' + k + '" aria-pressed="' + (state.cat === k) + '">' +
    (k !== 'all' ? '<span class="dot" style="background:' + CATS[k].color + '"></span>' : '') + l + '<small>' + int(counts[k] || 0) + '</small></button>').join('');

  const list = filtered();
  const pages = Math.max(1, Math.ceil(list.length / PAGE));
  state.page = Math.min(state.page, pages - 1);
  const rows = list.slice(state.page * PAGE, state.page * PAGE + PAGE);
  if (!list.find(e => e.ref === state.sel)) state.sel = rows[0]?.ref ?? null;
  $('rows').innerHTML = rows.length ? rows.map(e =>
    '<tr tabindex="0" data-ref="' + esc(e.ref) + '" aria-selected="' + (e.ref === state.sel) + '"><td class="mono">' + esc(e.ref) +
    '</td><td title="' + CATS[e.category].label + '"><span class="dot" style="background:' + CATS[e.category].color + '"></span><span class="cl">' + CATS[e.category].label + '</span>' +
    '</td><td>' + money(e.ledgerAmount) + '</td><td>' + (e.dupCount ? money(e.settledAmount) + (e.dupCount > 1 ? ' <span class="note">×' + e.dupCount + '</span>' : '') : '—') +
    '</td><td class="' + (e.diff < 0 ? 'neg' : '') + '">' + signed(e.diff) + '</td></tr>').join('')
    : '<tr><td colspan="5" class="note">No exceptions match.</td></tr>';
  $('pageinfo').textContent = list.length ? 'Rows ' + int(state.page * PAGE + 1) + '–' + int(state.page * PAGE + rows.length) + ' of ' + int(list.length) + ' · page ' + (state.page + 1) + ' of ' + pages : '0 rows';
  $('prev').disabled = state.page === 0;
  $('next').disabled = state.page >= pages - 1;
  drill();
}

function drill() {
  const e = res.exceptions.find(x => x.ref === state.sel);
  const d = $('drill');
  if (!e) { d.innerHTML = '<p class="note">Select an exception to see its original transactions.</p>'; return; }
  const l = e.ledger, c = CATS[e.category];
  const why = e.category === 'missing'
    ? 'No settlement record carries this reference, so ' + money(l.amount) + ' is recorded in the ledger but never settled.'
    : e.category === 'duplicate'
      ? 'Settled ' + e.dupCount + ' times. The naive join returns ' + e.dupCount + ' rows for this entry and counts ' + money(l.amount) + ' ' + e.dupCount +
        ' times; the grouped join returns one row with dup_count = ' + e.dupCount + '.'
      : 'Settled for ' + money(e.settledAmount) + ', which is ' + money(Math.abs(e.diff)) + (e.diff > 0 ? ' more' : ' less') + ' than the ledger amount.';
  d.innerHTML =
    '<span class="tag" style="color:' + c.color + '">' + c.label + '</span>' +
    '<h3 class="mono" style="margin-top:10px">' + esc(e.ref) + '</h3>' +
    '<p class="sub" style="margin-top:14px">Ledger entry</p>' +
    '<dl class="kv"><dt>Entry</dt><dd class="mono">' + esc(l.id) + '</dd><dt>Date</dt><dd>' + esc(l.date || '—') + '</dd>' +
    '<dt>Counterparty</dt><dd>' + esc(l.counterparty || '—') + '</dd>' + (l.method ? '<dt>Method</dt><dd>' + esc(l.method) + '</dd>' : '') +
    '<dt>Amount</dt><dd>' + money(l.amount) + ' <span class="note mono">(' + l.amount + ' ¢)</span></dd></dl>' +
    '<p class="sub">Settlement records (' + e.settlements.length + ')</p>' +
    (e.settlements.length ? '<div class="scroll"><table><thead><tr><th>Record</th><th>Date</th><th>Batch</th><th>Amount</th></tr></thead><tbody>' +
      e.settlements.map(s => '<tr><td class="mono">' + esc(s.id) + '</td><td>' + esc(s.date || '—') + '</td><td class="mono">' + esc(s.batch || '—') +
        '</td><td>' + money(s.amount) + '</td></tr>').join('') + '</tbody></table></div>'
      : '<p class="note">None found.</p>') +
    '<p class="why">' + esc(why) + '</p>';
}

function pipeline() {
  const step = (st, title, detail) => '<li><span class="m ' + st + '">' + (st === 'bad' ? '!' : st === 'wait' ? '·' : '✓') + '</span><div><b>' + title + '</b><div class="note">' + detail + '</div></div></li>';
  const out = [];
  out.push(step('', 'Imported ' + int(res.ledgerCount) + ' ledger entries and ' + int(res.settlementCount) + ' settlement records',
    'Ledger ' + money(res.ledgerTotal) + ', settlements ' + money(res.settlementTotal) + ', stored as whole cents'));
  let ok = true;
  if (known) {
    const v = Recon.verify(res, known);
    const plural = { missing: ['missing settlement', 'missing settlements'], duplicate: ['duplicate reference', 'duplicate references'], amount: ['amount discrepancy', 'amount discrepancies'] };
    const per = Object.keys(CATS).map(k => int(res.categories[k].count) + ' ' + plural[k][res.categories[k].count === 1 ? 0 : 1]).join(', ');
    const countOk = v.found === v.expected && Object.keys(CATS).every(k => res.categories[k].count === (v.perCategory[k] || 0));
    out.push(step(countOk ? '' : 'bad', 'Found ' + int(v.found) + ' of ' + int(v.expected) + ' known exceptions', per));
    out.push(step(v.ok ? '' : 'bad', v.ok ? 'Every affected reference is in the right category' : 'Mismatched references',
      v.ok ? 'Payment reference and category compared for all ' + int(v.expected) + ' entries on the known list'
        : int(v.missed.length) + ' missed, ' + int(v.wrongCategory.length) + ' in the wrong category, ' + int(v.unexpected.length) + ' unexpected'));
    ok = countOk && v.ok;
  } else {
    out.push(step('wait', 'No known-exception list for pasted data', 'Category check skipped; ' + int(res.exceptions.length) + ' exceptions found'));
  }
  const same = second.checksum === res.checksum;
  out.push(step(same ? '' : 'bad', same ? 'Repeated import left counts and totals unchanged' : 'Repeated import changed the results',
    'Import ' + (state.runs - 1) + ' checksum ' + res.checksum + ', import ' + state.runs + ' checksum ' + second.checksum));
  ok = ok && same;
  out.push(step(ok ? '' : 'bad', ok ? 'Ready to build the Docker image' : 'Image build blocked', ok ? 'All checks passed' : 'Fix the failing check first'));
  $('steps').innerHTML = out.join('');
}

function render() { header(); instrument(); totals(); table(); pipeline(); save(); }
function save() { window.claude?.hot?.snapshot?.(() => ({ ...state, led: $('led').value, set: $('set').value })); }

// events
$('m-naive').addEventListener('click', () => { state.mode = 'naive'; instrument(); save(); });
$('m-grouped').addEventListener('click', () => { state.mode = 'grouped'; instrument(); save(); });
$('chips').addEventListener('click', ev => { const b = ev.target.closest('[data-cat]'); if (!b) return; state.cat = b.dataset.cat; state.page = 0; state.sel = null; table(); save(); });
$('q').addEventListener('input', () => { state.q = $('q').value; state.page = 0; table(); save(); });
$('sort').addEventListener('change', () => { state.sort = $('sort').value; state.page = 0; table(); save(); });
$('prev').addEventListener('click', () => { state.page--; state.sel = null; table(); save(); });
$('next').addEventListener('click', () => { state.page++; state.sel = null; table(); save(); });
const pick = tr => { if (!tr) return; state.sel = tr.dataset.ref; document.querySelectorAll('#rows tr').forEach(r => r.setAttribute('aria-selected', r === tr)); drill(); save(); if (innerWidth <= 900) $('drill').scrollIntoView({ block: 'nearest' }); };
$('rows').addEventListener('click', ev => pick(ev.target.closest('tr[data-ref]')));
$('rows').addEventListener('keydown', ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); pick(ev.target.closest('tr[data-ref]')); } });
$('rerun').addEventListener('click', () => {
  state.runs++;
  const prev = second.checksum;
  if (state.src === 'paste') second = Recon.reconcile(Recon.parseCsv($('led').value, 'ledger').rows, Recon.parseCsv($('set').value, 'settlement').rows);
  else { const g = Recon.generate(); second = Recon.reconcile(g.ledger, g.settlements); }
  $('runnote').textContent = 'Import ' + state.runs + ' finished; checksum ' + (second.checksum === prev ? 'unchanged' : 'changed') + '.';
  pipeline(); save();
});
$('usePaste').addEventListener('click', () => { state.src = 'paste'; state.page = 0; state.sel = null; state.cat = 'all'; load(); render(); });
$('useDemo').addEventListener('click', () => { state.src = 'demo'; state.page = 0; state.sel = null; state.cat = 'all'; $('pastenote').textContent = ''; load(); render(); });
['led', 'set'].forEach(id => $(id).addEventListener('input', save));
const ro = new ResizeObserver(() => res && instrument());
ro.observe($('scale'));

function start(saved) {
  if (saved && typeof saved === 'object') {
    for (const k of Object.keys(state)) if (k in saved) state[k] = saved[k];
    if (typeof saved.led === 'string') $('led').value = saved.led;
    if (typeof saved.set === 'string') $('set').value = saved.set;
  }
  $('q').value = state.q; $('sort').value = state.sort;
  load(); render();
}
const hot = window.claude?.hot;
if (hot?.ready) hot.ready(start); else start(hot?.data ?? {});
}
