-- 0040 한 사람이 여러 번 보내기: 보낼 때마다 새 그림으로 들어감 (바꾸지 않음)
-- 한도: 같은 사람(기기·회원) 1시간에 30장(롤링페이퍼 100장), 같은 인터넷 1시간에 p_ip_hourly×3(롤링페이퍼 ×20), 단체 그림 하나에 1000장
begin;
alter table public.group_art_items drop constraint if exists group_art_items_art_key_slide_key;
alter table public.group_art_items drop constraint if exists group_art_items_art_id_submitter_key_key;
create index if not exists group_art_items_art_key_idx on public.group_art_items (art_id, submitter_key, created_at);

create or replace function public.group_art_submit(p_art uuid, p_key text, p_owner uuid, p_nick text, p_path text, p_ar real,
  p_ip text, p_ip_hourly integer default 60, p_slide integer default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  a public.group_arts;
  it public.group_art_items;
  pk jsonb;
  v_cnt int;
  v_pick boolean;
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
  select count(*) into v_cnt from public.group_art_items
   where art_id = p_art and submitter_key = p_key and created_at > now() - interval '1 hour';
  if v_cnt >= (case when v_pick then 100 else 30 end) then return jsonb_build_object('ok', false, 'reason', 'key_limit'); end if;
  if p_ip is not null and p_ip_hourly > 0 then
    select count(*) into v_cnt from public.group_art_items
     where art_id = p_art and ip_key = p_ip and created_at > now() - interval '1 hour';
    if v_cnt >= p_ip_hourly * (case when v_pick then 20 else 3 end) then return jsonb_build_object('ok', false, 'reason', 'ip_limit'); end if;
  end if;

  pk := public.group_art_pick(a, null, case when v_pick then p_slide end);
  if (pk->>'new_slide')::boolean then
    update public.group_arts set slide_count = slide_count + 1 where id = p_art;
  end if;
  insert into public.group_art_items (art_id, slide, slot, x, y, s, ar, path, owner_id, submitter_key, ip_key, nickname, z, approved)
  values (p_art, (pk->>'slide')::int, (pk->>'slot')::int, (pk->>'x')::real, (pk->>'y')::real, (pk->>'s')::real,
          greatest(0.1, least(coalesce(p_ar, 1), 10)), p_path, p_owner, p_key, p_ip, left(p_nick, 40),
          (select coalesce(max(z), 0) + 1 from public.group_art_items where art_id = p_art), not a.moderate)
  returning * into it;
  update public.group_arts set updated_at = now() where id = p_art;
  return jsonb_build_object('ok', true, 'id', it.id, 'replaced', false, 'slide', it.slide, 'pending', a.moderate);
end $$;
revoke all on function public.group_art_submit(uuid, text, uuid, text, text, real, text, integer, integer) from public, anon, authenticated;
grant execute on function public.group_art_submit(uuid, text, uuid, text, text, real, text, integer, integer) to service_role;
notify pgrst, 'reload schema';
commit;
