-- 0027_rollback.sql  (0027_class_unlock 되돌리기)
-- 서버 코드는 함수가 없으면 "수업 시작" 없이 통과하므로, 되돌린 뒤에도 AI 는 기존처럼 동작한다.

begin;

drop function if exists public.ai_class_status(text);
drop function if exists public.ai_class_unlock(text, text);
drop function if exists public.ai_class_settings(boolean, text, text, int);
drop function if exists public.ai_class_admin();
drop function if exists public.ai_class_open(text, text, uuid);
drop table if exists public.ai_class_attempts;
drop table if exists public.ai_class_unlocks;

-- 한도 함수를 0008 원래 모양으로 (컬럼을 지우기 전에)
create or replace function public.ai_set_limits(p_member int, p_guest_ip int, p_guest_total int)
returns jsonb language sql security definer set search_path = public as $$
  update public.ai_limits
     set member_daily = greatest(0, least(p_member, 100000)),
         guest_ip_daily = greatest(0, least(p_guest_ip, 100000)),
         guest_total_daily = greatest(0, least(p_guest_total, 1000000)),
         updated_at = now()
   where id = 1
  returning to_jsonb(ai_limits.*) - 'id';
$$;

alter table public.ai_limits
  drop column if exists class_pw_hash,
  drop column if exists class_hint,
  drop column if exists class_hours;

-- ai_admin_summary 는 0027 판도 컬럼이 없으면 그대로 동작하므로 두어도 된다.

commit;
