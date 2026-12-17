import { formatCents } from './money.pipe';

describe('formatCents', () => {
  it('formats whole cents as dollars', () => {
    expect(formatCents(424421859)).toBe('$4,244,218.59');
    expect(formatCents(5)).toBe('$0.05');
    expect(formatCents(0)).toBe('$0.00');
  });

  it('signs differences', () => {
    expect(formatCents(-714, true)).toBe('−$7.14');
    expect(formatCents(5905, true)).toBe('+$59.05');
  });

  it('shows a dash for a missing settlement', () => {
    expect(formatCents(null)).toBe('—');
  });
});
