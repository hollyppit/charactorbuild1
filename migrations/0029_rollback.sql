-- 0029_rollback.sql  (기기당 1시간 횟수 되돌리기: ai_reserve 를 0008 모양으로)
-- 서버 코드는 p_device 를 보내므로, 되돌리기 전에 서버 코드도 0029 이전으로 되돌려야 AI 호출이 실패하지 않는다.

begin;

drop function if exists public.ai_set_device_limit(int);
drop function if exists public.ai_reserve(uuid, text, boolean, text, text, text);

create or replace function public.ai_reserve(p_owner uuid, p_guest text, p_admin boolean, p_endpoint text, p_feature text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_day date := public.ai_today();
  l public.ai_limits;
  v_cost int;
  v_used int := 0;
  v_total int := 0;
  v_limit int := null;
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
      perform pg_advisory_xact_lock(hashtext('ai:guest'));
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
    end if;
  end if;
  insert into public.ai_usage (day, owner_id, guest_key, is_admin, endpoint, feature, credits)
  values (v_day, p_owner, case when p_owner is null then p_guest end, coalesce(p_admin, false),
          left(coalesce(p_endpoint, ''), 40), left(coalesce(p_feature, ''), 20), v_cost)
  returning id into v_id;
  if random() < 0.05 then
    delete from public.ai_usage where id in (
      select id from public.ai_usage where created_at < now() - interval '90 days' order by id limit 200);
  end if;
  return jsonb_build_object('ok', true, 'id', v_id, 'used', v_used + v_cost, 'limit', v_limit, 'cost', v_cost);
end $$;
revoke execute on function public.ai_reserve(uuid, text, boolean, text, text) from public, anon, authenticated;
grant execute on function public.ai_reserve(uuid, text, boolean, text, text) to service_role;

drop table if exists public.ai_device_windows;
drop index if exists public.ai_usage_device;
alter table public.ai_usage drop column if exists device_key;
alter table public.ai_limits drop column if exists guest_device_hourly;

commit;
