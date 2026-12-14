-- FAT-171 follow-up: a new investment (not a bond) or DC pension inserted without a risk level gets 4, Balanced, however
-- it's inserted (the save functions already default it), so assets_risk_level_where only refuses a level where none belongs.

create or replace function public.default_risk_level()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.risk_level is null
     and ((new.category = 'investment' and new.asset_type not in ('onshore_bond', 'offshore_bond')) or (new.category = 'pension' and new.asset_type = 'dc_pension')) then
    new.risk_level := 4;
  end if;
  return new;
end;
$$;

revoke execute on function public.default_risk_level() from public, anon, authenticated;

create trigger assets_default_risk_level
before insert on public.assets
for each row execute function public.default_risk_level();
