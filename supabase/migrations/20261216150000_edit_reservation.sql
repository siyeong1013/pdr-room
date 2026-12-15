-- 내 예약 내용 수정. 시간·날짜는 바꾸지 않고(취소 후 다시 예약), 이름·인원·소속·사용 목적·비공개만 바꾼다.
-- 예약할 때 넣은 연락처가 같아야 한다.

-- 수정 창을 채우기 위한 조회 (연락처가 맞을 때만, 비공개 사용 목적도 본인에게는 돌려준다)
create function public.get_my_reservation(p_id uuid, p_phone text)
returns table (name text, org_type text, org text, purpose text, purpose_private boolean, party int)
language sql security definer set search_path = public stable as $$
  select name, org_type, org, purpose, purpose_private, party
  from reservations where id = p_id and phone = p_phone
$$;

create function public.update_reservation(
  p_id uuid, p_phone text, p_name text, p_org_type text, p_org text,
  p_purpose text, p_party int, p_private boolean
) returns boolean
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if char_length(trim(p_name)) not between 1 and 30
     or char_length(trim(p_org)) not between 1 and 40
     or char_length(coalesce(p_purpose, '')) > 200
     or p_org_type not in ('direct', 'partner', 'vendor')
     or p_party not between 1 and 10 then
    raise exception 'INVALID';
  end if;
  update reservations
     set name = trim(p_name), org_type = p_org_type, org = trim(p_org),
         purpose = trim(coalesce(p_purpose, '')), party = p_party, purpose_private = coalesce(p_private, false)
   where id = p_id and phone = p_phone;
  get diagnostics n = row_count;
  return n > 0;
end $$;

revoke all on function public.get_my_reservation(uuid, text), public.update_reservation(uuid, text, text, text, text, text, int, boolean) from public;
grant execute on function public.get_my_reservation(uuid, text), public.update_reservation(uuid, text, text, text, text, text, int, boolean) to anon, authenticated;
