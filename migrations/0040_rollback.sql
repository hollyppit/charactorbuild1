-- 0040 되돌리기: 0036 의 group_art_submit 을 다시 적용하고, 겹친 그림을 지운 뒤 아래 제약을 다시 넣을 것
begin;
drop index if exists public.group_art_items_art_key_idx;
-- alter table public.group_art_items add constraint group_art_items_art_key_slide_key unique (art_id, submitter_key, slide);
commit;
