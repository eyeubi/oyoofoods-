import { describe, expect, it } from 'vitest';
import { formatMoneyInput, parseMoneyInput } from './moneyInput';

describe('money input', () => {
  it('parses typed prices into minor units without floating point', () => {
    expect(parseMoneyInput('12', 'USD')).toBe(1200);
    expect(parseMoneyInput('12.5', 'USD')).toBe(1250);
    expect(parseMoneyInput('0.29', 'USD')).toBe(29); // 0.29 * 100 in floats is 28.999…
    expect(parseMoneyInput('1,250.00', 'USD')).toBe(125000);
    expect(parseMoneyInput(' 7.05 ', 'PKR')).toBe(705);
    expect(parseMoneyInput('500', 'JPY')).toBe(500);
    expect(parseMoneyInput('1.234', 'KWD')).toBe(1234);
  });

  it('rejects invalid input', () => {
    for (const bad of ['', 'abc', '-1', '1.234', '1.2.3', '12,5x', '5.5'.repeat(3)]) {
      expect(parseMoneyInput(bad, 'USD')).toBeNull();
    }
    expect(parseMoneyInput('5.5', 'JPY')).toBeNull();
  });

  it('round-trips through the edit format', () => {
    for (const v of [0, 5, 99, 100, 1250, 123456]) {
      expect(parseMoneyInput(formatMoneyInput(v, 'USD'), 'USD')).toBe(v);
    }
    expect(formatMoneyInput(5, 'USD')).toBe('0.05');
    expect(formatMoneyInput(119900, 'PKR')).toBe('1199');
    expect(formatMoneyInput(119950, 'PKR')).toBe('1199.50');
    expect(parseMoneyInput('1,199', 'PKR')).toBe(119900);
  });
});
