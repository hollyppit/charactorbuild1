-- 0034 단체 그림 승인 후 공개
--  group_arts.moderate: 켜면 새로 보낸(다시 보낸) 그림은 관리자가 승인해야 모두에게 보임 (기본 켬)
--  group_art_items.approved: 승인 여부. 기존 그림은 승인된 것으로 둠
begin;

alter table public.group_arts add column if not exists moderate boolean not null default true;
alter table public.group_art_items add column if not exists approved boolean not null default true;
create index if not exists group_art_items_pending on public.group_art_items (art_id) where not approved;

create or replace function public.group_art_submit(p_art uuid, p_key text, p_owner uuid, p_nick text, p_path text,
                                                   p_ar real, p_ip text, p_ip_hourly int default 60)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  a public.group_arts;
  it public.group_art_items;
  pk jsonb;
  v_old text;
  v_cnt int;
begin
  select * into a from public.group_arts where id = p_art for update;
  if not found or not a.active then return jsonb_build_object('ok', false, 'reason', 'off'); end if;
  if not a.accepting then return jsonb_build_object('ok', false, 'reason', 'closed'); end if;

  select * into it from public.group_art_items where art_id = p_art and submitter_key = p_key;
  if found then
    v_old := it.path;
    update public.group_art_items
       set path = p_path, ar = greatest(0.1, least(coalesce(p_ar, 1), 10)), nickname = left(p_nick, 40),
           approved = not a.moderate, updated_at = now()
     where id = it.id;
    update public.group_arts set updated_at = now() where id = p_art;
    return jsonb_build_object('ok', true, 'id', it.id, 'replaced', true, 'old_path', v_old, 'slide', it.slide, 'pending', a.moderate);
  end if;

  select count(*) into v_cnt from public.group_art_items where art_id = p_art;
  if v_cnt >= 1000 then return jsonb_build_object('ok', false, 'reason', 'full'); end if;
  if p_ip is not null and p_ip_hourly > 0 then
    select count(*) into v_cnt from public.group_art_items
     where art_id = p_art and ip_key = p_ip and created_at > now() - interval '1 hour';
    if v_cnt >= p_ip_hourly then return jsonb_build_object('ok', false, 'reason', 'ip_limit'); end if;
  end if;

  pk := public.group_art_pick(a);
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

revoke all on function public.group_art_submit(uuid, text, uuid, text, text, real, text, int) from public, anon, authenticated;
grant execute on function public.group_art_submit(uuid, text, uuid, text, text, real, text, int) to service_role;

commit;
