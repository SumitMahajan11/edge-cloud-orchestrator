import { describe, expect, it } from 'vitest';
import { formatCsvCell } from '../routes/carbon';

describe('formatCsvCell', () => {
  it('leaves legitimate positive and negative numbers unprefixed', () => {
    expect(formatCsvCell(0.14)).toBe('"0.14"');
    expect(formatCsvCell(-12.34)).toBe('"-12.34"');
    expect(formatCsvCell('-12.340000')).toBe('"-12.340000"');
    expect(formatCsvCell('-0.0001')).toBe('"-0.0001"');
    expect(formatCsvCell('42')).toBe('"42"');
  });

  it('neutralizes formula-injection strings and escapes quotes', () => {
    expect(formatCsvCell('=CMD|" /C calc"!A0')).toBe(
      '"\'=CMD|"" /C calc""!A0"',
    );
    expect(formatCsvCell('+1+1')).toBe('"\'+1+1"');
    expect(formatCsvCell('-1+1')).toBe('"\'-1+1"');
    expect(formatCsvCell('-cmd|calc')).toBe('"\'-cmd|calc"');
    expect(formatCsvCell('@SUM(A1)')).toBe('"\'@SUM(A1)"');
    expect(formatCsvCell('\t=1')).toBe('"\'\t=1"');
    expect(formatCsvCell('\r=1')).toBe('"\'\r=1"');
  });
});
