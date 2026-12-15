-- PDR룸 예약. 표는 직접 열지 않고(RLS, 정책 없음) 아래 함수로만 읽고 쓴다.
-- 연락처는 함수가 돌려주지 않는다.
create table public.reservations (
  id         uuid primary key default gen_random_uuid(),
  day        date        not null,
  start_min  int         not null,
  end_min    int         not null,
  name       text        not null check (char_length(name) between 1 and 30),
  phone      text        not null check (phone ~ '^[0-9]{9,11}$'),
  org_type   text        not null check (org_type in ('direct', 'partner', 'vendor')),
  org        text        not null check (char_length(org) between 1 and 40),
  purpose    text        not null default '' check (char_length(purpose) <= 200),
  party      int         not null check (party between 1 and 10),
  created_at timestamptz not null default now(),
  check (start_min < end_min)
);
create index reservations_day_idx on public.reservations (day);
alter table public.reservations enable row level security;

-- 하루치 예약 (이름·소속·인원만)
create function public.list_reservations(p_from date, p_to date)
returns table (id uuid, day date, start_min int, end_min int, name text, org text, party int)
language sql security definer set search_path = public stable as $$
  select id, day, start_min, end_min, name, org, party
  from reservations where day between p_from and p_to order by day, start_min
$$;

-- 예약. 바로 확정되고, 자리가 모자라거나 규칙에 어긋나면 예외(INVALID / PAST / FULL)
create function public.book_reservation(
  p_day date, p_start int, p_end int, p_name text, p_phone text,
  p_org_type text, p_org text, p_purpose text, p_party int
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  kst timestamp := now() at time zone 'Asia/Seoul';
  m int;
  used int;
  new_id uuid;
begin
  if p_start >= p_end or p_start < 600 or p_end > 1140
     or p_start % 30 <> 0 or p_end % 30 <> 0
     or (p_start < 900 and p_end > 660)  -- 11:00~15:00(직원식당 운영)과 겹침
     or p_party not between 1 and 10 then
    raise exception 'INVALID';
  end if;
  if p_day < kst::date or p_day >= kst::date + 14
     or (p_day = kst::date and p_start <= extract(hour from kst) * 60 + extract(minute from kst)) then
    raise exception 'PAST';
  end if;

  perform pg_advisory_xact_lock(hashtext('reservations:' || p_day::text));
  for m in select generate_series(p_start, p_end - 30, 30) loop
    select coalesce(sum(party), 0) into used from reservations
      where day = p_day and start_min <= m and m < end_min;
    if used + p_party > 10 then raise exception 'FULL'; end if;
  end loop;

  insert into reservations (day, start_min, end_min, name, phone, org_type, org, purpose, party)
  values (p_day, p_start, p_end, trim(p_name), p_phone, p_org_type, trim(p_org), trim(coalesce(p_purpose, '')), p_party)
  returning id into new_id;
  return new_id;
end $$;

-- 취소: 예약할 때 넣은 연락처와 같아야 한다
create function public.cancel_reservation(p_id uuid, p_phone text) returns boolean
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  delete from reservations where id = p_id and phone = p_phone;
  get diagnostics n = row_count;
  return n > 0;
end $$;

revoke all on function public.list_reservations(date, date), public.cancel_reservation(uuid, text) from public;
revoke all on function public.book_reservation(date, int, int, text, text, text, text, text, int) from public;
grant execute on function public.list_reservations(date, date), public.cancel_reservation(uuid, text) to anon, authenticated;
grant execute on function public.book_reservation(date, int, int, text, text, text, text, text, int) to anon, authenticated;
