-- 0038 슬라이드 제목 꾸미기: 모든 장에 같은 모양 {x, y(가운데 위치 0~1), s(글자 높이 = 그림 높이 비율), font, color, bg}
begin;
alter table public.group_arts add column if not exists title_style jsonb not null default '{}'::jsonb;
alter table public.group_arts drop constraint if exists group_arts_title_style_check;
alter table public.group_arts add constraint group_arts_title_style_check check (jsonb_typeof(title_style) = 'object' and length(title_style::text) <= 500);
commit;
