create table public.plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  kind text not null check (kind in ('budget','goal','match')),
  label text not null default '',
  amount numeric(12,2) check (amount > 0),
  target_date date,
  category_id uuid,
  account_id uuid,
  foreign key (category_id,user_id) references public.categories(id,user_id) on delete cascade,
  foreign key (account_id,user_id) references public.accounts(id,user_id) on delete cascade,
  check (case kind
    when 'goal' then account_id is not null and target_date is not null and amount is not null and trim(label) <> ''
    when 'budget' then category_id is not null and amount is not null
    when 'match' then category_id is not null and trim(label) <> ''
  end)
);
create unique index monthly_budget on public.plans(user_id,category_id) where kind='budget';
create unique index description_match on public.plans(user_id,lower(label)) where kind='match';
alter table public.plans enable row level security;
create policy owner_all on public.plans for all to authenticated
  using (user_id=auth.uid()) with check (user_id=auth.uid());
grant select,insert,update,delete on public.plans to authenticated;

create function public.monthly_activity(selected_account uuid default null)
returns jsonb language sql stable security invoker set search_path = public as $$
  select coalesce(jsonb_agg(m order by date),'[]') from (
    select date_trunc('month',date)::date as date,type,category_id,sum(amount) as amount
    from transactions where user_id=auth.uid()
      and (selected_account is null or account_id=selected_account or transfer_to_account_id=selected_account)
    group by 1,2,3
  ) m
$$;

-- A single request commits all dependent rows together, including newly named accounts.
create function public.import_ledger(new_accounts jsonb,new_categories jsonb,entries jsonb)
returns void language plpgsql security invoker set search_path = public as $$
begin
  insert into accounts(id,name,type) select id,name,'other'
    from jsonb_to_recordset(new_accounts) a(id uuid,name text);
  insert into categories(id,name,type) select id,name,type
    from jsonb_to_recordset(new_categories) c(id uuid,name text,type text);
  insert into transactions(id,account_id,category_id,type,amount,date,description,notes,tags,transfer_to_account_id)
    select id,account_id,category_id,type,amount,date,description,notes,tags,transfer_to_account_id
    from jsonb_populate_recordset(null::transactions,entries);
end $$;

create function public.ledger_backup() returns jsonb
language sql stable security invoker set search_path = public as $$
  select jsonb_build_object('version',1,
    'accounts', coalesce((select jsonb_agg(to_jsonb(r)-'user_id') from accounts r where user_id=auth.uid()),'[]'),
    'categories', coalesce((select jsonb_agg(to_jsonb(r)-'user_id') from categories r where user_id=auth.uid()),'[]'),
    'recurring_rules', coalesce((select jsonb_agg(to_jsonb(r)-'user_id') from recurring_rules r where user_id=auth.uid()),'[]'),
    'recurring_exceptions', coalesce((select jsonb_agg(to_jsonb(r)-'user_id') from recurring_exceptions r where user_id=auth.uid()),'[]'),
    'transactions', coalesce((select jsonb_agg(to_jsonb(r)-'user_id') from transactions r where user_id=auth.uid()),'[]'),
    'investments', coalesce((select jsonb_agg(to_jsonb(r)-'user_id') from investments r where user_id=auth.uid()),'[]'),
    'plans', coalesce((select jsonb_agg(to_jsonb(r)-'user_id') from plans r where user_id=auth.uid()),'[]'))
$$;

create function public.restore_ledger(payload jsonb) returns void
language plpgsql security invoker set search_path = public as $$
declare
  tbl text;
  tables constant text[] := array['accounts','categories','recurring_rules','recurring_exceptions','transactions','investments','plans'];
  ids jsonb;
  records jsonb;
  matched jsonb;
begin
  if payload->'version' is distinct from '1'::jsonb or auth.uid() is null then
    raise exception 'Invalid backup';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,0));
  if exists(select from accounts) or exists(select from plans) then
    raise exception 'Restore requires an empty ledger';
  end if;
  -- Remap every key so a backup can coexist with the original user.
  select jsonb_object_agg(row_data->>'id',gen_random_uuid()) into ids
    from unnest(tables) t cross join lateral jsonb_array_elements(payload->t) row_data;
  -- Reuse identical root categories seeded at signup without merging distinct source rows.
  with candidates as (
    select b.id as original, c.id as existing,
      count(*) over (partition by b.id) as source_count,
      count(*) over (partition by c.id) as target_count
    from jsonb_populate_recordset(null::categories,payload->'categories') b
    join categories c using (name,type,color,icon)
    where b.parent_id is null and c.parent_id is null
  )
  select coalesce(jsonb_object_agg(original,existing),'{}') into matched
    from candidates where source_count=1 and target_count=1;
  ids := ids || matched;
  foreach tbl in array tables loop
    if jsonb_typeof(payload->tbl) is distinct from 'array' then raise exception 'Incomplete backup'; end if;
    select jsonb_agg(
      (select jsonb_object_agg(key,case
        when (key='id' or key like '%\_id') and value <> 'null'::jsonb
          then coalesce(ids->(r->>key),'"invalid"'::jsonb)
        else value end) from jsonb_each(r))
      || jsonb_build_object('user_id',auth.uid())
    ) into records from jsonb_array_elements(payload->tbl) r
    where tbl <> 'categories' or not (matched ? (r->>'id'));
    if records is not null then
      execute format('insert into public.%I select * from jsonb_populate_recordset(null::public.%I,$1)',tbl,tbl)
        using records;
    end if;
  end loop;
end $$;

revoke execute on function public.restore_ledger(jsonb),public.ledger_backup(),public.import_ledger(jsonb,jsonb,jsonb),public.monthly_activity(uuid) from public;
grant execute on function public.restore_ledger(jsonb),public.ledger_backup(),public.import_ledger(jsonb,jsonb,jsonb),public.monthly_activity(uuid) to authenticated;
