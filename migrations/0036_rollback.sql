-- 0036 되돌리기: 0034 의 group_art_submit / 0033 의 group_art_pick·group_art_relayout 를 다시 적용한 뒤 아래를 실행
-- (한 사람이 여러 장에 보낸 그림이 있으면 유일 제약을 되돌리기 전에 하나만 남겨야 함)
begin;
drop function if exists public.group_art_submit(uuid, text, uuid, text, text, real, text, integer, integer);
drop function if exists public.group_art_pick(public.group_arts, bigint, int);
alter table public.group_art_items drop constraint if exists group_art_items_art_key_slide_key;
alter table public.group_art_items add constraint group_art_items_art_id_submitter_key_key unique (art_id, submitter_key);
alter table public.group_arts drop constraint if exists group_arts_slide_titles_check;
alter table public.group_arts drop column if exists pick;
alter table public.group_arts drop column if exists slide_titles;
commit;
