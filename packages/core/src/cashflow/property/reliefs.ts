// The property allowance and rent-a-room relief (FAT-79): a person's property
// business profit for a year, before losses brought forward.
//
// Each person's rent falls in two parts, each with its own choice:
//
// Rent-a-room receipts (ITTOIA 2005 Part 7 Chapter 1): rent from letting
// furnished rooms in the person's only or main home (s786). The limit is
// £7,500, halved when someone else also has rent from letting in the same
// home that year, e.g. joint owners sharing a lodger's rent (ss789, 790).
//   - full relief: receipts up to the limit aren't taxed, nor their expenses
//     counted (s793);
//   - the alternative method: receipts over the limit, less the limit, with
//     no expenses (s797);
//   - or neither (an election out, s799): receipts less expenses, as any rent.
//
// Other rent, the property allowance (ITTOIA 2005 Part 7A Chapter 2): a £1,000
// allowance against the person's own receipts (each joint owner has their
// own). Rent-a-room receipts never count towards it (s783BB(2)).
//   - full relief: receipts up to the allowance aren't taxed, nor their
//     expenses counted (s783BF);
//   - partial relief: receipts less the allowance, with no expenses (s783BH);
//   - or neither: receipts less expenses.
//
// The relief is automatic or an election either way, so each part takes
// whichever gives the lower profit; a loss can only come from receipts less
// expenses (carried forward, ITA 2007 s118). Equal profits keep receipts less
// expenses. Not modelled: rent from a partnership, or from a company or
// employer connected with the person, which can't use the property allowance
// (ss783AN-783AQ).

export interface PropertyReliefSettings {
  /** The property allowance, £ (property.propertyAllowance). */
  propertyAllowance: number;
  /** The rent-a-room limit, £ (property.rentARoomLimit), before any halving. */
  rentARoomLimit: number;
}

/** A person's share of rent received (after voids) and its expenses, for a year. */
export interface PropertyReceipts {
  receipts: number;
  expenses: number;
}

export type RentARoomMethod = 'full' | 'alternative' | 'expenses';
export type PropertyAllowanceMethod = 'full' | 'partial' | 'expenses';

export interface RentARoomResult extends PropertyReceipts {
  /** The person's limit: halved when shared. */
  limit: number;
  shared: boolean;
  method: RentARoomMethod;
  profit: number;
}

export interface PropertyAllowanceResult extends PropertyReceipts {
  allowance: number;
  method: PropertyAllowanceMethod;
  profit: number;
}

export interface PropertyReliefResult {
  /** The two parts together: the property business profit before losses (negative = a loss). */
  profit: number;
  rentARoom: RentARoomResult | null;
  propertyAllowance: PropertyAllowanceResult | null;
  /** How much less profit the reliefs give than receipts less expenses (0 where neither is used). */
  relief: number;
}

function check(what: string, r: PropertyReceipts) {
  if (!(r.receipts >= 0) || !Number.isFinite(r.receipts)) throw new Error(`${what} receipts must be zero or more`);
  if (!(r.expenses >= 0) || !Number.isFinite(r.expenses)) throw new Error(`${what} expenses must be zero or more`);
}

/** The lowest profit of the methods available: receipts less expenses first, so a tie keeps it. */
function lowest<M extends string>(receipts: number, expenses: number, limit: number, relief: M, alternative: M): { method: M | 'expenses'; profit: number } {
  const options: { method: M | 'expenses'; profit: number }[] = [
    { method: 'expenses', profit: receipts - expenses },
    receipts <= limit ? { method: relief, profit: 0 } : { method: alternative, profit: receipts - limit },
  ];
  return options.reduce((best, o) => (o.profit < best.profit ? o : best));
}

/** A person's property profit for a year, with the property allowance and rent-a-room relief where they help. */
export function propertyReliefs(
  input: { rentARoom: (PropertyReceipts & { shared: boolean }) | null; other: PropertyReceipts | null },
  s: PropertyReliefSettings,
  /**
   * Receipts less expenses for the other rent, not the property allowance: with Section 24 finance costs (FAT-80)
   * the allowance's relief rules out the tax reduction, so the caller tries both and keeps the one with less tax.
   */
  options: { otherByExpenses?: boolean } = {},
): PropertyReliefResult {
  if (input.rentARoom) check('Rent-a-room', input.rentARoom);
  if (input.other) check('Property', input.other);
  let rentARoom: RentARoomResult | null = null;
  if (input.rentARoom && (input.rentARoom.receipts > 0 || input.rentARoom.expenses > 0)) {
    const r = input.rentARoom;
    const limit = r.shared ? s.rentARoomLimit / 2 : s.rentARoomLimit; // not-config: s789(3), half the limit
    rentARoom = { receipts: r.receipts, expenses: r.expenses, limit, shared: r.shared, ...lowest(r.receipts, r.expenses, limit, 'full', 'alternative') };
  }
  let propertyAllowance: PropertyAllowanceResult | null = null;
  if (input.other && (input.other.receipts > 0 || input.other.expenses > 0)) {
    const o = input.other;
    const best = options.otherByExpenses ? { method: 'expenses' as const, profit: o.receipts - o.expenses } : lowest(o.receipts, o.expenses, s.propertyAllowance, 'full', 'partial');
    propertyAllowance = { receipts: o.receipts, expenses: o.expenses, allowance: s.propertyAllowance, ...best };
  }
  const profit = (rentARoom?.profit ?? 0) + (propertyAllowance?.profit ?? 0);
  const plain = [rentARoom, propertyAllowance].reduce((t, p) => t + (p ? p.receipts - p.expenses : 0), 0);
  return { profit, rentARoom, propertyAllowance, relief: plain - profit };
}
