-- 사용 목적 비공개: 비공개로 표시한 예약은 목록에서 사용 목적을 돌려주지 않는다(null).
alter table public.reservations add column if not exists purpose_private boolean not null default false;

drop function if exists public.list_reservations(date, date);
create function public.list_reservations(p_from date, p_to date)
returns table (id uuid, day date, start_min int, end_min int, name text, org text, party int, purpose text, purpose_private boolean)
language sql security definer set search_path = public stable as $$
  select id, day, start_min, end_min, name, org, party,
         case when purpose_private then null else nullif(purpose, '') end, purpose_private
  from reservations where day between p_from and p_to order by day, start_min
$$;

drop function if exists public.book_reservation(date, int, int, text, text, text, text, text, int);
create function public.book_reservation(
  p_day date, p_start int, p_end int, p_name text, p_phone text,
  p_org_type text, p_org text, p_purpose text, p_party int, p_private boolean default false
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

  insert into reservations (day, start_min, end_min, name, phone, org_type, org, purpose, purpose_private, party)
  values (p_day, p_start, p_end, trim(p_name), p_phone, p_org_type, trim(p_org), trim(coalesce(p_purpose, '')), coalesce(p_private, false), p_party)
  returning id into new_id;
  return new_id;
end $$;

revoke all on function public.list_reservations(date, date) from public;
revoke all on function public.book_reservation(date, int, int, text, text, text, text, text, int, boolean) from public;
grant execute on function public.list_reservations(date, date) to anon, authenticated;
grant execute on function public.book_reservation(date, int, int, text, text, text, text, text, int, boolean) to anon, authenticated;
