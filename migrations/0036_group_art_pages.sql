-- 0036 단체 그림 롤링페이퍼: 슬라이드마다 제목, 보내는 사람이 장(페이지)을 골라 보내기
--  group_arts.slide_titles  : 장마다 제목 ['민수에게', '지우에게', ...] (모자라면 제목 없음)
--  group_arts.pick          : 켜면(슬라이드 형태일 때) 보내는 사람이 장을 고름. 장 수는 관리자가 정하고 저절로 늘지 않음
--  한 사람은 장마다 그림 하나 (같은 장에 다시 보내면 바뀜). 고르지 않는 방식은 예전처럼 한 사람 한 장
begin;

alter table public.group_arts add column if not exists slide_titles jsonb not null default '[]'::jsonb;
alter table public.group_arts add column if not exists pick boolean not null default false;
alter table public.group_arts drop constraint if exists group_arts_slide_titles_check;
alter table public.group_arts add constraint group_arts_slide_titles_check
  check (jsonb_typeof(slide_titles) = 'array' and jsonb_array_length(slide_titles) <= 50);

alter table public.group_art_items drop constraint if exists group_art_items_art_id_submitter_key_key;
alter table public.group_art_items drop constraint if exists group_art_items_art_key_slide_key;
alter table public.group_art_items add constraint group_art_items_art_key_slide_key unique (art_id, submitter_key, slide);

-- 자리 고르기: p_slide 를 주면 그 장 안에서만 (꽉 차면 그 장의 빈 곳 아무 데나, 새 장은 안 만듦)
drop function if exists public.group_art_pick(public.group_arts, bigint);
create or replace function public.group_art_pick(a public.group_arts, p_skip bigint default null, p_slide int default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  n int := jsonb_array_length(a.slots);
  sl int; k int; used int[]; sv jsonb;
begin
  if n > 0 then
    for sl in coalesce(p_slide, 0) .. coalesce(p_slide, a.slide_count - 1) loop
      select coalesce(array_agg(slot), '{}') into used from public.group_art_items
       where art_id = a.id and slide = sl and slot is not null and (p_skip is null or id <> p_skip);
      for k in 0 .. n - 1 loop
        if not (k = any(used)) then
          sv := a.slots -> k;
          return jsonb_build_object('slide', sl, 'slot', k, 'x', (sv->>'x')::real, 'y', (sv->>'y')::real,
                                    's', coalesce((sv->>'s')::real, a.item_size), 'new_slide', false);
        end if;
      end loop;
    end loop;
    if p_slide is null and a.kind = 'slides' and a.slide_count < 50 then
      sv := a.slots -> 0;
      return jsonb_build_object('slide', a.slide_count, 'slot', 0, 'x', (sv->>'x')::real, 'y', (sv->>'y')::real,
                                's', coalesce((sv->>'s')::real, a.item_size), 'new_slide', true);
    end if;
  end if;
  return jsonb_build_object('slide', coalesce(p_slide, a.slide_count - 1), 'slot', null,
    'x', round((0.12 + random() * 0.76)::numeric, 4), 'y', round((0.12 + random() * 0.76)::numeric, 4),
    's', a.item_size, 'new_slide', false);
end $$;

drop function if exists public.group_art_submit(uuid, text, uuid, text, text, real, text, integer);
create or replace function public.group_art_submit(p_art uuid, p_key text, p_owner uuid, p_nick text, p_path text, p_ar real,
  p_ip text, p_ip_hourly integer default 60, p_slide integer default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  a public.group_arts;
  it public.group_art_items;
  pk jsonb;
  v_old text;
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

  select * into it from public.group_art_items
   where art_id = p_art and submitter_key = p_key and (not v_pick or slide = p_slide)
   order by id limit 1;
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
    -- 롤링페이퍼는 한 사람이 여러 장에 보내니 한도를 10배로
    select count(*) into v_cnt from public.group_art_items
     where art_id = p_art and ip_key = p_ip and created_at > now() - interval '1 hour';
    if v_cnt >= p_ip_hourly * (case when v_pick then 10 else 1 end) then return jsonb_build_object('ok', false, 'reason', 'ip_limit'); end if;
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

-- 다시 배치: 고르는 방식이면 그림을 제 장에 둔 채 장 안에서만 다시 놓음
create or replace function public.group_art_relayout(p_art uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  a public.group_arts;
  r record;
  n int;
  i int := 0;
  j int := 0;
  cur int := -1;
  sv jsonb;
  v_slides int := 1;
begin
  select * into a from public.group_arts where id = p_art for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  n := jsonb_array_length(a.slots);
  if a.pick and a.kind = 'slides' then
    for r in select id, slide from public.group_art_items where art_id = p_art order by slide, created_at, id loop
      if r.slide <> cur then cur := r.slide; j := 0; end if;
      if n > 0 and j < n then
        sv := a.slots -> j;
        update public.group_art_items set slot = j, x = (sv->>'x')::real, y = (sv->>'y')::real,
               s = coalesce((sv->>'s')::real, a.item_size), rot = 0, updated_at = now() where id = r.id;
      else
        update public.group_art_items set slot = null, x = round((0.12 + random() * 0.76)::numeric, 4),
               y = round((0.12 + random() * 0.76)::numeric, 4), s = a.item_size, rot = 0, updated_at = now() where id = r.id;
      end if;
      j := j + 1; i := i + 1;
    end loop;
    update public.group_arts set updated_at = now() where id = p_art;
    return jsonb_build_object('ok', true, 'count', i);
  end if;
  for r in select id from public.group_art_items where art_id = p_art order by created_at, id loop
    if n > 0 and (a.kind = 'slides' or i < n) then
      sv := a.slots -> (i % n);
      update public.group_art_items
         set slide = case when a.kind = 'slides' then least(i / n, 49) else 0 end, slot = i % n,
             x = (sv->>'x')::real, y = (sv->>'y')::real, s = coalesce((sv->>'s')::real, a.item_size), rot = 0, updated_at = now()
       where id = r.id;
      if a.kind = 'slides' then v_slides := greatest(v_slides, least(i / n, 49) + 1); end if;
    else
      update public.group_art_items
         set slide = 0, slot = null, x = round((0.12 + random() * 0.76)::numeric, 4), y = round((0.12 + random() * 0.76)::numeric, 4),
             s = a.item_size, rot = 0, updated_at = now()
       where id = r.id;
    end if;
    i := i + 1;
  end loop;
  update public.group_arts
     set slide_count = case when kind = 'slides' then greatest(v_slides, 1) else 1 end, updated_at = now()
   where id = p_art;
  return jsonb_build_object('ok', true, 'count', i);
end $$;

revoke all on function public.group_art_pick(public.group_arts, bigint, int) from public, anon, authenticated;
revoke all on function public.group_art_submit(uuid, text, uuid, text, text, real, text, integer, integer) from public, anon, authenticated;
revoke all on function public.group_art_relayout(uuid) from public, anon, authenticated;
grant execute on function public.group_art_pick(public.group_arts, bigint, int) to service_role;
grant execute on function public.group_art_submit(uuid, text, uuid, text, text, real, text, integer, integer) to service_role;
grant execute on function public.group_art_relayout(uuid) to service_role;

notify pgrst, 'reload schema';
commit;
