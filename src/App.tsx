import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { BookingError, api, forgetMyId, loadMine, loadMyIds, saveMyId, saveProfile } from './lib/api'
import {
  BREAK_END, BREAK_START, CAPACITY, DAYS_AHEAD, ORG_TYPES, SLOT_STARTS, STEP, WEEKDAYS,
  addDays, fmtTime, isAdjacent, isPast, minSeats, nowKst, seatsLeft, weekdayOf,
  type OrgType, type Reservation,
} from './lib/rules'

const mondayOf = (d: string) => addDays(d, -((weekdayOf(d) + 6) % 7))
const mdLabel = (d: string) => `${Number(d.slice(5, 7))}.${Number(d.slice(8))}`
const fullLabel = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}(${WEEKDAYS[weekdayOf(d)]})`
const digits = (s: string) => s.replace(/\D/g, '')
// 숫자만 입력해도(또는 붙여넣기 +82 10…) 010-0000-0000 모양으로 맞춘다. 010은 3-4-4, 그 밖의 옛 번호는 10자리면 3-3-4
const fmtPhone = (raw: string) => {
  const d = digits(raw.trim().startsWith('+82') ? '0' + raw.trim().slice(3) : raw).slice(0, 11)
  if (d.startsWith('010') || d.length === 11) {
    return [d.slice(0, 3), d.slice(3, 7), d.slice(7)].filter(Boolean).join('-')
  }
  return d.length <= 3 ? d : d.length < 10 ? `${d.slice(0, 3)}-${d.slice(3)}` : `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`
}

const ERR: Record<string, string> = {
  FULL: '그 사이에 자리가 찼어요. 다른 시간을 골라 주세요.',
  PAST: '이미 지난 시간이에요.',
  INVALID: '예약할 수 없는 시간이에요.',
  NETWORK: '연결에 문제가 있어요. 잠시 뒤 다시 해 주세요.',
}

export default function App() {
  const [tick, setTick] = useState(() => new Date())
  useEffect(() => { const t = setInterval(() => setTick(new Date()), 30_000); return () => clearInterval(t) }, [])
  const today = nowKst(tick).day
  const days = useMemo(() => Array.from({ length: DAYS_AHEAD }, (_, i) => addDays(today, i)), [today])

  const [day, setDay] = useState(today)
  const lastDay = days[days.length - 1]
  const [weekStart, setWeekStart] = useState(() => mondayOf(today)) // 월요일부터 일요일까지 한 주만 보여 준다
  const weekDays = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)), [weekStart])
  const canPrev = weekStart > mondayOf(today)
  const canNext = addDays(weekStart, 7) <= lastDay
  const moveWeek = (dir: -1 | 1) => {
    const next = addDays(weekStart, dir * 7)
    setWeekStart(next)
    // 옮긴 주에서 예약할 수 있는 첫 날(오늘이 있으면 오늘)로 맞춘다
    setDay(Array.from({ length: 7 }, (_, i) => addDays(next, i)).find((d) => d >= today && d <= lastDay) ?? today)
  }
  const [all, setAll] = useState<Reservation[]>([])
  const [loadErr, setLoadErr] = useState(false)
  const [sel, setSel] = useState<number[]>([])
  const [myIds, setMyIds] = useState(loadMyIds)

  const profile = useMemo(loadMine, [])
  const [name, setName] = useState(profile.name)
  const [phone, setPhone] = useState('')
  const [orgType, setOrgType] = useState<OrgType>((profile.orgType as OrgType) || 'direct')
  const [org, setOrg] = useState(profile.org)
  const [purpose, setPurpose] = useState('')
  const [partyStr, setPartyStr] = useState('1')
  const [partyTried, setPartyTried] = useState(false)
  const partyRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const refresh = useCallback(async () => {
    try {
      setAll(await api.list(days[0], days[days.length - 1]))
      setLoadErr(false)
    } catch { setLoadErr(true) }
  }, [days])
  useEffect(() => { void refresh(); const t = setInterval(refresh, 20_000); return () => clearInterval(t) }, [refresh])

  const dayList = useMemo(() => all.filter((r) => r.day === day), [all, day])
  const leftToday = SLOT_STARTS.filter((s) => !isPast(today, s, tick) && seatsLeft(all.filter((r) => r.day === today), s) > 0).length

  const slotState = (s: number) => {
    const past = isPast(day, s, tick)
    const left = seatsLeft(dayList, s)
    return { past, left, disabled: past || left <= 0 }
  }

  const pick = (s: number) => {
    setMsg(null)
    const { disabled } = slotState(s)
    if (disabled) return
    setSel((cur) => {
      if (cur.includes(s)) return cur.length === 1 || s === cur[0] || s === cur[cur.length - 1] ? cur.filter((x) => x !== s) : [s]
      if (cur.length && isAdjacent(cur[cur.length - 1], s)) return [...cur, s]
      if (cur.length && isAdjacent(s, cur[0])) return [s, ...cur]
      return [s]
    })
  }
  useEffect(() => { setSel([]); setMsg(null) }, [day])

  const maxParty = Math.max(1, Math.min(CAPACITY, minSeats(dayList, sel)))
  const party = Number(partyStr)
  // 넘게 입력해도 고치지 않고 그대로 두고, 아래에 빨간 경고를 보여 준다
  const partyError =
    party > CAPACITY ? `최대 수용 인원은 ${CAPACITY}명입니다.`
    : party > maxParty ? `선택한 시간대는 ${maxParty}명까지 예약할 수 있어요.`
    : partyTried && !(Number.isInteger(party) && party >= 1) ? '인원을 1명 이상 입력해 주세요.'
    : ''

  const start = sel[0]
  const end = sel.length ? sel[sel.length - 1] + STEP : 0
  const phoneOk = /^0\d{8,10}$/.test(digits(phone))
  const canSubmit = sel.length > 0 && name.trim() && phoneOk && org.trim() && !busy

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!canSubmit) return
    // 인원이 잘못됐으면 예약하지 않고, 인원 칸으로 돌아가 다시 입력하게 한다
    if (!(Number.isInteger(party) && party >= 1 && party <= maxParty)) {
      setPartyTried(true)
      partyRef.current?.focus(); partyRef.current?.select()
      return
    }
    setBusy(true); setMsg(null)
    try {
      const id = await api.book({ day, start, end, name: name.trim(), phone: digits(phone), orgType, org: org.trim(), purpose: purpose.trim(), party })
      saveMyId(id, digits(phone)); setMyIds(loadMyIds())
      saveProfile({ name: name.trim(), phone: '', org: org.trim(), orgType })
      setMsg({ ok: true, text: `예약이 확정됐어요 · ${fullLabel(day)} ${fmtTime(start)} – ${fmtTime(end)} · ${end - start}분` })
      setSel([]); setPurpose(''); setPartyTried(false)
    } catch (err) {
      setMsg({ ok: false, text: ERR[err instanceof BookingError ? err.code : 'NETWORK'] })
    } finally { setBusy(false); void refresh() }
  }

  const cancel = async (r: Reservation) => {
    if (!confirm(`${fmtTime(r.start)} – ${fmtTime(r.end)} 예약을 취소할까요?`)) return
    const ok = await api.cancel(r.id, myIds[r.id]).catch(() => false)
    if (ok) { forgetMyId(r.id); setMyIds(loadMyIds()); setMsg({ ok: true, text: '예약을 취소했어요.' }) }
    else setMsg({ ok: false, text: '취소하지 못했어요. 잠시 뒤 다시 해 주세요.' })
    void refresh()
  }

  // 이어진 예약을 한 줄로 보여 주기 위해, 칸마다 그 칸에서 시작하는 예약만 나열한다
  const startingAt = (s: number) => dayList.filter((r) => r.start === s)
  const coveredBy = (s: number) => dayList.filter((r) => r.start < s && s < r.end)
  const selectedLabel = sel.length ? `${fmtTime(start)} – ${fmtTime(end)} · ${end - start}분` : null

  return (
    <>
      <header className="hero">
        <div className="wrap hero-in">
          <div>
            <h1>PDR룸 예약</h1>
          </div>
          <dl className="stats">
            <div><dt>{leftToday}개</dt><dd>오늘 남은 시간대</dd></div>
            <div><dt>{CAPACITY}명</dt><dd>최대 수용 인원</dd></div>
            <div><dt>{STEP}분</dt><dd>예약 단위</dd></div>
          </dl>
        </div>
      </header>

      <main className="wrap">
        <div className="weekbar">
          <button className="arrow" onClick={() => moveWeek(-1)} disabled={!canPrev} aria-label="이전 주">‹</button>
          <nav className="days" aria-label="날짜">
            {weekDays.map((d) => {
              const wd = weekdayOf(d)
              const out = d < today || d > lastDay // 지났거나 아직 예약을 받지 않는 날
              const free = SLOT_STARTS.filter((s) => !isPast(d, s, tick) && seatsLeft(all.filter((r) => r.day === d), s) > 0).length
              return (
                <button key={d} disabled={out} className={`day${d === day ? ' on' : ''}${wd === 0 ? ' sun' : wd === 6 ? ' sat' : ''}`} onClick={() => setDay(d)} aria-pressed={d === day}>
                  <span className="wd">{d === today ? '오늘' : WEEKDAYS[wd]}</span>
                  <span className="dt">{mdLabel(d)}</span>
                  <span className="fr">{out ? '' : free === 0 ? '마감' : '예약 가능'}</span>
                </button>
              )
            })}
          </nav>
          <button className="arrow" onClick={() => moveWeek(1)} disabled={!canNext} aria-label="다음 주">›</button>
        </div>

        <div className="cols">
          <section>
            <div className="sec-head">
              <h2>{fullLabel(day)}</h2>
              <span className="hint">빈 시간을 누르고, 이어진 시간을 더 누르면 늘어나요</span>
            </div>
            {loadErr && <p className="warn">예약 현황을 불러오지 못했어요. 다시 시도 중이에요…</p>}
            <ul className="slots">
              {SLOT_STARTS.map((s) => {
                const { past, left, disabled } = slotState(s)
                const own = startingAt(s)
                const cont = coveredBy(s)
                const on = sel.includes(s)
                return (
                  <li key={s}>
                    {s === 15 * 60 && (
                      <div className="break">{fmtTime(BREAK_START)} – {fmtTime(BREAK_END)} · 직원식당 운영 시간이라 예약할 수 없어요</div>
                    )}
                    <div
                      className={`slot${past ? ' past' : ''}${on ? ' on' : ''}${left <= 0 ? ' full' : ''}${own.some((r) => myIds[r.id]) ? ' mine' : ''}`}
                      role="button" tabIndex={disabled ? -1 : 0} aria-disabled={disabled} aria-pressed={on}
                      onClick={() => pick(s)}
                      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(s) } }}
                    >
                      <span className="time">{fmtTime(s)} – {fmtTime(s + STEP)}</span>
                      <span className="info">
                        {past && <span className="muted">지난 시간</span>}
                        {!past && left === CAPACITY && !on && <span className="free">예약 가능</span>}
                        {!past && left < CAPACITY && left > 0 && <span className="free">예약 가능 · {left}명 남음</span>}
                        {!past && left <= 0 && <span className="muted">마감</span>}
                        {on && <span className="picked">선택됨</span>}
                        {[...own, ...cont].map((r) => (
                          <span key={r.id} className="who" onClick={(e) => e.stopPropagation()}>
                            {r.org} {r.name} · {r.party}명
                            {r.start < s ? <em className="cont">이어서</em> : null}
                            {myIds[r.id] && r.start === s && (
                              <>
                                <b className="badge">내 예약</b>
                                {!past && <button className="x" onClick={() => cancel(r)}>취소</button>}
                              </>
                            )}
                          </span>
                        ))}
                      </span>
                    </div>
                  </li>
                )
              })}
            </ul>
          </section>

          <aside className="panel">
            <h2>예약 신청</h2>
            {selectedLabel && <p className="sub"><b>{fullLabel(day)}</b> {selectedLabel}</p>}
            <form onSubmit={submit}>
              <div className="row2">
                <label>이름<input value={name} onChange={(e) => setName(e.target.value)} maxLength={30} autoComplete="name" required /></label>
                <label>인원 (최대 {maxParty}명)
                  <input ref={partyRef} type="number" inputMode="numeric" value={partyStr} aria-invalid={partyError !== ''} aria-describedby="party-err"
                    onChange={(e) => { setPartyStr(e.target.value); setMsg(null) }} />
                </label>
              </div>
              <p id="party-err" className="field-err" role="alert" hidden={partyError === ''}>{partyError}</p>
              <label>연락처
                <input type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(fmtPhone(e.target.value))} autoComplete="tel" required aria-invalid={phone !== '' && !phoneOk} />
                <small>취소할 때 같은 번호가 필요해요. 다른 사람에게는 보이지 않아요.</small>
              </label>
              <label>소속 구분
                <select value={orgType} onChange={(e) => setOrgType(e.target.value as OrgType)}>
                  {ORG_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                </select>
              </label>
              <label>부서 · 브랜드 · 업체명<input value={org} onChange={(e) => setOrg(e.target.value)} maxLength={40} required /></label>
              <label>사용 목적<textarea rows={3} maxLength={200} placeholder="예: 팀 회의, 협력사 미팅" value={purpose} onChange={(e) => setPurpose(e.target.value)} /></label>
              <button className="submit" disabled={!canSubmit}>{busy ? '예약 중…' : '예약 확정하기'}</button>
              {msg && <p className={`msg ${msg.ok ? 'ok' : 'bad'}`} role="status">{msg.text}</p>}
            </form>
            {api.mode === 'local' && <p className="demo">데모 모드: 예약이 이 브라우저에만 저장돼요.</p>}
          </aside>
        </div>
      </main>
    </>
  )
}
