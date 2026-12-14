-- 0043 되돌리기
begin;
drop function if exists public.group_art_submit(uuid, text, uuid, text, text, real, text, integer, integer, real, real, real, text, text);
-- 그다음 0042_group_art_no_send_limit.sql 의 group_art_submit 을 다시 적용
alter table public.group_art_items drop column if exists frame_color;
commit;
