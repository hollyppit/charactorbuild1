begin;
alter table public.group_arts drop constraint if exists group_arts_slide_bgs_check;
alter table public.group_arts drop column if exists slide_bgs;
commit;
