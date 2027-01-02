import { calculateSplit, equalAmounts, plainAmount, rupees, startTexts } from '../split';
import { compactRupees, suggestCategory } from '../suggest';

describe('split forms', () => {
  const people = ['a', 'b', 'c'];

  it('starts percentages that make exactly 100', () => {
    const texts = startTexts('percentage', people);
    const result = calculateSplit(10_000, { method: 'percentage', participants: people, texts });
    expect(result.ok).toBe(true);
    expect(Object.values(texts).reduce((sum, text) => sum + Number(text), 0)).toBeCloseTo(100);
  });

  it('starts exact amounts that make exactly the total', () => {
    const texts = equalAmounts(100_000, people);
    const result = calculateSplit(100_000, { method: 'exact', participants: people, texts });
    expect(result.ok && [...(result.value.shares?.values() ?? [])]).toEqual([33334, 33333, 33333]);
  });

  it('charges only the people who were there', () => {
    const result = calculateSplit(90_000, { method: 'equal', participants: ['a', 'b'], texts: {} });
    expect(result.ok && result.value.shares?.has('c')).toBe(false);
  });

  it('says what is missing', () => {
    const result = calculateSplit(5_000, {
      method: 'exact',
      participants: ['a'],
      texts: { a: '20' },
    });
    expect(result.ok ? '' : result.message).toContain('not assigned');
  });

  it('writes amounts without needless decimals', () => {
    expect([plainAmount(90_000), rupees(120_000), rupees(9_050)]).toEqual([
      '900',
      '₹1,200',
      '₹90.50',
    ]);
  });
});

describe('helpers', () => {
  it('suggests a category from the description', () => {
    expect(suggestCategory('Electricity bill')).toBe('utilities');
    expect(suggestCategory('Dinner at the dhaba')).toBe('food');
    expect(suggestCategory('Milk and eggs')).toBe('groceries');
    expect(suggestCategory('something else')).toBeNull();
  });

  it('shortens large amounts for chart labels', () => {
    expect([45_000, 1_240_000, 12_000_000, 3_000_000_000].map(compactRupees)).toEqual([
      '₹450',
      '₹12.4k',
      '₹1.2L',
      '₹3Cr',
    ]);
  });
});
