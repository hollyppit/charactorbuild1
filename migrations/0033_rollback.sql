-- 0033_rollback.sql  (단체 그리기 되돌리기: 함수·표 삭제. 저장소 group-art 의 파일은 대시보드에서 비운 뒤 버킷 삭제)
begin;
drop function if exists public.group_art_activate(uuid, boolean);
drop function if exists public.group_art_relayout(uuid);
drop function if exists public.group_art_submit(uuid, text, uuid, text, text, real, text, int);
drop function if exists public.group_art_pick(public.group_arts, bigint);
drop table if exists public.group_art_items;
drop table if exists public.group_arts;
commit;
