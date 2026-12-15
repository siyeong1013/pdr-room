-- 내 예약 수정에 날짜·시간 변경 추가. 예약할 때와 같은 검사(INVALID / PAST / FULL)를 거치고,
-- 겹침 검사에서는 자기 자신을 제외한다. 기존 8개 인자 함수는 지우고 11개 인자로 바꾼다.
drop function if exists public.update_reservation(uuid, text, text, text, text, text, int, boolean);

create function public.update_reservation(
  p_id uuid, p_phone text, p_name text, p_org_type text, p_org text,
  p_purpose text, p_party int, p_private boolean,
  p_day date, p_start int, p_end int
) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  kst timestamp := now() at time zone 'Asia/Seoul';
  n int;
begin
  if char_length(trim(p_name)) not between 1 and 30
     or char_length(trim(p_org)) not between 1 and 40
     or char_length(coalesce(p_purpose, '')) > 200
     or p_org_type not in ('direct', 'partner', 'vendor')
     or p_party not between 1 and 10
     or p_start >= p_end or p_start < 600 or p_end > 1140
     or p_start % 30 <> 0 or p_end % 30 <> 0
     or (p_start < 900 and p_end > 660) then
    raise exception 'INVALID';
  end if;
  if p_day < kst::date or p_day >= kst::date + 14
     or (p_day = kst::date and p_start <= extract(hour from kst) * 60 + extract(minute from kst)) then
    raise exception 'PAST';
  end if;

  perform pg_advisory_xact_lock(hashtext('reservations:' || p_day::text));
  if exists (
    select 1 from reservations
    where day = p_day and id <> p_id and start_min < p_end and p_start < end_min
  ) then
    raise exception 'FULL';
  end if;

  update reservations
     set name = trim(p_name), org_type = p_org_type, org = trim(p_org),
         purpose = trim(coalesce(p_purpose, '')), party = p_party, purpose_private = coalesce(p_private, false),
         day = p_day, start_min = p_start, end_min = p_end
   where id = p_id and phone = p_phone;
  get diagnostics n = row_count;
  return n > 0;
end $$;

revoke all on function public.update_reservation(uuid, text, text, text, text, text, int, boolean, date, int, int) from public;
grant execute on function public.update_reservation(uuid, text, text, text, text, text, int, boolean, date, int, int) to anon, authenticated;
