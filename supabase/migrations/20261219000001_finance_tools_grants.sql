-- Hosted Supabase grants privileges directly to API roles in addition to PUBLIC.
revoke all on table public.plans from public, anon, authenticated;
grant select, insert, update, delete on table public.plans to authenticated;

revoke execute on function
  public.restore_ledger(jsonb),
  public.ledger_backup(),
  public.import_ledger(jsonb,jsonb,jsonb),
  public.monthly_activity(uuid)
from anon;
