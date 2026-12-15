import { describe, expect, it } from 'vitest'
import { CAPACITY, fmtPhone, SLOT_STARTS, addDays, fmtTime, isPast, minSeats, nowKst, seatsLeft, type Reservation } from './rules'

const r = (start: number, end: number, party: number): Reservation => ({ id: 'x', day: '2026-12-15', start, end, name: 'a', org: 'b', party, purpose: '', hidden: false })

describe('rules', () => {
  it('10:00~19:00 중 11:00~15:00을 뺀 30분 칸 10개', () => {
    expect(SLOT_STARTS.map(fmtTime)).toEqual(['10:00', '10:30', '15:00', '15:30', '16:00', '16:30', '17:00', '17:30', '18:00', '18:30'])
  })
  it('예약이 하나라도 겹치면 인원과 상관없이 그 칸은 마감', () => {
    const list = [r(18 * 60, 18 * 60 + 30, 1)]
    expect(seatsLeft(list, 18 * 60)).toBe(0)
    expect(seatsLeft(list, 18 * 60 + 30)).toBe(CAPACITY)
    expect(minSeats(list, [18 * 60, 18 * 60 + 30])).toBe(0)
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
  it('전화번호를 지역번호에 맞게 맞춘다', () => {
    const f = fmtPhone
    expect(f('01012345678')).toBe('010-1234-5678')
    expect(f('0101234')).toBe('010-1234')
    expect(f('+821012345678')).toBe('010-1234-5678')
    expect(f('020000000')).toBe('02-000-0000')
    expect(f('0212345678')).toBe('02-1234-5678')
    expect(f('02')).toBe('02')
    expect(f('021')).toBe('02-1')
    expect(f('0311234567')).toBe('031-123-4567')
    expect(f('03112345678')).toBe('031-1234-5678')
    expect(f('0701234567')).toBe('070-123-4567')
    expect(f('15881234')).toBe('1588-1234')
    expect(f('')).toBe('')
  })
})
