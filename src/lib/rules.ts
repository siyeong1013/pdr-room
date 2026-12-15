// 예약 규칙. 서버(supabase/migrations)의 검사와 같은 값을 쓴다.
export const OPEN_MIN = 10 * 60
export const CLOSE_MIN = 19 * 60
export const BREAK_START = 11 * 60 // 직원식당 운영 시간: 예약 불가
export const BREAK_END = 15 * 60
export const STEP = 30
export const CAPACITY = 10
export const DAYS_AHEAD = 365 // 오늘 포함. 서버(supabase/migrations)의 `kst::date + 365` 와 같은 값

export const ORG_TYPES = [
  { value: 'direct', label: '직영' },
  { value: 'partner', label: '협력사' },
  { value: 'vendor', label: '파트너사' },
] as const
export type OrgType = (typeof ORG_TYPES)[number]['value']

export interface Reservation {
  id: string
  day: string // YYYY-MM-DD (KST)
  start: number // 분 단위, 하루 0시부터
  end: number
  name: string
  org: string
  party: number
  purpose: string // 비공개면 빈 문자열
  hidden: boolean // 사용 목적 비공개
}

export interface BookingInput {
  day: string
  start: number
  end: number
  name: string
  phone: string
  orgType: OrgType
  org: string
  purpose: string
  hidden: boolean
  party: number
}

/** 예약할 수 있는 30분 칸의 시작 시각들 (10:00, 10:30, 15:00 … 18:30) */
export const SLOT_STARTS: number[] = (() => {
  const out: number[] = []
  for (let m = OPEN_MIN; m < CLOSE_MIN; m += STEP) {
    if (m >= BREAK_START && m < BREAK_END) continue
    out.push(m)
  }
  return out
})()

export const fmtTime = (m: number) =>
  `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`

const KST = 'Asia/Seoul'

/** 지금의 한국 날짜와 자정 이후 분 */
export function nowKst(now = new Date()): { day: string; min: number } {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: KST, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(now).map((x) => [x.type, x.value]),
  )
  return { day: `${p.year}-${p.month}-${p.day}`, min: Number(p.hour) * 60 + Number(p.minute) }
}

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

export const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토']
export const weekdayOf = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay()

/** 이미 시작한 칸인가 (시작 시각이 지났으면 예약 불가) */
export function isPast(day: string, slotStart: number, now = new Date()): boolean {
  const n = nowKst(now)
  return day < n.day || (day === n.day && slotStart <= n.min)
}

/** 칸 하나의 남은 자리. 예약이 하나라도 있으면 인원과 상관없이 0 (룸 전체를 한 팀이 쓴다) */
export function seatsLeft(list: Reservation[], slotStart: number): number {
  return list.some((r) => r.start <= slotStart && slotStart < r.end) ? 0 : CAPACITY
}

/** 선택한 칸들 중 가장 적게 남은 자리 */
export function minSeats(list: Reservation[], starts: number[]): number {
  return starts.length ? Math.min(...starts.map((s) => seatsLeft(list, s))) : CAPACITY
}

/** 두 칸이 이어져 있나 (점심 시간대를 건너뛰면 이어진 것이 아니다) */
export const isAdjacent = (a: number, b: number) => b === a + STEP

/**
 * 숫자만 입력해도(또는 +82 로 붙여넣어도) 전화번호 모양으로 맞춘다.
 * 010 → 010-0000-0000 / 서울 02 → 02-000-0000, 02-0000-0000 / 그 밖의 지역·인터넷 번호 → 031-000-0000, 031-0000-0000
 */
export function fmtPhone(raw: string): string {
  const t = raw.trim()
  const all = (t.startsWith('+82') ? '0' + t.slice(3) : t).replace(/\D/g, '')
  if (all.startsWith('1')) { // 1588-0000 같은 대표번호
    const d = all.slice(0, 8)
    return d.length <= 4 ? d : `${d.slice(0, 4)}-${d.slice(4)}`
  }
  const d = all.slice(0, all.startsWith('02') ? 10 : 11)
  const head = d.startsWith('02') ? 2 : 3
  if (d.length <= head) return d
  const rest = d.slice(head)
  if (rest.length <= 3) return `${d.slice(0, head)}-${rest}`
  const mid = d.startsWith('010') || rest.length === 8 ? 4 : 3
  if (rest.length <= 4) return `${d.slice(0, head)}-${rest}`
  return `${d.slice(0, head)}-${rest.slice(0, mid)}-${rest.slice(mid)}`
}
