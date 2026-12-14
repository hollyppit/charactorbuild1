-- 0035 단체 그림 크게: 한 변 최대 4096px → 10000px (300dpi 로 약 846mm, A1), 배경 그림 파일 2MB → 6MB
begin;
alter table public.group_arts drop constraint if exists group_arts_width_check;
alter table public.group_arts drop constraint if exists group_arts_height_check;
alter table public.group_arts add constraint group_arts_width_check check (width between 320 and 10000);
alter table public.group_arts add constraint group_arts_height_check check (height between 320 and 10000);
update storage.buckets set file_size_limit = 6291456 where id = 'group-art';
commit;
