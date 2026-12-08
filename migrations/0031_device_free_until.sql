-- 0031_device_free_until.sql  (체험 모드: 관리자가 몇 시간 동안 기기당 1시간 횟수 제한을 풀기)
-- 선행: 0030
-- 규칙: ai_limits.device_free_until 시각 전까지는 비회원·회원 모두 기기당 1시간 횟수(guest/member_device_hourly)를 세지 않는다.
--       비회원 IP·전체 하루 점수 한도, 회원 하루 점수 한도, AI 비밀번호·수업 시작은 그대로 적용된다(비용 안전장치).
--       시간이 지나면 저절로 원래 제한으로 돌아간다. 최대 12시간.
-- 주의: API 경유 요청은 pg_safeupdate 로 WHERE 없는 UPDATE/DELETE 가 막힘 → 모든 UPDATE/DELETE 에 WHERE.

begin;

alter table public.ai_limits add column if not exists device_free_until timestamptz;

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
  v_dlimit int := null;
  v_id bigint;
  v_free boolean;
begin
  select * into l from public.ai_limits where id = 1;
  -- 체험 모드: 관리자가 정한 시각까지 기기당 1시간 횟수 제한을 건너뜀(하루 점수 한도는 그대로)
  v_free := l.device_free_until is not null and l.device_free_until > now();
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
      -- 회원: 기기 한 대당 1시간 횟수 (계정이 달라도 같은 기기면 함께 셈)
      if not v_free and l.member_device_hourly > 0 and p_device is not null and length(p_device) >= 16 then
        perform pg_advisory_xact_lock(hashtext('ai:dev:' || p_device));
        v_dlimit := l.member_device_hourly;
        select window_start into v_ws from public.ai_device_windows where device_key = 'm:' || p_device;
        if v_ws is null or v_ws <= now() - interval '1 hour' then
          v_ws := now();
          insert into public.ai_device_windows (device_key, window_start) values ('m:' || p_device, v_ws)
          on conflict (device_key) do update set window_start = excluded.window_start;
        end if;
        select count(*) into v_dev from public.ai_usage
         where device_key = p_device and owner_id is not null and created_at >= v_ws and status <> 'failed';
        if v_dev >= v_dlimit then
          return jsonb_build_object('ok', false, 'reason', 'member_device', 'used', v_dev,
                                    'limit', v_dlimit, 'reset_at', v_ws + interval '1 hour');
        end if;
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
      -- 비회원: 기기 한 대당 1시간 횟수
      if not v_free and l.guest_device_hourly > 0 and p_device is not null and length(p_device) >= 16 then
        v_dlimit := l.guest_device_hourly;
        select window_start into v_ws from public.ai_device_windows where device_key = p_device;
        if v_ws is null or v_ws <= now() - interval '1 hour' then
          v_ws := now();
          insert into public.ai_device_windows (device_key, window_start) values (p_device, v_ws)
          on conflict (device_key) do update set window_start = excluded.window_start;
        end if;
        select count(*) into v_dev from public.ai_usage
         where device_key = p_device and owner_id is null and created_at >= v_ws and status <> 'failed';
        if v_dev >= v_dlimit then
          return jsonb_build_object('ok', false, 'reason', 'guest_device', 'used', v_dev,
                                    'limit', v_dlimit, 'reset_at', v_ws + interval '1 hour');
        end if;
      end if;
    end if;
  end if;

  insert into public.ai_usage (day, owner_id, guest_key, device_key, is_admin, endpoint, feature, credits)
  values (v_day, p_owner, case when p_owner is null then p_guest end,
          case when not coalesce(p_admin, false) then p_device end,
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
    'device_limit', v_dlimit,
    'device_reset_at', case when v_ws is not null then v_ws + interval '1 hour' end);
end $$;


-- 관리자: 체험 모드 켜기/끄기. p_hours > 0 이면 지금부터 그 시간(최대 12)까지, 0 이하·null 이면 바로 끔
create or replace function public.ai_set_device_free(p_hours numeric)
returns jsonb language sql security definer set search_path = public as $$
  update public.ai_limits
     set device_free_until = case when coalesce(p_hours, 0) <= 0 then null
                                  else now() + make_interval(mins => round(least(p_hours, 12) * 60)::int) end,
         updated_at = now()
   where id = 1
  returning to_jsonb(ai_limits.*) - 'id' - 'class_pw_hash';
$$;

revoke execute on function public.ai_reserve(uuid, text, boolean, text, text, text) from public, anon, authenticated;
revoke execute on function public.ai_set_device_free(numeric) from public, anon, authenticated;
grant execute on function public.ai_reserve(uuid, text, boolean, text, text, text) to service_role;
grant execute on function public.ai_set_device_free(numeric) to service_role;

commit;
