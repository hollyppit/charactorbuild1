-- 0033_group_art.sql  (단체 그리기: 관리자가 켜면 모두가 보는 공유 그림, 회원·비회원이 직접 그리기에서 그림을 보내면 자동 배치)
-- 표: group_arts(단체 그림 설정, 켜진 것은 한 번에 하나), group_art_items(보낸 그림 하나하나의 위치·크기·테두리)
-- 저장소: group-art (공개 버킷. 파일 이름은 무작위 uuid, 모두에게 보여 주려고 만든 그림만 둔다)
-- 배치: slots = [{x,y,s}] (가운데 좌표·폭, 모두 0~1 비율). 빈 자리에 차례로 → 다 차면 슬라이드형은 새 슬라이드, 단품형은 빈 곳에 자유 배치
-- 보낸 사람 구분: submitter_key = 'u:'||회원 id 또는 'g:'||기기 해시 → 단체 그림마다 한 사람(기기)당 한 장, 다시 보내면 그림만 바뀜
-- 주의: API 경유 요청은 pg_safeupdate 로 WHERE 없는 UPDATE/DELETE 가 막힘 → 모든 UPDATE/DELETE 에 WHERE.

begin;

create table if not exists public.group_arts (
  id uuid primary key default gen_random_uuid(),
  title text not null default '우리 반 단체 그림' check (length(title) between 1 and 60),
  kind text not null default 'single' check (kind in ('single', 'slides')),
  width int not null default 1600 check (width between 320 and 4096),
  height int not null default 1200 check (height between 320 and 4096),
  bg_color text not null default '#ffffff' check (bg_color ~ '^#[0-9a-fA-F]{6}$'),
  bg_preset text not null default 'none' check (bg_preset in ('none', 'tree', 'snow', 'heart', 'stars')),
  bg_path text check (bg_path is null or bg_path ~ '^[0-9a-f-]{36}/bg-[0-9a-f-]{36}\.(png|jpg|webp)$'),
  layout text not null default 'grid' check (layout in ('tree', 'circle', 'grid', 'heart', 'free')),
  slots jsonb not null default '[]' check (jsonb_typeof(slots) = 'array' and jsonb_array_length(slots) <= 200),
  item_size real not null default 0.12 check (item_size between 0.02 and 1),
  frame text not null default 'circle' check (frame in ('circle', 'rounded', 'star', 'heart', 'none')),
  frame_color text not null default '#ffffff' check (frame_color ~ '^#[0-9a-fA-F]{6}$'),
  show_names boolean not null default false,
  slide_count int not null default 1 check (slide_count between 1 and 50),
  active boolean not null default false,
  accepting boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- 켜진 단체 그림은 하나만
create unique index if not exists group_arts_one_active on public.group_arts (active) where active;

create table if not exists public.group_art_items (
  id bigint generated always as identity primary key,
  art_id uuid not null references public.group_arts(id) on delete cascade,
  slide int not null default 0 check (slide between 0 and 49),
  slot int,
  x real not null check (x between -0.5 and 1.5),
  y real not null check (y between -0.5 and 1.5),
  s real not null check (s between 0.01 and 1.5),
  rot real not null default 0 check (rot between -360 and 360),
  frame text check (frame is null or frame in ('circle', 'rounded', 'star', 'heart', 'none')),
  z int not null default 0,
  ar real not null default 1 check (ar between 0.1 and 10),
  path text not null check (path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(png|jpg|webp)$'),
  owner_id uuid references public.profiles(id) on delete cascade,
  submitter_key text not null check (length(submitter_key) between 3 and 80),
  ip_key text,
  nickname text check (nickname is null or length(nickname) <= 40),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (art_id, submitter_key)
);
create index if not exists group_art_items_art on public.group_art_items (art_id, slide);
create index if not exists group_art_items_ip on public.group_art_items (art_id, ip_key, created_at);

alter table public.group_arts enable row level security;
alter table public.group_art_items enable row level security;
revoke all on public.group_arts, public.group_art_items from public, anon, authenticated;
grant all on public.group_arts, public.group_art_items to service_role;

-- 공개 버킷 (2MB, 그림만)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('group-art', 'group-art', true, 2097152, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do nothing;

-- 자리 정하기(내부용): 슬라이드마다 빈 슬롯 → 새 슬라이드(슬라이드형) → 자유 배치
create or replace function public.group_art_pick(a public.group_arts, p_skip bigint default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  n int := jsonb_array_length(a.slots);
  sl int; k int; used int[]; sv jsonb;
begin
  if n > 0 then
    for sl in 0 .. a.slide_count - 1 loop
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
    if a.kind = 'slides' and a.slide_count < 50 then
      sv := a.slots -> 0;
      return jsonb_build_object('slide', a.slide_count, 'slot', 0, 'x', (sv->>'x')::real, 'y', (sv->>'y')::real,
                                's', coalesce((sv->>'s')::real, a.item_size), 'new_slide', true);
    end if;
  end if;
  -- 자유 배치: 마지막 슬라이드의 빈 곳(겹쳐도 됨, 관리자가 옮김)
  return jsonb_build_object('slide', a.slide_count - 1, 'slot', null,
    'x', round((0.12 + random() * 0.76)::numeric, 4), 'y', round((0.12 + random() * 0.76)::numeric, 4),
    's', a.item_size, 'new_slide', false);
end $$;

-- 보내기: 켜져 있고 받는 중일 때만. 같은 사람(기기)이 다시 보내면 그림만 바꾸고 old_path 를 돌려줘 서버가 옛 파일을 지움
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
       set path = p_path, ar = greatest(0.1, least(coalesce(p_ar, 1), 10)), nickname = left(p_nick, 40), updated_at = now()
     where id = it.id;
    update public.group_arts set updated_at = now() where id = p_art;
    return jsonb_build_object('ok', true, 'id', it.id, 'replaced', true, 'old_path', v_old, 'slide', it.slide);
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
  insert into public.group_art_items (art_id, slide, slot, x, y, s, ar, path, owner_id, submitter_key, ip_key, nickname, z)
  values (p_art, (pk->>'slide')::int, (pk->>'slot')::int, (pk->>'x')::real, (pk->>'y')::real, (pk->>'s')::real,
          greatest(0.1, least(coalesce(p_ar, 1), 10)), p_path, p_owner, p_key, p_ip, left(p_nick, 40),
          (select coalesce(max(z), 0) + 1 from public.group_art_items where art_id = p_art))
  returning * into it;
  update public.group_arts set updated_at = now() where id = p_art;
  return jsonb_build_object('ok', true, 'id', it.id, 'replaced', false, 'slide', it.slide);
end $$;

-- 관리자: 지금 배치 틀로 모든 그림 다시 배치(보낸 순서대로). 슬라이드형은 필요한 만큼 슬라이드를 맞춤
create or replace function public.group_art_relayout(p_art uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  a public.group_arts;
  r record;
  n int;
  i int := 0;
  sv jsonb;
  v_slides int := 1;
begin
  select * into a from public.group_arts where id = p_art for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  n := jsonb_array_length(a.slots);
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

-- 관리자: 켜기(다른 것은 모두 끔)·끄기
create or replace function public.group_art_activate(p_art uuid, p_on boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if p_on then
    update public.group_arts set active = false, updated_at = now() where active and id <> p_art;
  end if;
  update public.group_arts set active = coalesce(p_on, false), updated_at = now() where id = p_art;
  return jsonb_build_object('ok', found);
end $$;

revoke execute on function public.group_art_pick(public.group_arts, bigint) from public, anon, authenticated;
revoke execute on function public.group_art_submit(uuid, text, uuid, text, text, real, text, int) from public, anon, authenticated;
revoke execute on function public.group_art_relayout(uuid) from public, anon, authenticated;
revoke execute on function public.group_art_activate(uuid, boolean) from public, anon, authenticated;
grant execute on function public.group_art_pick(public.group_arts, bigint) to service_role;
grant execute on function public.group_art_submit(uuid, text, uuid, text, text, real, text, int) to service_role;
grant execute on function public.group_art_relayout(uuid) to service_role;
grant execute on function public.group_art_activate(uuid, boolean) to service_role;

commit;
