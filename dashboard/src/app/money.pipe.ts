import { Pipe, PipeTransform } from '@angular/core';

/** Formats whole cents as dollars without dividing into a float: 424421859 -> "$4,244,218.59". */
export function formatCents(cents: number | null | undefined, signed = false): string {
  if (cents === null || cents === undefined) return '—';
  const abs = Math.abs(cents);
  const dollars = Math.trunc(abs / 100).toLocaleString('en-US');
  const rest = String(abs % 100).padStart(2, '0');
  const sign = cents < 0 ? '−' : signed && cents > 0 ? '+' : '';
  return `${sign}$${dollars}.${rest}`;
}

@Pipe({ name: 'cents' })
export class CentsPipe implements PipeTransform {
  transform(cents: number | null | undefined, signed = false): string {
    return formatCents(cents, signed);
  }
}
