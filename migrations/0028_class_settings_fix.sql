-- 0028_class_settings_fix.sql  (0027 고침: 관리자 페이지에서 수업 비밀번호 저장이 503 으로 실패하던 것)
-- 원인: Supabase 의 API 경유 요청에는 pg_safeupdate 가 켜져 있어 WHERE 없는 DELETE 가 막힌다
--       ("DELETE requires a WHERE clause"). 0027 의 ai_class_settings 가 비밀번호를 바꿀 때 전체 삭제를 WHERE 없이 했음.
-- 고침: where true 를 붙임. 나머지는 0027 과 같음. 2026-11-30 운영 적용.
-- 되돌리기: 필요 없음(0027_rollback 이 함수째 지움).

create or replace function public.ai_class_settings(p_set_pw boolean, p_hash text, p_hint text, p_hours int)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  update public.ai_limits
     set class_pw_hash = case when p_set_pw then nullif(p_hash, '') else class_pw_hash end,
         class_hint    = coalesce(left(p_hint, 60), class_hint),
         class_hours   = case when p_hours is null then class_hours else greatest(1, least(p_hours, 24)) end,
         updated_at    = now()
   where id = 1;
  if p_set_pw then
    delete from public.ai_class_unlocks where true;
    delete from public.ai_class_attempts where true;
  end if;
  return public.ai_class_admin();
end $$;
revoke execute on function public.ai_class_settings(boolean, text, text, int) from public, anon, authenticated;
grant execute on function public.ai_class_settings(boolean, text, text, int) to service_role;
