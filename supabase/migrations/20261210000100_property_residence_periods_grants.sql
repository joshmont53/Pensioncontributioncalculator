-- FAT-90 follow-up: property_residence_periods was created without revoking signed-out access, as every other table does.
-- RLS already returned them nothing; this refuses outright.
revoke all on public.property_residence_periods from anon;
