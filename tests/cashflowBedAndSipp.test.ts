import { describe, expect, it } from 'vitest';
import { transferKind, transferOwnersOk } from '../packages/core/src/cashflow';

// FAT-177: Bed and SIPP, a GIA sold to make a net relief at source contribution into a DC pension.

const A = 'a';
const B = 'b';
const C = 'c';

describe('the kind', () => {
  it('a GIA into a pension is Bed and SIPP; nothing else goes into a pension', () => {
    expect(transferKind('gia', 'pension', null)).toBe('bed_and_sipp');
    expect(transferKind('isa', 'pension', null)).toBeNull();
    expect(transferKind('cash', 'pension', null)).toBeNull();
    expect(transferKind('lisa', 'pension', null)).toBeNull();
  });

  it('the pot’s holder must own the GIA, alone or jointly', () => {
    const joint = [{ personId: A, share: 0.5 }, { personId: B, share: 0.5 }];
    expect(transferOwnersOk('bed_and_sipp', joint, [{ personId: A, share: 1 }])).toBe(true);
    expect(transferOwnersOk('bed_and_sipp', joint, [{ personId: C, share: 1 }])).toBe(false);
  });
});
