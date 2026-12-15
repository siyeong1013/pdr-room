import type { BookingInput, OrgType, Reservation } from './rules'

/** 내 예약 수정 내용 */
export interface Editable { day: string; start: number; end: number; name: string; orgType: OrgType; org: string; purpose: string; hidden: boolean; party: number }

export interface Api {
  mode: 'supabase' | 'local'
  list(from: string, to: string): Promise<Reservation[]>
  book(input: BookingInput): Promise<string>
  cancel(id: string, phone: string): Promise<boolean>
  getMine(id: string, phone: string): Promise<Omit<Editable, 'day' | 'start' | 'end'> | null>
  update(id: string, phone: string, e: Editable): Promise<boolean>
}

export type BookError = 'FULL' | 'PAST' | 'INVALID' | 'NETWORK'
export class BookingError extends Error {
  constructor(public code: BookError) { super(code) }
}

const URL_ = import.meta.env.VITE_SUPABASE_URL as string | undefined
const KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined

async function rpc<T>(fn: string, body: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(`${URL_}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: KEY!, Authorization: `Bearer ${KEY}` },
      body: JSON.stringify(body),
    })
  } catch {
    throw new BookingError('NETWORK')
  }
  const json = await res.json().catch(() => null)
  if (!res.ok) {
    const msg = String(json?.message ?? '')
    for (const c of ['FULL', 'PAST', 'INVALID'] as const) if (msg.includes(c)) throw new BookingError(c)
    throw new BookingError('NETWORK')
  }
  return json as T
}

interface Row { id: string; day: string; start_min: number; end_min: number; name: string; org: string; party: number; purpose: string | null; purpose_private: boolean }

const supabaseApi: Api = {
  mode: 'supabase',
  async list(from, to) {
    const rows = await rpc<Row[]>('list_reservations', { p_from: from, p_to: to })
    return rows.map((r) => ({ id: r.id, day: r.day, start: r.start_min, end: r.end_min, name: r.name, org: r.org, party: r.party, purpose: r.purpose ?? '', hidden: r.purpose_private }))
  },
  book: (i) =>
    rpc<string>('book_reservation', {
      p_day: i.day, p_start: i.start, p_end: i.end, p_name: i.name, p_phone: i.phone,
      p_org_type: i.orgType, p_org: i.org, p_purpose: i.purpose, p_party: i.party, p_private: i.hidden,
    }),
  cancel: (id, phone) => rpc<boolean>('cancel_reservation', { p_id: id, p_phone: phone }),
  async getMine(id, phone) {
    const rows = await rpc<{ name: string; org_type: OrgType; org: string; purpose: string; purpose_private: boolean; party: number }[]>('get_my_reservation', { p_id: id, p_phone: phone })
    const r = rows[0]
    return r ? { name: r.name, orgType: r.org_type, org: r.org, purpose: r.purpose, hidden: r.purpose_private, party: r.party } : null
  },
  update: (id, phone, e) =>
    rpc<boolean>('update_reservation', {
      p_id: id, p_phone: phone, p_name: e.name, p_org_type: e.orgType, p_org: e.org,
      p_purpose: e.purpose, p_party: e.party, p_private: e.hidden,
      p_day: e.day, p_start: e.start, p_end: e.end,
    }),
}

// 데모 모드: Supabase 설정이 없을 때, 이 브라우저에만 저장
const LS = 'pdr-room.reservations'
type Stored = Reservation & { phone: string; orgType?: OrgType }
const readLocal = (): Stored[] => { try { return JSON.parse(localStorage.getItem(LS) ?? '[]') } catch { return [] } }

const localApi: Api = {
  mode: 'local',
  async list(from, to) {
    return readLocal().filter((r) => r.day >= from && r.day <= to).map(({ phone: _p, ...r }) => ({ ...r, purpose: r.hidden ? '' : (r.purpose ?? ''), hidden: !!r.hidden }))
  },
  async book(i) {
    const all = readLocal()
    for (let m = i.start; m < i.end; m += 30) {
      if (all.some((r) => r.day === i.day && r.start <= m && m < r.end)) throw new BookingError('FULL')
    }
    const id = crypto.randomUUID()
    all.push({ id, day: i.day, start: i.start, end: i.end, name: i.name, org: i.org, party: i.party, purpose: i.purpose, hidden: i.hidden, phone: i.phone, orgType: i.orgType })
    localStorage.setItem(LS, JSON.stringify(all))
    return id
  },
  async cancel(id, phone) {
    const all = readLocal()
    const next = all.filter((r) => !(r.id === id && r.phone === phone))
    localStorage.setItem(LS, JSON.stringify(next))
    return next.length !== all.length
  },
  async getMine(id, phone) {
    const r = readLocal().find((x) => x.id === id && x.phone === phone)
    return r ? { name: r.name, orgType: r.orgType ?? 'direct', org: r.org, purpose: r.purpose ?? '', hidden: !!r.hidden, party: r.party } : null
  },
  async update(id, phone, e) {
    const all = readLocal()
    const r = all.find((x) => x.id === id && x.phone === phone)
    if (!r) return false
    for (let m = e.start; m < e.end; m += 30) {
      if (all.some((x) => x.id !== id && x.day === e.day && x.start <= m && m < x.end)) throw new BookingError('FULL')
    }
    Object.assign(r, { day: e.day, start: e.start, end: e.end, name: e.name, orgType: e.orgType, org: e.org, purpose: e.purpose, hidden: e.hidden, party: e.party })
    localStorage.setItem(LS, JSON.stringify(all))
    return true
  },
}

export const api: Api = URL_ && KEY ? supabaseApi : localApi

// 이 브라우저에서 만든 예약 (내 예약 표시·취소용)
const MINE = 'pdr-room.mine'
export type Mine = { id: string; phone: string; name: string; org: string; orgType: string }
export const loadMine = (): Mine => {
  try { return JSON.parse(localStorage.getItem(MINE) ?? 'null') ?? { id: '', phone: '', name: '', org: '', orgType: 'direct' } } catch { return { id: '', phone: '', name: '', org: '', orgType: 'direct' } }
}
const MY_IDS = 'pdr-room.myIds'
export const loadMyIds = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem(MY_IDS) ?? '{}') } catch { return {} } }
export const saveMyId = (id: string, phone: string) => localStorage.setItem(MY_IDS, JSON.stringify({ ...loadMyIds(), [id]: phone }))
export const forgetMyId = (id: string) => { const m = loadMyIds(); delete m[id]; localStorage.setItem(MY_IDS, JSON.stringify(m)) }
export const saveProfile = (p: Omit<Mine, 'id'>) => localStorage.setItem(MINE, JSON.stringify({ id: '', ...p }))
