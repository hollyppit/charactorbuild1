begin;
alter table public.group_arts drop constraint if exists group_arts_title_style_check;
alter table public.group_arts drop column if exists title_style;
commit;
