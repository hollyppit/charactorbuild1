-- 0035 되돌리기 (4096px 보다 큰 단체 그림이 있으면 먼저 줄여야 함)
begin;
alter table public.group_arts drop constraint if exists group_arts_width_check;
alter table public.group_arts drop constraint if exists group_arts_height_check;
alter table public.group_arts add constraint group_arts_width_check check (width between 320 and 4096);
alter table public.group_arts add constraint group_arts_height_check check (height between 320 and 4096);
update storage.buckets set file_size_limit = 2097152 where id = 'group-art';
commit;
