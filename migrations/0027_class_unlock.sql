-- 0027_class_unlock.sql  (비회원 AI "수업 시작": 인터넷 주소별로 한 번 비밀번호를 넣으면 일정 시간 열림)
-- 선행: 0008(ai_limits, ai_usage)
-- 모든 접근은 서버(Cloudflare Functions, service_role)가 함수로만 수행한다. 클라이언트 직접 접근 없음.
-- 주소는 저장하지 않고 서버 비밀값과 섞은 해시(net_key)만 저장한다. IPv6 는 /64 단위로 묶는다(서버에서 계산).
-- 비밀번호는 해시(class_pw_hash)만 저장한다. 비어 있으면(null) 기능 꺼짐 = 지금과 똑같이 동작.
-- "수업 열기"(ai_class_open)는 비밀번호 확인(ai_class_unlock)과 따로 두어, 나중에 선생님·관리자 계정이
-- 비밀번호 없이 여는 경로를 서버에서 바로 붙일 수 있게 했다(opened_by 에 방식 기록).
-- 끝난 지 1일 지난 기록과 1일 지난 틀린 시도는 호출 때 조금씩 정리한다.

begin;

alter table public.ai_limits
  add column if not exists class_pw_hash text check (class_pw_hash is null or class_pw_hash ~ '^[0-9a-f]{64}$'),
  add column if not exists class_hint    text not null default 'bold wifi' check (char_length(class_hint) <= 60),
  add column if not exists class_hours   int  not null default 6 check (class_hours between 1 and 24);

create table if not exists public.ai_class_unlocks (
  net_key     text primary key check (char_length(net_key) between 16 and 64),
  until       timestamptz not null,
  opened_by   text not null default 'password' check (opened_by in ('password', 'admin', 'teacher')),
  opener_id   uuid references public.profiles(id) on delete set null,
  started_at  timestamptz not null default now()
);
create index if not exists ai_class_unlocks_until on public.ai_class_unlocks (until);

create table if not exists public.ai_class_attempts (
  id       bigint generated always as identity primary key,
  net_key  text not null,
  at       timestamptz not null default now()
);
create index if not exists ai_class_attempts_net on public.ai_class_attempts (net_key, at);

alter table public.ai_class_unlocks  enable row level security;
alter table public.ai_class_attempts enable row level security;
revoke all on public.ai_class_unlocks, public.ai_class_attempts from anon, authenticated;

-- 이 주소의 상태: {required, hint, hours, until(열려 있으면)}
create or replace function public.ai_class_status(p_net text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'required', coalesce(l.class_pw_hash, '') <> '',
    'hint', l.class_hint,
    'hours', l.class_hours,
    'until', (select u.until from public.ai_class_unlocks u where u.net_key = p_net and u.until > now()))
  from public.ai_limits l where l.id = 1;
$$;

