import { Component, computed, input, output } from '@angular/core';
import { CentsPipe } from './money.pipe';
import { CATEGORY_INFO, TransactionDetail } from './recon.models';

/** The original ledger entry and every settlement record for one payment reference. */
@Component({
  selector: 'app-transaction-panel',
  imports: [CentsPipe],
  template: `
    @let d = detail();
    <div class="panel-head">
      <h3 class="mono">{{ d.paymentRef }}</h3>
      <button type="button" class="chip" (click)="close.emit()" aria-label="Close transaction">Close</button>
    </div>
    @if (d.result; as r) {
      <p>
        <span class="dot" [style.background]="info[r.category].color"></span><b>{{ info[r.category].label }}</b>.
        {{ explanation() }}
      </p>
    }

    <h4>Ledger</h4>
    <div class="scroll"><table>
      <thead><tr><th>Id</th><th>Date</th><th>Counterparty</th><th>Method</th><th>Amount</th></tr></thead>
      <tbody>
        @for (l of d.ledger; track l.id) {
          <tr><td class="mono">{{ l.id }}</td><td>{{ l.entryDate }}</td><td>{{ l.counterparty }}</td><td>{{ l.method }}</td><td>{{ l.amountCents | cents }}</td></tr>
        } @empty {
          <tr><td colspan="5" class="empty">No ledger entry.</td></tr>
        }
      </tbody>
    </table></div>

    <h4>Settlements</h4>
    <div class="scroll"><table>
      <thead><tr><th>Id</th><th>Settled</th><th>Batch</th><th>Amount</th></tr></thead>
      <tbody>
        @for (s of d.settlements; track s.id) {
          <tr><td class="mono">{{ s.id }}</td><td>{{ s.settledDate }}</td><td class="mono">{{ s.batchId }}</td><td>{{ s.amountCents | cents }}</td></tr>
        } @empty {
          <tr><td colspan="4" class="empty">No settlement record for this reference.</td></tr>
        }
      </tbody>
    </table></div>
  `,
})
export class TransactionPanel {
  readonly detail = input.required<TransactionDetail>();
  readonly close = output<void>();
  protected readonly info = CATEGORY_INFO;

  protected readonly explanation = computed(() => {
    const r = this.detail().result;
    if (!r) return '';
    switch (r.category) {
      case 'missing':
        return 'The ledger has this payment but no settlement was received for it.';
      case 'duplicate':
        return `Settled ${r.dupCount} times. A naive join would count the ledger amount ${r.dupCount} times; grouping first keeps one row and flags it for review.`;
      case 'amount':
        return 'Settled once, but for a different amount than the ledger shows.';
      default:
        return 'Ledger and settlement agree.';
    }
  });
}
