import { Component, inject, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { catchError, debounce, map, of, startWith, switchMap, timer } from 'rxjs';
import { ReconApi } from './recon-api.service';
import { ExceptionFilter, Page, ReconRow, RunSummary, TransactionDetail } from './recon.models';
import { SummaryPanel } from './summary-panel';
import { ExceptionsTable } from './exceptions-table';
import { TransactionPanel } from './transaction-panel';

type Loaded<T> = { loading: boolean; value?: T; error?: string };

function errorText(e: unknown): string {
  const err = e as { status?: number; error?: { error?: string }; message?: string };
  if (err?.status === 0) return 'The API is not reachable. Is Recon.Api running?';
  return err?.error?.error ?? err?.message ?? 'Request failed';
}

@Component({
  selector: 'app-root',
  imports: [SummaryPanel, ExceptionsTable, TransactionPanel],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  private readonly api = inject(ReconApi);

  readonly filter = signal<ExceptionFilter>({ category: null, search: '', sort: 'diff', desc: true, page: 1, pageSize: 25 });
  readonly selectedRef = signal<string | null>(null);

  readonly summary = toSignal(
    this.api.summary().pipe(
      map((value): Loaded<RunSummary> => ({ loading: false, value })),
      catchError((e) => of<Loaded<RunSummary>>({ loading: false, error: errorText(e) })),
      startWith<Loaded<RunSummary>>({ loading: true }),
    ),
    { requireSync: true },
  );

  readonly exceptions = toSignal(this.pageStream(), { initialValue: { loading: true } as Loaded<Page<ReconRow>> });

  readonly detail = toSignal(
    toObservable(this.selectedRef).pipe(
      switchMap((ref) =>
        ref === null
          ? of<Loaded<TransactionDetail>>({ loading: false })
          : this.api.transaction(ref).pipe(
              map((value): Loaded<TransactionDetail> => ({ loading: false, value })),
              catchError((e) => of<Loaded<TransactionDetail>>({ loading: false, error: errorText(e) })),
              startWith<Loaded<TransactionDetail>>({ loading: true }),
            ),
      ),
    ),
    { initialValue: { loading: false } as Loaded<TransactionDetail> },
  );

  /** Typing in the search box waits 250 ms; chips, sorting and paging fetch at once. Older requests are cancelled. */
  private pageStream() {
    let lastSearch = this.filter().search;
    let last: Page<ReconRow> | undefined;
    return toObservable(this.filter).pipe(
      debounce((f) => {
        const typed = f.search !== lastSearch;
        lastSearch = f.search;
        return timer(typed ? 250 : 0);
      }),
      switchMap((f) =>
        this.api.exceptions(f).pipe(
          map((value): Loaded<Page<ReconRow>> => ((last = value), { loading: false, value })),
          catchError((e) => of<Loaded<Page<ReconRow>>>({ loading: false, value: last, error: errorText(e) })),
          startWith<Loaded<Page<ReconRow>>>({ loading: true, value: last }),
        ),
      ),
    );
  }

  onFilter(f: ExceptionFilter): void {
    this.filter.set(f);
  }

  onSelect(ref: string): void {
    this.selectedRef.set(ref === this.selectedRef() ? null : ref);
  }
}
