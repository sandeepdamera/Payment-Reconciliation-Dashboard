import { Component, computed, input } from '@angular/core';
import { DecimalPipe, PercentPipe } from '@angular/common';
import { CentsPipe } from './money.pipe';
import { CATEGORY_INFO, RunSummary } from './recon.models';

/** Readouts for the run plus the ledger-vs-settlement totals by category (the same figures as the SSRS report). */
@Component({
  selector: 'app-summary-panel',
  imports: [CentsPipe, DecimalPipe, PercentPipe],
  template: `
    @let s = summary();
    <div class="read">
      <div><span>Ledger entries</span><b>{{ s.run.ledgerRows | number }}</b></div>
      <div><span>Settlement records</span><b>{{ s.run.settlementRows | number }}</b></div>
      <div>
        <span>Naive LEFT JOIN</span><b class="hot">{{ s.run.naiveRows | number }}</b>
        <small>rows, ledger {{ s.run.naiveLedgerCents | cents }} ({{ s.run.overstatement | percent: '1.2-2' }} over)</small>
      </div>
      <div>
        <span>Grouped, then LEFT JOIN</span><b>{{ s.run.groupedRows | number }}</b>
        <small>rows, ledger {{ s.run.groupedLedgerCents | cents }}</small>
      </div>
    </div>

    <h2>Totals by category</h2>
    <p class="note">Run {{ s.run.runId }}, {{ s.run.startedAt.replace('T', ' ') }} UTC. Amounts are summed in whole cents.</p>
    <div class="scroll">
      <table class="totals">
        <thead>
          <tr><th>Category</th><th>Entries</th><th>Ledger</th><th>Settlement</th><th>Difference</th><th class="cl" aria-hidden="true"></th></tr>
        </thead>
        <tbody>
          @for (c of s.categories; track c.category) {
            <tr>
              <td><span class="dot" [style.background]="info[c.category].color"></span>{{ info[c.category].label }}</td>
              <td>{{ c.entries | number }}</td>
              <td>{{ c.ledgerCents | cents }}</td>
              <td>{{ c.settlementCents | cents }}</td>
              <td [class.neg]="c.diffCents < 0">{{ c.diffCents | cents: true }}</td>
              <td class="cl">
                <div class="bar">
                  <span [style.background]="info[c.category].color"
                        [style.left]="c.diffCents >= 0 ? '50%' : null"
                        [style.right]="c.diffCents < 0 ? '50%' : null"
                        [style.width.%]="barWidth(c.diffCents)"></span>
                </div>
              </td>
            </tr>
          }
        </tbody>
        <tfoot>
          <tr>
            <td>Total</td>
            <td>{{ totals().entries | number }}</td>
            <td>{{ s.run.ledgerCents | cents }}</td>
            <td>{{ s.run.settlementCents | cents }}</td>
            <td [class.neg]="totals().diff < 0">{{ totals().diff | cents: true }}</td>
            <td class="cl"></td>
          </tr>
        </tfoot>
      </table>
    </div>
  `,
})
export class SummaryPanel {
  readonly summary = input.required<RunSummary>();
  protected readonly info = CATEGORY_INFO;

  protected readonly totals = computed(() => {
    const cats = this.summary().categories;
    return {
      entries: cats.reduce((n, c) => n + c.entries, 0),
      diff: cats.reduce((n, c) => n + c.diffCents, 0),
    };
  });

  private readonly maxDiff = computed(() => Math.max(1, ...this.summary().categories.map((c) => Math.abs(c.diffCents))));

  protected barWidth(diff: number): number {
    return (Math.abs(diff) / this.maxDiff()) * 50;
  }
}
