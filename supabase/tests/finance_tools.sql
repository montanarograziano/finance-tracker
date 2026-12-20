-- Run with psql in a disposable local database with the project schema.
begin;
insert into auth.users(id) values ('10000000-0000-0000-0000-000000000001'),('10000000-0000-0000-0000-000000000002');
set local role authenticated;
set local request.jwt.claim.sub='10000000-0000-0000-0000-000000000001';
do $$
declare
 a jsonb := '[{"id":"20000000-0000-0000-0000-000000000001","name":"Checking"}]';
 c jsonb := '[{"id":"30000000-0000-0000-0000-000000000001","name":"Rent","type":"expense"}]';
 tx jsonb := '[{"id":"40000000-0000-0000-0000-000000000001","account_id":"20000000-0000-0000-0000-000000000001","category_id":"30000000-0000-0000-0000-000000000001","date":"2026-02-14","amount":42,"type":"expense","description":"Rent","tags":[]}]';
 backup jsonb;
begin
 begin
 perform import_ledger(a,c,tx||jsonb_set(tx,'{0,amount}','-1'));
 raise exception 'Expected rollback';
 exception when check_violation or unique_violation then null;
 end;
 assert not exists(select from accounts);
 perform import_ledger(a,c,tx);
 insert into plans(kind,category_id,amount) values ('budget',(c->0->>'id')::uuid,150);
 assert monthly_activity()->0->>'date'='2026-02-01';
 assert (monthly_activity()->0->>'amount')::numeric=42;
 backup:=ledger_backup();
 perform set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',true);
 assert monthly_activity()='[]'::jsonb;
 perform restore_ledger(backup);
 assert (select count(*) from transactions join plans using(category_id))=1;
 assert (select count(*) from categories)=jsonb_array_length(backup->'categories');
 assert (select balance from account_balances())=-42;
 assert not exists(select from accounts where id=(a->0->>'id')::uuid);
 begin
 perform restore_ledger(backup);
 raise exception 'Accepted second restore';
 exception when raise_exception then
 if sqlerrm<>'Restore requires an empty ledger' then raise;end if;
 end;
end $$;
rollback;
