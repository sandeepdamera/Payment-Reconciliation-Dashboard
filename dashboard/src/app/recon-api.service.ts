import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { ExceptionFilter, Page, ReconRow, RunSummary, TransactionDetail } from './recon.models';

/** Client for the ASP.NET Core API. In development /api is proxied to it (proxy.conf.json); in Docker, nginx proxies it. */
@Injectable({ providedIn: 'root' })
export class ReconApi {
  private readonly http = inject(HttpClient);
  private readonly base = '/api';

  summary(): Observable<RunSummary> {
    return this.http.get<RunSummary>(`${this.base}/summary`);
  }

  exceptions(f: ExceptionFilter): Observable<Page<ReconRow>> {
    let params = new HttpParams()
      .set('sort', f.sort)
      .set('desc', f.desc)
      .set('page', f.page)
      .set('pageSize', f.pageSize);
    if (f.category) params = params.set('category', f.category);
    if (f.search.trim()) params = params.set('search', f.search.trim());
    return this.http.get<Page<ReconRow>>(`${this.base}/exceptions`, { params });
  }

  transaction(paymentRef: string): Observable<TransactionDetail> {
    return this.http.get<TransactionDetail>(`${this.base}/transactions/${encodeURIComponent(paymentRef)}`);
  }
}
