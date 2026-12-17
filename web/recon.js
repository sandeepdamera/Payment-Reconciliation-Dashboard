/*
 * Reconciliation engine: deterministic synthetic data + ledger/settlement matching.
 * All amounts are integers in whole cents, so no floating point rounding ever touches a total.
 * Works in the browser (window.Recon) and in Node (require('./recon.js')).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Recon = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const SEED = 20261217;
  const N = 10000;            // ledger entries
  const PER_CATEGORY = 100;   // seeded exceptions per category
  const TARGET_OVERSTATEMENT = 0.0093;

  const COUNTERPARTIES = [
    'Northwind Supplies', 'Harbor Freight Co', 'Bluebird Analytics', 'Cedar Lane Foods', 'Atlas Office Partners',
    'Riverbend Logistics', 'Summit Health Group', 'Pioneer Print Works', 'Quarry Street Cafe', 'Lumen Energy',
    'Kestrel Software', 'Oakridge Rentals', 'Maple & Main Retail', 'Granite Payroll', 'Silverline Telecom',
    'Brightwater Utilities', 'Copperfield Insurance', 'Ironwood Builders', 'Juniper Travel', 'Meadowview Clinics'
  ];
  const METHODS = ['ACH', 'Card', 'Wire', 'RTP'];

  // mulberry32: small, fast, deterministic PRNG
  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const pad = (n, w) => String(n).padStart(w, '0');
  const DAY = 86400000;
  const BASE = Date.UTC(2026, 10, 1); // 1 Nov 2026
  function isoDay(ms) {
    const d = new Date(ms);
    return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1, 2) + '-' + pad(d.getUTCDate(), 2);
  }

  /** Generate 10,000 ledger entries and 10,000 settlement records with 300 seeded exceptions. */
  function generate(seed) {
    const r = rng(seed == null ? SEED : seed);
    const gauss = () => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());

    // unique payment references
    const refs = new Set();
    while (refs.size < N) refs.add('PAY-' + (100000 + Math.floor(r() * 900000)));
    const refList = [...refs];

    const ledger = refList.map((ref, i) => {
      const day = Math.floor(r() * 30);
      const amount = Math.min(2500000, Math.max(500, Math.round(Math.exp(Math.log(28000) + 0.9 * gauss()))));
      return {
        id: 'LG-' + pad(i + 1, 5),
        ref,
        date: isoDay(BASE + day * DAY),
        dayIndex: day,
        counterparty: COUNTERPARTIES[Math.floor(r() * COUNTERPARTIES.length)],
        method: METHODS[Math.floor(r() * METHODS.length)],
        amount
      };
    });

    // choose 300 distinct ledger rows for the exceptions (partial Fisher-Yates)
    const idx = ledger.map((_, i) => i);
    for (let i = 0; i < 3 * PER_CATEGORY; i++) {
      const j = i + Math.floor(r() * (N - i));
      [idx[i], idx[j]] = [idx[j], idx[i]];
    }
    const missing = new Set(idx.slice(0, PER_CATEGORY));
    const dup = idx.slice(PER_CATEGORY, 2 * PER_CATEGORY);
    const dupSet = new Set(dup);
    const amountSet = new Set(idx.slice(2 * PER_CATEGORY, 3 * PER_CATEGORY));

    // Tune the duplicated entries so the naive join overstates the ledger by 0.93%.
    // overstatement = D / T where D = sum of duplicated amounts, T = ledger total = R + D.
    const total = ledger.reduce((s, l) => s + l.amount, 0);
    const dCur = dup.reduce((s, i) => s + ledger[i].amount, 0);
    const rest = total - dCur;
    const dTarget = Math.round(TARGET_OVERSTATEMENT * rest / (1 - TARGET_OVERSTATEMENT));
    let acc = 0;
    dup.forEach((i, k) => {
      if (k < dup.length - 1) {
        ledger[i].amount = Math.max(100, Math.round(ledger[i].amount * dTarget / dCur));
        acc += ledger[i].amount;
      } else {
        ledger[i].amount = dTarget - acc;
      }
    });

    // settlement records: one per ledger entry, none for missing, two for duplicates
    const raw = [];
    ledger.forEach((l, i) => {
      if (missing.has(i)) return;
      const lag = 1 + Math.floor(r() * 3);
      const sDay = BASE + (l.dayIndex + lag) * DAY;
      let amount = l.amount;
      if (amountSet.has(i)) {
        let delta = (1 + Math.floor(r() * 2499)) * (r() < 0.5 ? -1 : 1);
        if (amount + delta <= 0) delta = -delta;
        amount += delta;
      }
      const batch = 'BT-' + isoDay(sDay).replace(/-/g, '') + '-' + pad(1 + Math.floor(r() * 4), 2);
      raw.push({ ref: l.ref, date: isoDay(sDay), ms: sDay, batch, amount });
      if (dupSet.has(i)) {
        const sDay2 = sDay + (r() < 0.5 ? 0 : DAY);
        raw.push({ ref: l.ref, date: isoDay(sDay2), ms: sDay2, batch: 'BT-' + isoDay(sDay2).replace(/-/g, '') + '-R1', amount });
      }
    });
    raw.sort((a, b) => a.ms - b.ms || (a.ref < b.ref ? -1 : a.ref > b.ref ? 1 : 0) || (a.batch < b.batch ? -1 : 1));
    const settlements = raw.map((s, k) => ({ id: 'ST-' + pad(k + 1, 5), ref: s.ref, date: s.date, batch: s.batch, amount: s.amount }));
    ledger.forEach(l => delete l.dayIndex);

    const known = [];
    missing.forEach(i => known.push({ ref: ledger[i].ref, category: 'missing' }));
    dup.forEach(i => known.push({ ref: ledger[i].ref, category: 'duplicate' }));
    amountSet.forEach(i => known.push({ ref: ledger[i].ref, category: 'amount' }));

    return { seed: seed == null ? SEED : seed, ledger, settlements, known };
  }

  /**
   * Reconcile ledger against settlements.
   * naive:   LEFT JOIN settlements directly; a reference settled twice yields two rows.
   * grouped: GROUP BY ref first, then LEFT JOIN; one row per ledger entry, dup_count kept.
   */
  function reconcile(ledger, settlements) {
    const groups = new Map();
    for (const s of settlements) {
      const g = groups.get(s.ref);
      if (g) g.push(s); else groups.set(s.ref, [s]);
    }

    const cats = { matched: blank(), missing: blank(), duplicate: blank(), amount: blank() };
    const exceptions = [];
    let ledgerTotal = 0, naiveRows = 0, naiveTotal = 0;
    const ledgerRefs = new Set();

    for (const l of ledger) {
      ledgerRefs.add(l.ref);
      const g = groups.get(l.ref) || [];
      const n = Math.max(1, g.length);
      ledgerTotal += l.amount;
      naiveRows += n;
      naiveTotal += l.amount * n;
      const settled = g.reduce((s, x) => s + x.amount, 0);
      let category = 'matched';
      if (g.length === 0) category = 'missing';
      else if (g.length > 1) category = 'duplicate';
      else if (settled !== l.amount) category = 'amount';
      const c = cats[category];
      c.count++; c.ledger += l.amount; c.settlement += settled;
      if (category !== 'matched') {
        exceptions.push({ ref: l.ref, category, ledger: l, settlements: g, ledgerAmount: l.amount, settledAmount: settled, diff: settled - l.amount, dupCount: g.length });
      }
    }

    const orphans = settlements.filter(s => !ledgerRefs.has(s.ref));
    const settlementTotal = settlements.reduce((s, x) => s + x.amount, 0);

    const result = {
      ledgerCount: ledger.length,
      settlementCount: settlements.length,
      ledgerTotal,
      settlementTotal,
      naive: { rows: naiveRows, total: naiveTotal },
      grouped: { rows: ledger.length, total: ledgerTotal },
      overstatement: ledgerTotal ? (naiveTotal - ledgerTotal) / ledgerTotal : 0,
      categories: cats,
      exceptions,
      orphans
    };
    result.checksum = checksum(result);
    return result;
  }

  function blank() { return { count: 0, ledger: 0, settlement: 0 }; }

  // FNV-1a over counts, totals and every exception reference + category
  function checksum(res) {
    let h = 0x811c9dc5;
    const feed = str => { for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } };
    feed([res.ledgerCount, res.settlementCount, res.ledgerTotal, res.settlementTotal, res.naive.rows, res.naive.total].join('|'));
    for (const k of Object.keys(res.categories)) { const c = res.categories[k]; feed(k + c.count + ':' + c.ledger + ':' + c.settlement); }
    for (const e of res.exceptions) feed(e.ref + e.category + e.diff);
    return h.toString(16).padStart(8, '0');
  }

  /** Compare detected exceptions with the known list (the CI check). */
  function verify(res, known) {
    const want = new Map(known.map(k => [k.ref, k.category]));
    const got = new Map(res.exceptions.map(e => [e.ref, e.category]));
    const perCategory = {};
    for (const k of known) perCategory[k.category] = (perCategory[k.category] || 0) + 1;
    const wrongCategory = [], unexpected = [], missed = [];
    for (const [ref, cat] of got) {
      if (!want.has(ref)) unexpected.push(ref);
      else if (want.get(ref) !== cat) wrongCategory.push(ref);
    }
    for (const ref of want.keys()) if (!got.has(ref)) missed.push(ref);
    return { expected: known.length, found: got.size, perCategory, wrongCategory, unexpected, missed, ok: !wrongCategory.length && !unexpected.length && !missed.length };
  }

  /** Parse "1,234.56" / "-12.5" / "$40" into whole cents without floating point. */
  function toCents(text) {
    const s = String(text).trim().replace(/[$,\s]/g, '');
    const m = /^(-)?(\d*)(?:\.(\d{0,2})\d*)?$/.exec(s);
    if (!m || (m[2] === '' && !m[3])) return null;
    const cents = parseInt(m[2] || '0', 10) * 100 + parseInt((m[3] || '').padEnd(2, '0') || '0', 10);
    return m[1] ? -cents : cents;
  }

  /** Parse pasted CSV of ref,amount[,date,...]; a header row is skipped. */
  function parseCsv(text, kind) {
    const rows = [], errors = [];
    String(text).split(/\r?\n/).forEach((line, i) => {
      if (!line.trim()) return;
      const f = line.split(/[,;\t]/).map(x => x.trim().replace(/^"|"$/g, ''));
      if (i === 0 && toCents(f[1]) === null) return; // header
      const amount = toCents(f[1]);
      if (!f[0] || amount === null) { errors.push(i + 1); return; }
      const n = rows.length + 1;
      rows.push(kind === 'ledger'
        ? { id: 'LG-' + pad(n, 5), ref: f[0], amount, date: f[2] || '', counterparty: f[3] || '', method: f[4] || '' }
        : { id: 'ST-' + pad(n, 5), ref: f[0], amount, date: f[2] || '', batch: f[3] || '' });
    });
    return { rows, errors };
  }

  return { SEED, generate, reconcile, verify, toCents, parseCsv };
});
