-- 0029_guest_device_hourly.sql  (비회원 AI: 기기 한 대당 1시간에 10번)
-- 선행: 0008(ai_limits, ai_usage, ai_reserve), 0027(ai_limits.class_*)
-- 기기 구분: 브라우저가 처음 만든 무작위 기기 번호를 서버가 "날짜 + 서버 비밀값"과 섞어 해시한 값(device_key).
--            날짜가 바뀌면 값도 바뀌어 다른 날의 기록과 연결할 수 없다(비회원 guest_key 와 같은 원칙).
-- 규칙: 그 기기의 첫 사용부터 1시간 동안 guest_device_hourly 번(기본 10). 1시간이 지나면 다음 사용부터 새로 센다.
--       실패한 호출은 세지 않는다(ai_usage.status 로 셈). 0 이면 끔. 회원·관리자는 적용 안 함.
-- 기존 한도(주소당·비회원 전체 하루)는 그대로 함께 적용된다.
-- 주의: API 경유 요청은 pg_safeupdate 로 WHERE 없는 UPDATE/DELETE 가 막힘 → 모든 UPDATE/DELETE 에 WHERE.

begin;

alter table public.ai_limits
  add column if not exists guest_device_hourly int not null default 10 check (guest_device_hourly between 0 and 1000);

alter table public.ai_usage add column if not exists device_key text;
create index if not exists ai_usage_device on public.ai_usage (device_key, created_at) where device_key is not null;

create table if not exists public.ai_device_windows (
  device_key    text primary key check (char_length(device_key) between 16 and 64),
  window_start  timestamptz not null
);
alter table public.ai_device_windows enable row level security;
revoke all on public.ai_device_windows from anon, authenticated;

-- ai_reserve 에 p_device 를 더함 (기본값 null 이라 예전 서버 코드의 5개 인자 호출도 그대로 동작)
drop function if exists public.ai_reserve(uuid, text, boolean, text, text);
create or replace function public.ai_reserve(p_owner uuid, p_guest text, p_admin boolean, p_endpoint text, p_feature text,
                                             p_device text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_day date := public.ai_today();
  l public.ai_limits;
  v_cost int;
  v_used int := 0;
  v_total int := 0;
  v_limit int := null;
  v_ws timestamptz := null;
  v_dev int := 0;
  v_id bigint;
begin
  select * into l from public.ai_limits where id = 1;
  v_cost := greatest(0, coalesce((l.cost ->> p_feature)::int, 1));

  if not coalesce(p_admin, false) then
    if p_owner is not null then
      perform pg_advisory_xact_lock(hashtext('ai:' || p_owner::text));
      select coalesce(sum(credits), 0) into v_used from public.ai_usage
       where owner_id = p_owner and day = v_day and status <> 'failed';
      v_limit := l.member_daily;
      if v_used + v_cost > v_limit then
        return jsonb_build_object('ok', false, 'reason', 'member_daily', 'used', v_used, 'limit', v_limit);
      end if;
    else
      if p_guest is null or length(p_guest) < 8 then
        return jsonb_build_object('ok', false, 'reason', 'guest_unknown', 'used', 0, 'limit', 0);
      end if;
      perform pg_advisory_xact_lock(hashtext('ai:guest'));      -- 비회원 전체 한도를 정확히 세기 위해 하나의 잠금 사용
      select coalesce(sum(credits) filter (where guest_key = p_guest), 0), coalesce(sum(credits), 0)
        into v_used, v_total
        from public.ai_usage
       where owner_id is null and not is_admin and day = v_day and status <> 'failed';
      v_limit := l.guest_ip_daily;
      if v_total + v_cost > l.guest_total_daily then
        return jsonb_build_object('ok', false, 'reason', 'guest_total', 'used', v_used, 'limit', v_limit);
      end if;
      if v_used + v_cost > v_limit then
        return jsonb_build_object('ok', false, 'reason', 'guest_ip', 'used', v_used, 'limit', v_limit);
      end if;
      -- 기기 한 대당 1시간 횟수
      if l.guest_device_hourly > 0 and p_device is not null and length(p_device) >= 16 then
        select window_start into v_ws from public.ai_device_windows where device_key = p_device;
        if v_ws is null or v_ws <= now() - interval '1 hour' then
          v_ws := now();
          insert into public.ai_device_windows (device_key, window_start) values (p_device, v_ws)
          on conflict (device_key) do update set window_start = excluded.window_start;
        end if;
        select count(*) into v_dev from public.ai_usage
         where device_key = p_device and created_at >= v_ws and status <> 'failed';
        if v_dev >= l.guest_device_hourly then
          return jsonb_build_object('ok', false, 'reason', 'guest_device', 'used', v_dev,
                                    'limit', l.guest_device_hourly, 'reset_at', v_ws + interval '1 hour');
        end if;
      end if;
    end if;
  end if;

  insert into public.ai_usage (day, owner_id, guest_key, device_key, is_admin, endpoint, feature, credits)
  values (v_day, p_owner, case when p_owner is null then p_guest end,
          case when p_owner is null and not coalesce(p_admin, false) then p_device end,
          coalesce(p_admin, false), left(coalesce(p_endpoint, ''), 40), left(coalesce(p_feature, ''), 20), v_cost)
  returning id into v_id;

  -- 90일 지난 기록·하루 지난 기기 창을 조금씩 정리 (예약 실행이 없어서 호출 때 처리)
  if random() < 0.05 then
    delete from public.ai_usage where id in (
      select id from public.ai_usage where created_at < now() - interval '90 days' order by id limit 200);
    delete from public.ai_device_windows where window_start < now() - interval '1 day';
  end if;

  return jsonb_build_object('ok', true, 'id', v_id, 'used', v_used + v_cost, 'limit', v_limit, 'cost', v_cost,
    'device_used', case when v_ws is not null then v_dev + 1 end,
    'device_limit', case when v_ws is not null then l.guest_device_hourly end,
    'device_reset_at', case when v_ws is not null then v_ws + interval '1 hour' end);
end $$;

-- 관리자: 기기당 1시간 횟수 바꾸기 (0 = 끔)
create or replace function public.ai_set_device_limit(p_hourly int)
returns jsonb language sql security definer set search_path = public as $$
  update public.ai_limits
     set guest_device_hourly = greatest(0, least(coalesce(p_hourly, 10), 1000)), updated_at = now()
   where id = 1
  returning to_jsonb(ai_limits.*) - 'id' - 'class_pw_hash';
$$;

revoke execute on function public.ai_reserve(uuid, text, boolean, text, text, text) from public, anon, authenticated;
revoke execute on function public.ai_set_device_limit(int) from public, anon, authenticated;
grant execute on function public.ai_reserve(uuid, text, boolean, text, text, text) to service_role;
grant execute on function public.ai_set_device_limit(int) to service_role;

commit;
