-- 0032_story_device_hourly.sql  (스토리 만들기: 기기당 1시간 횟수를 따로, 넉넉하게)
-- 선행: 0031
-- 규칙: endpoint 가 story- 로 시작하는 요청(story-text·story-scene·story-tts·story-direct)은
--       일반 기기당 횟수(guest/member_device_hourly)에 넣지 않고 따로 센다:
--       비회원 guest_story_hourly(기본 100), 회원 member_story_hourly(기본 150). 0 이면 끔.
--       기기 창 키: 비회원 일반 = 기기값, 비회원 스토리 = s:||기기값, 회원 일반 = m:||, 회원 스토리 = ms:||.
--       하루 점수 한도·체험 모드(0031)는 그대로 함께 적용.
-- 주의: API 경유 요청은 pg_safeupdate 로 WHERE 없는 UPDATE/DELETE 가 막힘 → 모든 UPDATE/DELETE 에 WHERE.

begin;

alter table public.ai_limits
  add column if not exists guest_story_hourly int not null default 100 check (guest_story_hourly between 0 and 1000),
  add column if not exists member_story_hourly int not null default 150 check (member_story_hourly between 0 and 1000);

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
  v_story boolean;
  v_wkey text;
begin
  select * into l from public.ai_limits where id = 1;
  -- 체험 모드: 관리자가 정한 시각까지 기기당 1시간 횟수 제한을 건너뜀(하루 점수 한도는 그대로)
  v_free := l.device_free_until is not null and l.device_free_until > now();
  -- 스토리 만들기(story-*) 요청은 기기당 횟수를 따로 센다(한 이야기에 그림·목소리·글 호출이 많음)
  v_story := coalesce(p_endpoint, '') like 'story-%';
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
      v_dlimit := case when v_story then l.member_story_hourly else l.member_device_hourly end;
      v_wkey := case when v_story then 'ms:' else 'm:' end || coalesce(p_device, '');
      if not v_free and v_dlimit > 0 and p_device is not null and length(p_device) >= 16 then
        perform pg_advisory_xact_lock(hashtext('ai:dev:' || p_device));
        select window_start into v_ws from public.ai_device_windows where device_key = v_wkey;
        if v_ws is null or v_ws <= now() - interval '1 hour' then
          v_ws := now();
          insert into public.ai_device_windows (device_key, window_start) values (v_wkey, v_ws)
          on conflict (device_key) do update set window_start = excluded.window_start;
        end if;
        select count(*) into v_dev from public.ai_usage
         where device_key = p_device and owner_id is not null and created_at >= v_ws and status <> 'failed'
           and (endpoint like 'story-%') = v_story;
        if v_dev >= v_dlimit then
          return jsonb_build_object('ok', false, 'reason', case when v_story then 'member_story_device' else 'member_device' end, 'used', v_dev,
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
      v_dlimit := case when v_story then l.guest_story_hourly else l.guest_device_hourly end;
      v_wkey := case when v_story then 's:' else '' end || coalesce(p_device, '');
      if not v_free and v_dlimit > 0 and p_device is not null and length(p_device) >= 16 then
        select window_start into v_ws from public.ai_device_windows where device_key = v_wkey;
        if v_ws is null or v_ws <= now() - interval '1 hour' then
          v_ws := now();
          insert into public.ai_device_windows (device_key, window_start) values (v_wkey, v_ws)
          on conflict (device_key) do update set window_start = excluded.window_start;
        end if;
        select count(*) into v_dev from public.ai_usage
         where device_key = p_device and owner_id is null and created_at >= v_ws and status <> 'failed'
           and (endpoint like 'story-%') = v_story;
        if v_dev >= v_dlimit then
          return jsonb_build_object('ok', false, 'reason', case when v_story then 'guest_story_device' else 'guest_device' end, 'used', v_dev,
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
    'device_limit', case when v_ws is not null then v_dlimit end,
    'device_reset_at', case when v_ws is not null then v_ws + interval '1 hour' end);
end $$;



-- 관리자: 스토리 만들기 기기당 1시간 횟수 바꾸기 (0 = 끔, null = 그대로)
create or replace function public.ai_set_story_limit(p_guest int, p_member int)
returns jsonb language sql security definer set search_path = public as $$
  update public.ai_limits
     set guest_story_hourly  = case when p_guest  is null then guest_story_hourly  else greatest(0, least(p_guest, 1000)) end,
         member_story_hourly = case when p_member is null then member_story_hourly else greatest(0, least(p_member, 1000)) end,
         updated_at = now()
   where id = 1
  returning to_jsonb(ai_limits.*) - 'id' - 'class_pw_hash';
$$;

revoke execute on function public.ai_reserve(uuid, text, boolean, text, text, text) from public, anon, authenticated;
revoke execute on function public.ai_set_story_limit(int, int) from public, anon, authenticated;
grant execute on function public.ai_reserve(uuid, text, boolean, text, text, text) to service_role;
grant execute on function public.ai_set_story_limit(int, int) to service_role;

commit;
