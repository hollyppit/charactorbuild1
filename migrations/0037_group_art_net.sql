-- 0037 단체 그림은 켠 곳의 인터넷(같은 IPv4 주소, IPv6 는 /64)에서만 보이고 보낼 수 있음
--  net_keys: 주소 대신 서버 비밀값과 섞은 해시만 (최대 10곳). 관리자가 켤 때 그 곳 하나로 바뀌고, '이 인터넷도 추가'로 늘릴 수 있음
--  비어 있으면 어디서도 안 보임 → 다른 곳에 가면 거기서 다시 켜야 함
begin;
alter table public.group_arts add column if not exists net_keys text[] not null default '{}';
alter table public.group_arts drop constraint if exists group_arts_net_keys_check;
alter table public.group_arts add constraint group_arts_net_keys_check check (coalesce(array_length(net_keys, 1), 0) <= 10);
commit;
