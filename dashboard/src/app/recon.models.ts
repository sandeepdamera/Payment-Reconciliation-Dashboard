export type ExceptionCategory = 'missing' | 'duplicate' | 'amount';
export type Category = 'matched' | ExceptionCategory;
export type SortKey = 'diff' | 'date' | 'ref';

export interface ReconRun {
  runId: number;
  startedAt: string;
  ledgerRows: number;
  settlementRows: number;
  ledgerCents: number;
  settlementCents: number;
  naiveRows: number;
  naiveLedgerCents: number;
  groupedRows: number;
  groupedLedgerCents: number;
  overstatement: number;
}

export interface CategoryTotal {
  category: Category;
  entries: number;
  ledgerCents: number;
  settlementCents: number;
  diffCents: number;
}

export interface RunSummary {
  run: ReconRun;
  categories: CategoryTotal[];
}

export interface ReconRow {
  ledgerId: string;
  paymentRef: string;
  entryDate: string;
  counterparty: string | null;
  amountCents: number;
  settledCents: number | null;
  dupCount: number;
  category: Category;
  diffCents: number;
}

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface LedgerEntry {
  id: string;
  paymentRef: string;
  entryDate: string;
  counterparty: string | null;
  method: string | null;
  amountCents: number;
}

export interface SettlementRecord {
  id: string;
  paymentRef: string;
  settledDate: string;
  batchId: string | null;
  amountCents: number;
}

export interface TransactionDetail {
  paymentRef: string;
  ledger: LedgerEntry[];
  settlements: SettlementRecord[];
  result: ReconRow | null;
}

export interface ExceptionFilter {
  category: ExceptionCategory | null;
  search: string;
  sort: SortKey;
  desc: boolean;
  page: number;
  pageSize: number;
}

export const CATEGORY_INFO: Record<Category, { label: string; color: string }> = {
  matched: { label: 'Matched', color: 'var(--ok)' },
  missing: { label: 'Missing settlement', color: 'var(--grey)' },
  duplicate: { label: 'Duplicate reference', color: 'var(--acc)' },
  amount: { label: 'Amount discrepancy', color: 'var(--blue)' },
};

export const EXCEPTION_CATEGORIES: ExceptionCategory[] = ['missing', 'duplicate', 'amount'];
