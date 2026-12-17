import { Component, computed, input, output } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { CentsPipe } from './money.pipe';
import {
  CATEGORY_INFO, CategoryTotal, EXCEPTION_CATEGORIES, ExceptionCategory, ExceptionFilter, Page, ReconRow, SortKey,
} from './recon.models';

/** Filter chips, search, sort and a paged table of exceptions. All filtering and paging happens in the API. */
@Component({
  selector: 'app-exceptions-table',
  imports: [CentsPipe, DecimalPipe],
  template: `
    <div class="filters" role="toolbar" aria-label="Filter exceptions">
      <button type="button" class="chip" [attr.aria-pressed]="filter().category === null" (click)="setCategory(null)">
        All<small>{{ allCount() | number }}</small>
      </button>
      @for (c of categories; track c) {
        <button type="button" class="chip" [attr.aria-pressed]="filter().category === c" (click)="setCategory(c)">
          <span class="dot" [style.background]="info[c].color"></span>{{ info[c].label }}<small>{{ count(c) | number }}</small>
        </button>
      }
      <input type="search" placeholder="Reference or counterparty" aria-label="Search reference or counterparty"
             [value]="filter().search" (input)="setSearch($any($event.target).value)" />
      <select aria-label="Sort by" [value]="filter().sort + ':' + filter().desc" (change)="setSort($any($event.target).value)">
        <option value="diff:true">Largest difference</option>
        <option value="diff:false">Smallest difference</option>
        <option value="date:true">Newest entry</option>
        <option value="date:false">Oldest entry</option>
        <option value="ref:false">Reference A–Z</option>
      </select>
    </div>

    <div class="scroll" [class.loading]="loading()">
      <table class="ext">
        <thead>
          <tr>
            <th>Reference</th><th class="cl">Counterparty</th><th>Entry date</th><th>Category</th>
            <th>Ledger</th><th>Settled</th><th>Difference</th>
          </tr>
        </thead>
        <tbody>
          @for (r of page()?.items ?? []; track r.ledgerId) {
            <tr tabindex="0" [attr.aria-selected]="r.paymentRef === selected()"
                (click)="select.emit(r.paymentRef)" (keydown.enter)="select.emit(r.paymentRef)">
              <td class="mono">{{ r.paymentRef }}</td>
              <td class="cl">{{ r.counterparty }}</td>
              <td>{{ r.entryDate }}</td>
              <td [title]="info[r.category].label">
                <span class="dot" [style.background]="info[r.category].color"></span>{{ info[r.category].label }}
                @if (r.dupCount > 1) { <small class="note">×{{ r.dupCount }}</small> }
              </td>
              <td>{{ r.amountCents | cents }}</td>
              <td>{{ r.settledCents | cents }}</td>
              <td [class.neg]="r.diffCents < 0">{{ r.diffCents | cents: true }}</td>
            </tr>
          } @empty {
            <tr><td colspan="7" class="empty">{{ loading() ? 'Loading…' : 'No exceptions match.' }}</td></tr>
          }
        </tbody>
      </table>
    </div>

    @if (page(); as p) {
      <nav class="pager" aria-label="Pages">
        <span class="note">
          {{ p.total === 0 ? 0 : (p.page - 1) * p.pageSize + 1 }}–{{ Math.min(p.page * p.pageSize, p.total) }} of {{ p.total | number }}
        </span>
        <button type="button" class="chip" [disabled]="p.page <= 1" (click)="goTo(p.page - 1)">Previous</button>
        <span class="note">Page {{ p.page }} of {{ p.totalPages || 1 }}</span>
        <button type="button" class="chip" [disabled]="p.page >= p.totalPages" (click)="goTo(p.page + 1)">Next</button>
      </nav>
    }
  `,
})
export class ExceptionsTable {
  readonly page = input<Page<ReconRow> | undefined>();
  readonly filter = input.required<ExceptionFilter>();
  readonly categoryTotals = input<CategoryTotal[]>([]);
  readonly selected = input<string | null>(null);
  readonly loading = input(false);

  readonly filterChange = output<ExceptionFilter>();
  readonly select = output<string>();

  protected readonly categories = EXCEPTION_CATEGORIES;
  protected readonly info = CATEGORY_INFO;
  protected readonly Math = Math;

  protected readonly allCount = computed(() =>
    this.categoryTotals().filter((c) => c.category !== 'matched').reduce((n, c) => n + c.entries, 0));

  protected count(category: ExceptionCategory): number {
    return this.categoryTotals().find((c) => c.category === category)?.entries ?? 0;
  }

  protected setCategory(category: ExceptionCategory | null): void {
    this.filterChange.emit({ ...this.filter(), category, page: 1 });
  }

  protected setSearch(search: string): void {
    this.filterChange.emit({ ...this.filter(), search, page: 1 });
  }

  protected setSort(value: string): void {
    const [sort, desc] = value.split(':');
    this.filterChange.emit({ ...this.filter(), sort: sort as SortKey, desc: desc === 'true', page: 1 });
  }

  protected goTo(page: number): void {
    this.filterChange.emit({ ...this.filter(), page });
  }
}
