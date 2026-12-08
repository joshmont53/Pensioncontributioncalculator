import { describe, expect, it } from 'vitest';
import { propertyReliefs } from '@calc/core/cashflow';

// FAT-79: the property allowance (ITTOIA 2005 Part 7A Chapter 2) and rent-a-room
// relief (Part 7 Chapter 1), each taking whichever gives the lower profit.
// £1,000 allowance, £7,500 rent-a-room limit (£3,750 when shared).

const s = { propertyAllowance: 1_000, rentARoomLimit: 7_500 };
const other = (receipts: number, expenses: number) => propertyReliefs({ rentARoom: null, other: { receipts, expenses } }, s);
const room = (receipts: number, expenses: number, shared = false) => propertyReliefs({ rentARoom: { receipts, expenses, shared }, other: null }, s);

describe('the property allowance', () => {
  it('£800 of rent: full relief, nothing taxed', () => {
    expect(other(800, 100).propertyAllowance).toMatchObject({ method: 'full', profit: 0 });
    expect(other(800, 100).relief).toBe(700);
  });
  it('£800 of rent with £1,200 of expenses: no relief, so the £400 loss can be carried forward', () => {
    expect(other(800, 1_200)).toMatchObject({ profit: -400, relief: 0, propertyAllowance: { method: 'expenses' } });
  });
  it('£5,000 of rent with £300 of expenses: partial relief, £4,000', () => {
    expect(other(5_000, 300)).toMatchObject({ profit: 4_000, relief: 700, propertyAllowance: { method: 'partial', allowance: 1_000 } });
  });
  it('£12,000 of rent with £3,000 of expenses: the expenses, £9,000', () => {
    expect(other(12_000, 3_000)).toMatchObject({ profit: 9_000, relief: 0, propertyAllowance: { method: 'expenses' } });
  });
  it('expenses equal to the allowance: receipts less expenses', () => {
    expect(other(5_000, 1_000).propertyAllowance).toMatchObject({ method: 'expenses', profit: 4_000 });
  });
  it('exactly £1,000 of rent: full relief', () => {
    expect(other(1_000, 0).propertyAllowance).toMatchObject({ method: 'full', profit: 0 });
  });
});

describe('rent-a-room relief', () => {
  it('£6,000 from a lodger: full relief', () => {
    expect(room(6_000, 500)).toMatchObject({ profit: 0, relief: 5_500, rentARoom: { method: 'full', limit: 7_500 } });
  });
  it('£9,000 with £600 of expenses: the alternative method, £1,500', () => {
    expect(room(9_000, 600)).toMatchObject({ profit: 1_500, rentARoom: { method: 'alternative' } });
  });
  it('£9,000 with £8,000 of expenses: the expenses, £1,000 (less than £1,500 by the alternative method)', () => {
    expect(room(9_000, 8_000)).toMatchObject({ profit: 1_000, relief: 0, rentARoom: { method: 'expenses' } });
  });
  it('shared with another owner: the limit is halved', () => {
    expect(room(4_500, 200, true)).toMatchObject({ profit: 750, rentARoom: { method: 'alternative', limit: 3_750, shared: true } });
    expect(room(3_000, 200, true).rentARoom).toMatchObject({ method: 'full', profit: 0 });
  });
});

describe('both together', () => {
  it('rent-a-room receipts don’t count towards the property allowance', () => {
    // a lodger £7,000 (full relief) and a garage let £900 (full relief under the property allowance): nothing taxed
    const r = propertyReliefs({ rentARoom: { receipts: 7_000, expenses: 0, shared: false }, other: { receipts: 900, expenses: 0 } }, s);
    expect(r).toMatchObject({ profit: 0, relief: 7_900, rentARoom: { method: 'full' }, propertyAllowance: { method: 'full' } });
  });
  it('a loss on the other rent sets off against the lodger’s alternative-method profit, as one business', () => {
    const r = propertyReliefs({ rentARoom: { receipts: 10_000, expenses: 0, shared: false }, other: { receipts: 5_000, expenses: 6_000 } }, s);
    expect(r.profit).toBe(2_500 - 1_000);
  });
  it('nothing at all: no parts', () => {
    expect(propertyReliefs({ rentARoom: null, other: null }, s)).toEqual({ profit: 0, rentARoom: null, propertyAllowance: null, relief: 0 });
  });
  it('refuses negative receipts', () => {
    expect(() => other(-1, 0)).toThrow('Property receipts must be zero or more');
  });
});
