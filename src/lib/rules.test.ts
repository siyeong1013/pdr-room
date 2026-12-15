import { describe, expect, it } from 'vitest'
import { CAPACITY, SLOT_STARTS, addDays, fmtTime, isPast, minSeats, nowKst, seatsLeft, type Reservation } from './rules'

const r = (start: number, end: number, party: number): Reservation => ({ id: 'x', day: '2026-12-15', start, end, name: 'a', org: 'b', party })

describe('rules', () => {
  it('10:00~19:00 중 11:00~15:00을 뺀 30분 칸 10개', () => {
    expect(SLOT_STARTS.map(fmtTime)).toEqual(['10:00', '10:30', '15:00', '15:30', '16:00', '16:30', '17:00', '17:30', '18:00', '18:30'])
  })
  it('남은 자리는 겹치는 예약의 인원 합을 뺀다', () => {
    const list = [r(18 * 60, 19 * 60, 4), r(18 * 60 + 30, 19 * 60, 3)]
    expect(seatsLeft(list, 18 * 60)).toBe(CAPACITY - 4)
    expect(seatsLeft(list, 18 * 60 + 30)).toBe(CAPACITY - 7)
    expect(minSeats(list, [18 * 60, 18 * 60 + 30])).toBe(3)
  })
  it('한국 시간 기준으로 지난 칸을 가른다', () => {
    const now = new Date('2026-12-15T09:10:00Z') // KST 18:10
    expect(nowKst(now)).toEqual({ day: '2026-12-15', min: 18 * 60 + 10 })
    expect(isPast('2026-12-15', 18 * 60, now)).toBe(true)
    expect(isPast('2026-12-15', 18 * 60 + 30, now)).toBe(false)
    expect(isPast('2026-12-14', 18 * 60 + 30, now)).toBe(true)
    expect(isPast('2026-12-16', 10 * 60, now)).toBe(false)
  })
  it('날짜 더하기', () => expect(addDays('2026-12-31', 1)).toBe('2027-01-01'))
})
