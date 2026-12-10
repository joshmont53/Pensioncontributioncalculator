-- FAT-99: a protection payout (life cover, critical illness, an individual income protection claim) is an income
-- record like a gift or inheritance received. The three are capital inflows: the engine keeps them out of income
-- and pays them into the receiver's cash reserve.

alter table public.incomes drop constraint incomes_income_type_check;
alter table public.incomes add constraint incomes_income_type_check check (income_type in (
  'employment', 'self_employment', 'partnership', 'company_dividend', 'rental',
  'other_taxable', 'other_tax_free', 'gift_received', 'inheritance_received', 'protection_payout'));
