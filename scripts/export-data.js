#!/usr/bin/env node
/*
 * Writes the seeded synthetic data set to data/ as CSV, plus the known-exception list
 * the pipeline compares against, and prints the reconciliation summary.
 *
 *   node scripts/export-data.js [seed]
 */
'use strict';
const fs = require('fs');
const path = require('path');
const Recon = require('../web/recon.js');

const seed = process.argv[2] ? Number(process.argv[2]) : Recon.SEED;
const out = path.join(__dirname, '..', 'data');
fs.mkdirSync(out, { recursive: true });

const data = Recon.generate(seed);
const csv = (rows, cols) => [cols.join(',')].concat(rows.map(r => cols.map(c => {
  const v = String(r[c] ?? '');
  return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
}).join(','))).join('\n') + '\n';

fs.writeFileSync(path.join(out, 'ledger.csv'), csv(data.ledger.map(l => ({ ...l, amount_cents: l.amount })), ['id', 'ref', 'date', 'counterparty', 'method', 'amount_cents']));
fs.writeFileSync(path.join(out, 'settlements.csv'), csv(data.settlements.map(s => ({ ...s, amount_cents: s.amount })), ['id', 'ref', 'date', 'batch', 'amount_cents']));
fs.writeFileSync(path.join(out, 'known-exceptions.csv'), csv(data.known, ['ref', 'category']));

const res = Recon.reconcile(data.ledger, data.settlements);
const v = Recon.verify(res, data.known);
const again = Recon.generate(seed);
const res2 = Recon.reconcile(again.ledger, again.settlements);

const dollars = c => (c / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
console.log(`seed ${seed}`);
console.log(`ledger ${res.ledgerCount} rows, ${dollars(res.ledgerTotal)}; settlements ${res.settlementCount} rows, ${dollars(res.settlementTotal)}`);
console.log(`naive join ${res.naive.rows} rows, ${dollars(res.naive.total)} (+${(res.overstatement * 100).toFixed(2)}%)`);
console.log(`grouped join ${res.grouped.rows} rows, ${dollars(res.grouped.total)}`);
for (const [k, c] of Object.entries(res.categories)) console.log(`  ${k.padEnd(9)} ${String(c.count).padStart(5)}  ledger ${dollars(c.ledger)}  settlement ${dollars(c.settlement)}`);
console.log(`known exceptions: ${v.found}/${v.expected} found, ${v.ok ? 'all in the right category' : 'MISMATCH'}`);
console.log(`repeat import checksum ${res.checksum} vs ${res2.checksum}: ${res.checksum === res2.checksum ? 'unchanged' : 'CHANGED'}`);
process.exitCode = v.ok && res.checksum === res2.checksum ? 0 : 1;
