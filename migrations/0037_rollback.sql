begin;
alter table public.group_arts drop constraint if exists group_arts_net_keys_check;
alter table public.group_arts drop column if exists net_keys;
commit;
