-- 0039 슬라이드마다 배경: slide_bgs[i] = null(공통 배경) 또는 {path, color, preset} (이 장만 따로)
begin;
alter table public.group_arts add column if not exists slide_bgs jsonb not null default '[]'::jsonb;
alter table public.group_arts drop constraint if exists group_arts_slide_bgs_check;
alter table public.group_arts add constraint group_arts_slide_bgs_check check (jsonb_typeof(slide_bgs) = 'array' and jsonb_array_length(slide_bgs) <= 50);
commit;
