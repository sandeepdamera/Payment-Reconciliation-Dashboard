import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { App } from './app';
import { Page, ReconRow, RunSummary, TransactionDetail } from './recon.models';

const summary: RunSummary = {
  run: {
    runId: 2, startedAt: '2026-12-17T06:59:31', ledgerRows: 10000, settlementRows: 10000,
    ledgerCents: 424421859, settlementCents: 424123358, naiveRows: 10100, naiveLedgerCents: 428368982,
    groupedRows: 10000, groupedLedgerCents: 424421859, overstatement: 0.0093,
  },
  categories: [
    { category: 'matched', entries: 9700, ledgerCents: 411247906, settlementCents: 411247906, diffCents: 0 },
    { category: 'missing', entries: 100, ledgerCents: 4251529, settlementCents: 0, diffCents: -4251529 },
    { category: 'duplicate', entries: 100, ledgerCents: 3947123, settlementCents: 7894246, diffCents: 3947123 },
    { category: 'amount', entries: 100, ledgerCents: 4975301, settlementCents: 4981206, diffCents: 5905 },
  ],
};

const dupRow: ReconRow = {
  ledgerId: 'LG-00536', paymentRef: 'PAY-918467', entryDate: '2026-11-16', counterparty: 'Atlas Office Partners',
  amountCents: 210203, settledCents: 420406, dupCount: 2, category: 'duplicate', diffCents: 210203,
};

const page = (items: ReconRow[], total = items.length, p = 1): Page<ReconRow> =>
  ({ items, total, page: p, pageSize: 25, totalPages: Math.ceil(total / 25) });

describe('App', () => {
  let http: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function render() {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    http.expectOne('/api/summary').flush(summary);
    await new Promise((r) => setTimeout(r, 10));
    http.expectOne((r) => r.url === '/api/exceptions').flush(page([dupRow], 300));
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('shows naive vs grouped row counts and the totals table', async () => {
    const { el } = await render();
    const text = el.textContent ?? '';
    expect(text).toContain('10,100');
    expect(text).toContain('0.93%');
    expect(el.querySelectorAll('table.totals tbody tr').length).toBe(4);
    expect(text).toContain('$4,244,218.59');
  });

  it('asks the API for one category, from page 1, when a chip is pressed', async () => {
    const { fixture, el } = await render();
    const chip = [...el.querySelectorAll<HTMLButtonElement>('.filters .chip')].find((b) => b.textContent?.includes('Duplicate'))!;
    chip.click();
    await new Promise((r) => setTimeout(r, 10));
    const req = http.expectOne((r) => r.url === '/api/exceptions');
    expect(req.request.params.get('category')).toBe('duplicate');
    expect(req.request.params.get('page')).toBe('1');
    req.flush(page([dupRow], 100));
    await fixture.whenStable();
  });

  it('opens the original transactions for a selected row', async () => {
    const { fixture, el } = await render();
    el.querySelector<HTMLTableRowElement>('table.ext tbody tr')!.click();
    await new Promise((r) => setTimeout(r, 10));
    const detail: TransactionDetail = {
      paymentRef: 'PAY-918467',
      ledger: [{ id: 'LG-00536', paymentRef: 'PAY-918467', entryDate: '2026-11-16', counterparty: 'Atlas Office Partners', method: 'ACH', amountCents: 210203 }],
      settlements: [
        { id: 'ST-05310', paymentRef: 'PAY-918467', settledDate: '2026-11-18', batchId: 'BT-20261118-02', amountCents: 210203 },
        { id: 'ST-05659', paymentRef: 'PAY-918467', settledDate: '2026-11-19', batchId: 'BT-20261119-R1', amountCents: 210203 },
      ],
      result: dupRow,
    };
    http.expectOne('/api/transactions/PAY-918467').flush(detail);
    await fixture.whenStable();
    fixture.detectChanges();
    const aside = el.querySelector('aside.detail')!;
    expect(aside.textContent).toContain('ST-05659');
    expect(aside.textContent).toContain('Settled 2 times');
  });
});
