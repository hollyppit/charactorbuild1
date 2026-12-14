-- 0043 보내는 사람이 위치·크기·테두리 모양·테두리 색을 정해서 보내기 (안 정하면 예전처럼 알아서)
begin;
alter table public.group_art_items add column if not exists frame_color text;
alter table public.group_art_items drop constraint if exists group_art_items_frame_color_check;
alter table public.group_art_items add constraint group_art_items_frame_color_check check (frame_color is null or frame_color ~ '^#[0-9a-fA-F]{6}$');
drop function if exists public.group_art_submit(uuid, text, uuid, text, text, real, text, integer, integer);

create or replace function public.group_art_submit(p_art uuid, p_key text, p_owner uuid, p_nick text, p_path text, p_ar real,
  p_ip text, p_ip_hourly integer default 60, p_slide integer default null,
  p_x real default null, p_y real default null, p_s real default null, p_frame text default null, p_frame_color text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  a public.group_arts;
  it public.group_art_items;
  pk jsonb;
  v_cnt int;
  v_pick boolean;
  v_own boolean := p_x is not null and p_y is not null;
begin
  select * into a from public.group_arts where id = p_art for update;
  if not found or not a.active then return jsonb_build_object('ok', false, 'reason', 'off'); end if;
  if not a.accepting then return jsonb_build_object('ok', false, 'reason', 'closed'); end if;
  v_pick := a.pick and a.kind = 'slides';
  if v_pick and (p_slide is null or p_slide < 0 or p_slide >= a.slide_count) then
    return jsonb_build_object('ok', false, 'reason', 'pick_slide');
  end if;

  select count(*) into v_cnt from public.group_art_items where art_id = p_art;
  if v_cnt >= 1000 then return jsonb_build_object('ok', false, 'reason', 'full'); end if;
  -- 보내는 횟수 한도 없음 (사람·인터넷마다 세지 않음). 단체 그림 하나에 1000장까지만

  -- 고른 장이 있으면 그 장에 (롤링페이퍼가 아니어도). 없거나 틀리면 빈 자리에 알아서
  pk := public.group_art_pick(a, null, case when v_pick or (a.kind = 'slides' and p_slide is not null and p_slide >= 0 and p_slide < a.slide_count) then p_slide end);
  if (pk->>'new_slide')::boolean then
    update public.group_arts set slide_count = slide_count + 1 where id = p_art;
  end if;
  -- 보내는 사람이 정한 위치·크기가 있으면 그대로 (장은 위에서 정한 장), 자리 번호는 없음
  insert into public.group_art_items (art_id, slide, slot, x, y, s, ar, path, owner_id, submitter_key, ip_key, nickname, z, approved, frame, frame_color)
  values (p_art, (pk->>'slide')::int, case when v_own then null else (pk->>'slot')::int end,
          case when v_own then greatest(0, least(1, p_x)) else (pk->>'x')::real end,
          case when v_own then greatest(0, least(1, p_y)) else (pk->>'y')::real end,
          case when v_own and p_s is not null then greatest(0.03, least(0.6, p_s)) else (pk->>'s')::real end,
          greatest(0.1, least(coalesce(p_ar, 1), 10)), p_path, p_owner, p_key, p_ip, left(p_nick, 40),
          (select coalesce(max(z), 0) + 1 from public.group_art_items where art_id = p_art), not a.moderate,
          case when p_frame in ('circle', 'rounded', 'star', 'heart', 'none') then p_frame end,
          case when p_frame_color ~ '^#[0-9a-fA-F]{6}$' then p_frame_color end)
  returning * into it;
  update public.group_arts set updated_at = now() where id = p_art;
  return jsonb_build_object('ok', true, 'id', it.id, 'replaced', false, 'slide', it.slide, 'pending', a.moderate);
end $$;
revoke all on function public.group_art_submit(uuid, text, uuid, text, text, real, text, integer, integer, real, real, real, text, text) from public, anon, authenticated;
grant execute on function public.group_art_submit(uuid, text, uuid, text, text, real, text, integer, integer, real, real, real, text, text) to service_role;
notify pgrst, 'reload schema';
commit;
