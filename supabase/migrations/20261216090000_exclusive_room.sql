-- 룸 전체를 한 팀이 쓴다: 겹치는 예약이 하나라도 있으면 인원과 상관없이 FULL.
create or replace function public.book_reservation(
  p_day date, p_start int, p_end int, p_name text, p_phone text,
  p_org_type text, p_org text, p_purpose text, p_party int
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  kst timestamp := now() at time zone 'Asia/Seoul';
  new_id uuid;
begin
  if p_start >= p_end or p_start < 600 or p_end > 1140
     or p_start % 30 <> 0 or p_end % 30 <> 0
     or (p_start < 900 and p_end > 660)
     or p_party not between 1 and 10 then
    raise exception 'INVALID';
  end if;
  if p_day < kst::date or p_day >= kst::date + 14
     or (p_day = kst::date and p_start <= extract(hour from kst) * 60 + extract(minute from kst)) then
    raise exception 'PAST';
  end if;

  perform pg_advisory_xact_lock(hashtext('reservations:' || p_day::text));
  if exists (select 1 from reservations where day = p_day and start_min < p_end and p_start < end_min) then
    raise exception 'FULL';
  end if;

  insert into reservations (day, start_min, end_min, name, phone, org_type, org, purpose, party)
  values (p_day, p_start, p_end, trim(p_name), p_phone, p_org_type, trim(p_org), trim(coalesce(p_purpose, '')), p_party)
  returning id into new_id;
  return new_id;
end $$;
