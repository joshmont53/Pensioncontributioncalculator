-- FAT-40: security advisor fix.
-- public.rls_auto_enable() is created by Supabase when a project is set up with
-- "automatically enable RLS on new tables". It backs the ensure_rls event
-- trigger, which we want to keep. It is SECURITY DEFINER and executable by
-- anon/authenticated through the API, which the advisor flags. Event triggers
-- don't need EXECUTE rights to fire, so revoke them.
-- Guarded: the function may not exist on every project (e.g. prod).
do $$
begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
  end if;
end;
$$;