-- 수업 열기 (비밀번호 확인 뒤, 또는 나중에 선생님·관리자 계정이 직접). 이미 열려 있으면 지금부터 다시 시간을 센다.
create or replace function public.ai_class_open(p_net text, p_by text, p_opener uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_until timestamptz;
begin
  if p_net is null or char_length(p_net) < 16 then return jsonb_build_object('ok', false, 'reason', 'unknown'); end if;
  select now() + make_interval(hours => class_hours) into v_until from public.ai_limits where id = 1;
  insert into public.ai_class_unlocks (net_key, until, opened_by, opener_id, started_at)
  values (p_net, v_until, coalesce(p_by, 'password'), p_opener, now())
  on conflict (net_key) do update set until = excluded.until, opened_by = excluded.opened_by,
                                      opener_id = excluded.opener_id, started_at = excluded.started_at;
  delete from public.ai_class_attempts where net_key = p_net;
  if random() < 0.1 then
    delete from public.ai_class_unlocks  where until < now() - interval '1 day';
    delete from public.ai_class_attempts where at    < now() - interval '1 day';
  end if;
  return jsonb_build_object('ok', true, 'until', v_until);
end $$;

-- 비밀번호로 수업 시작: 같은 주소 15분에 10번 틀리면 잠시 막음
create or replace function public.ai_class_unlock(p_net text, p_hash text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  l public.ai_limits;
  v_fail int;
  v_first timestamptz;
begin
  if p_net is null or char_length(p_net) < 16 then return jsonb_build_object('ok', false, 'reason', 'unknown'); end if;
  select * into l from public.ai_limits where id = 1;
  if coalesce(l.class_pw_hash, '') = '' then return jsonb_build_object('ok', true, 'required', false); end if;

  perform pg_advisory_xact_lock(hashtext('ai:class:' || p_net));
  select count(*), min(at) into v_fail, v_first from public.ai_class_attempts
   where net_key = p_net and at > now() - interval '15 minutes';
  if v_fail >= 10 then
    return jsonb_build_object('ok', false, 'reason', 'too_many',
      'retry_after_sec', greatest(1, ceil(extract(epoch from (v_first + interval '15 minutes' - now())))::int));
  end if;

  if p_hash is not null and p_hash = l.class_pw_hash then
    return public.ai_class_open(p_net, 'password', null);
  end if;

  insert into public.ai_class_attempts (net_key) values (p_net);
  return jsonb_build_object('ok', false, 'reason', 'wrong', 'left', greatest(0, 10 - v_fail - 1));
end $$;

-- 관리자 설정. p_set_pw=true 일 때만 비밀번호를 바꾼다(빈 값/null = 끄기). 비밀번호를 바꾸면 열려 있던 수업은 모두 닫힌다.
create or replace function public.ai_class_settings(p_set_pw boolean, p_hash text, p_hint text, p_hours int)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  update public.ai_limits
     set class_pw_hash = case when p_set_pw then nullif(p_hash, '') else class_pw_hash end,
         class_hint    = coalesce(left(p_hint, 60), class_hint),
         class_hours   = case when p_hours is null then class_hours else greatest(1, least(p_hours, 24)) end,
         updated_at    = now()
   where id = 1;
  -- 주의: API 경유 요청은 pg_safeupdate 로 WHERE 없는 DELETE 가 막힘 → 0028 에서 where true 로 고침
  if p_set_pw then delete from public.ai_class_unlocks where true; delete from public.ai_class_attempts where true; end if;
  return public.ai_class_admin();
end $$;

-- 관리자 보기: 켜짐 여부·힌트·시간·지금 열려 있는 수업 수 (비밀번호 해시는 내보내지 않음)
create or replace function public.ai_class_admin()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'enabled', coalesce(l.class_pw_hash, '') <> '',
    'hint', l.class_hint,
    'hours', l.class_hours,
    'open_now', (select count(*) from public.ai_class_unlocks where until > now()),
    'opened_today', (select count(*) from public.ai_class_unlocks
                      where (started_at at time zone 'Asia/Seoul')::date = public.ai_today()))
  from public.ai_limits l where l.id = 1;
$$;

-- 기존 한도 함수가 ai_limits 전체를 돌려주므로 비밀번호 해시를 빼고 다시 만든다 (내용은 0008 과 같음)
create or replace function public.ai_set_limits(p_member int, p_guest_ip int, p_guest_total int)
returns jsonb language sql security definer set search_path = public as $$
  update public.ai_limits
     set member_daily = greatest(0, least(p_member, 100000)),
         guest_ip_daily = greatest(0, least(p_guest_ip, 100000)),
         guest_total_daily = greatest(0, least(p_guest_total, 1000000)),
         updated_at = now()
   where id = 1
  returning to_jsonb(ai_limits.*) - 'id' - 'class_pw_hash';
$$;

create or replace function public.ai_admin_summary(p_days int)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'limits', (select to_jsonb(l) - 'id' - 'class_pw_hash' from public.ai_limits l where id = 1),
    'days', coalesce((
      select jsonb_agg(d order by d.day desc) from (
        select day,
               sum(credits) filter (where status <> 'failed')                                  as credits,
               count(*)                                                                         as calls,
               count(*) filter (where status = 'failed')                                        as failed,
               sum(credits) filter (where status <> 'failed' and owner_id is not null)          as member_credits,
               sum(credits) filter (where status <> 'failed' and owner_id is null and not is_admin) as guest_credits,
               sum(credits) filter (where status <> 'failed' and is_admin)                      as admin_credits,
               count(*) filter (where feature = 'image')                                        as images
          from public.ai_usage
         where day > public.ai_today() - greatest(1, least(coalesce(p_days, 14), 90))
         group by day) d), '[]'::jsonb),
    'top', coalesce((
      select jsonb_agg(t order by t.credits desc) from (
        select u.owner_id, coalesce(p.nickname, '') as nickname,
               sum(u.credits) filter (where u.status <> 'failed') as credits, count(*) as calls
          from public.ai_usage u left join public.profiles p on p.id = u.owner_id
         where u.owner_id is not null and u.day > public.ai_today() - 7
         group by u.owner_id, p.nickname
         order by 3 desc nulls last limit 20) t), '[]'::jsonb));
$$;

revoke execute on function public.ai_class_status(text) from public, anon, authenticated;
revoke execute on function public.ai_class_open(text, text, uuid) from public, anon, authenticated;
revoke execute on function public.ai_class_unlock(text, text) from public, anon, authenticated;
revoke execute on function public.ai_class_settings(boolean, text, text, int) from public, anon, authenticated;
revoke execute on function public.ai_class_admin() from public, anon, authenticated;
revoke execute on function public.ai_set_limits(int, int, int) from public, anon, authenticated;
revoke execute on function public.ai_admin_summary(int) from public, anon, authenticated;
grant execute on function public.ai_class_status(text) to service_role;
grant execute on function public.ai_class_open(text, text, uuid) to service_role;
grant execute on function public.ai_class_unlock(text, text) to service_role;
grant execute on function public.ai_class_settings(boolean, text, text, int) to service_role;
grant execute on function public.ai_class_admin() to service_role;
grant execute on function public.ai_set_limits(int, int, int) to service_role;
grant execute on function public.ai_admin_summary(int) to service_role;

commit;
