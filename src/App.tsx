import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { BookingError, api, type Editable, forgetMyId, loadMine, loadMyIds, saveMyId, saveProfile } from './lib/api'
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
  FULL: '그 사이에 예약이 찼습니다. 다른 시간을 선택해 주세요.',
  PAST: '이미 지난 시간입니다.',
  INVALID: '예약할 수 없는 시간입니다.',
  NETWORK: '연결에 문제가 있습니다. 잠시 후 다시 시도해 주세요.',
}

export default function App() {
  const [tick, setTick] = useState(() => new Date())
  useEffect(() => { const t = setInterval(() => setTick(new Date()), 30_000); return () => clearInterval(t) }, [])
  const today = nowKst(tick).day
  const days = useMemo(() => Array.from({ length: DAYS_AHEAD }, (_, i) => addDays(today, i)), [today])

  const lastDay = days[days.length - 1]
  // 새로고침해도 보던 날짜를 유지한다 (주소 끝의 #YYYY-MM-DD)
  const [day, setDay] = useState(() => {
    const h = window.location.hash.slice(1)
    return /^\d{4}-\d{2}-\d{2}$/.test(h) && h >= today && h <= lastDay ? h : today
  })
  useEffect(() => { window.history.replaceState(null, '', `#${day}`) }, [day])
  const [weekStart, setWeekStart] = useState(() => mondayOf(day)) // 월요일부터 일요일까지 한 주만 보여 준다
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
  const [hidden, setHidden] = useState(false)
  const [partyStr, setPartyStr] = useState('1')
  const [capHit, setCapHit] = useState(false) // 10명에서 +를 더 눌렀을 때
  const [partyTried, setPartyTried] = useState(false)
  const partyRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null) // 예약 폼 아래의 오류
  const [toast, setToast] = useState('')
  const [askCancel, setAskCancel] = useState<Reservation | null>(null)
  const [cancelling, setCancelling] = useState(false)
  // 내 예약 수정
  const [editing, setEditing] = useState<Reservation | null>(null)
  const [edit, setEdit] = useState<Editable | null>(null)
  const busyAt = (d: string, m: number) => all.some((r) => r.id !== editing?.id && r.day === d && r.start <= m && m < r.end)
  const [editPartyStr, setEditPartyStr] = useState('1')
  const [editMsg, setEditMsg] = useState('')
  const [editBusy, setEditBusy] = useState(false)
  const [done, setDone] = useState<{ day: string; start: number; end: number; party: number; name: string; org: string } | null>(null)
  const formRef = useRef<HTMLElement>(null)
  const okRef = useRef<HTMLButtonElement>(null)
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(''), 3000); return () => clearTimeout(t) }, [toast])
  useEffect(() => { if (done) okRef.current?.focus() }, [done])
  useEffect(() => {
    if (!done && !askCancel && !editing) return
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { setDone(null); if (!cancelling) setAskCancel(null); closeEdit() } }
    window.addEventListener('keydown', esc); return () => window.removeEventListener('keydown', esc)
  }, [done, askCancel, cancelling, editing, editBusy])

  const refresh = useCallback(async () => {
    try {
      setAll(await api.list(days[0], days[days.length - 1]))
      setLoadErr(false)
    } catch { setLoadErr(true) }
  }, [days])
  useEffect(() => { void refresh(); const t = setInterval(refresh, 20_000); return () => clearInterval(t) }, [refresh])

  const dayList = useMemo(() => all.filter((r) => r.day === day), [all, day])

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
    party > CAPACITY || capHit ? `최대 수용 인원은 ${CAPACITY}명입니다.`
    : party > maxParty ? `선택한 시간대는 ${maxParty}명까지 예약할 수 있습니다.`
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
      const id = await api.book({ day, start, end, name: name.trim(), phone: digits(phone), orgType, org: org.trim(), purpose: purpose.trim(), hidden, party })
      saveMyId(id, digits(phone)); setMyIds(loadMyIds())
      saveProfile({ name: name.trim(), phone: '', org: org.trim(), orgType })
      setDone({ day, start, end, party, name: name.trim(), org: org.trim() })
      setSel([]); setPurpose(''); setHidden(false); setPartyTried(false)
    } catch (err) {
      setMsg({ ok: false, text: ERR[err instanceof BookingError ? err.code : 'NETWORK'] })
    } finally { setBusy(false); void refresh() }
  }

  const cancel = async (r: Reservation) => {
    setCancelling(true)
    const ok = await api.cancel(r.id, myIds[r.id]).catch(() => false)
    if (ok) { forgetMyId(r.id); setMyIds(loadMyIds()); setToast('예약을 취소했습니다.') }
    else setToast('취소하지 못했습니다. 잠시 후 다시 시도해 주세요.')
    setCancelling(false); setAskCancel(null)
    void refresh()
  }

  const openEdit = async (r: Reservation) => {
    setEditing(r); setEdit(null); setEditMsg('')
    const d = await api.getMine(r.id, myIds[r.id]).catch(() => null)
    if (!d) { setEditing(null); setToast('예약 정보를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.'); return }
    setEdit({ ...d, day: r.day, start: r.start, end: r.end }); setEditPartyStr(String(d.party))
  }
  const closeEdit = () => { if (!editBusy) { setEditing(null); setEdit(null) } }
  const editParty = Number(editPartyStr)
  const editPartyErr = editParty > CAPACITY ? `최대 수용 인원은 ${CAPACITY}명입니다.` : !(Number.isInteger(editParty) && editParty >= 1) ? '인원을 1명 이상 입력해 주세요.' : ''
  const saveEdit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editing || !edit) return
    if (editPartyErr) { setEditMsg(editPartyErr); return }
    setEditBusy(true); setEditMsg('')
    const body: Editable = { ...edit, name: edit.name.trim(), org: edit.org.trim(), purpose: edit.purpose.trim(), party: editParty }
    let ok = false
    try { ok = await api.update(editing.id, myIds[editing.id], body) }
    catch (err) { setEditMsg(ERR[err instanceof BookingError ? err.code : 'NETWORK']); setEditBusy(false); void refresh(); return }
    setEditBusy(false)
    if (ok) { setEditing(null); setEdit(null); setToast('예약 내용을 수정했습니다.'); void refresh() }
    else setEditMsg('수정하지 못했습니다. 잠시 후 다시 시도해 주세요.')
  }

  const morning = SLOT_STARTS.filter((x) => x < BREAK_START)
  const afternoon = SLOT_STARTS.filter((x) => x >= BREAK_END)
  const selectedLabel = sel.length ? `${fmtTime(start)} – ${fmtTime(end)} · ${end - start}분` : null
  const todayRes = [...dayList].sort((a, b) => a.start - b.start)
  const goForm = () => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })

  const chip = (s: number) => {
    const { past, left, disabled } = slotState(s)
    const on = sel.includes(s)
    const used = CAPACITY - left
    const joinL = on && sel.includes(s - STEP)
    const joinR = on && sel.includes(s + STEP)
    return (
      <button
        key={s} type="button" disabled={disabled} aria-pressed={on}
        className={`chip${on ? ' on' : ''}${joinL ? ' jl' : ''}${joinR ? ' jr' : ''}${past ? ' past' : ''}${left <= 0 ? ' full' : ''}`}
        onClick={() => pick(s)}
      >
        <span className="t">{fmtTime(s)}<small> – {fmtTime(s + STEP)}</small></span>
        <span className="st">
          {past ? '예약 불가' : left <= 0 ? '예약됨' : on ? '선택됨' : '예약 가능'}
        </span>
        {!past && <span className="bar" role="img" aria-label={used ? '예약됨' : '비어 있음'}><i style={{ width: `${(used / CAPACITY) * 100}%` }} /></span>}
      </button>
    )
  }

  return (
    <>
      <header className="hero">
        <div className="wrap hero-in">
          <h1>PDR룸 예약</h1>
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
                  <span className={`fr${!out && free === 0 ? " closed" : ""}`}>{out ? '' : free === 0 ? '마감' : '예약 가능'}</span>
                </button>
              )
            })}
          </nav>
          <button className="arrow" onClick={() => moveWeek(1)} disabled={!canNext} aria-label="다음 주">›</button>
        </div>

        <div className="cols">
          <section className="left">
            <div className="sec-head">
              <h2>{fullLabel(day)}</h2>
            </div>
            {loadErr && <p className="warn">예약 현황을 불러오지 못했습니다. 다시 시도 중입니다…</p>}

            <div className="chips">{morning.map(chip)}</div>
            <div className="break">{fmtTime(BREAK_START)} – {fmtTime(BREAK_END)} · 직원식당 운영 시간 (예약 불가)</div>
            <div className="chips">{afternoon.map(chip)}</div>

            <h3 className="list-title">예약 현황 <span>{todayRes.length}건</span></h3>
            {todayRes.length === 0 ? (
              <p className="empty">예약 내역이 없습니다.</p>
            ) : (
              <ul className="res">
                {todayRes.map((r) => (
                  <li key={r.id} className={myIds[r.id] ? 'mine' : ''}>
                    <span className="rt">{fmtTime(r.start)} – {fmtTime(r.end)}</span>
                    <span className="rw">[{r.org}] {r.name} · {r.party}명{r.hidden ? ' - 바쁨' : r.purpose ? ` - ${r.purpose}` : ''}</span>
                    {myIds[r.id] && <b className="badge">내 예약</b>}
                    {myIds[r.id] && !isPast(r.day, r.start, tick) && <><button className="x" onClick={() => openEdit(r)}>수정</button><button className="x" onClick={() => setAskCancel(r)}>취소</button></>}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <aside className="panel" ref={formRef}>
            <h2>예약 신청</h2>
            {selectedLabel && (
              <div className="sum">
                <div><small>{fullLabel(day)}</small><strong>{fmtTime(start)} – {fmtTime(end)}</strong></div>
                <em>{end - start}분</em>
              </div>
            )}
            <form onSubmit={submit}>
              <div className="row2">
                <label>이름<input value={name} onChange={(e) => setName(e.target.value)} maxLength={30} autoComplete="name" required /></label>
                <div className="field">
                  <label htmlFor="party">인원 (최대 {maxParty}명)</label>
                  <div className={`stepper${partyError ? ' bad' : ''}`}>
                    <button type="button" aria-label="인원 줄이기" onClick={() => { setPartyStr(String(Math.max(1, (Number.isInteger(party) ? party : 1) - 1))); setCapHit(false); setMsg(null) }}>−</button>
                    <input id="party" ref={partyRef} type="number" inputMode="numeric" value={partyStr} aria-invalid={partyError !== ''} aria-describedby="party-err"
                      onChange={(e) => { setPartyStr(e.target.value); setCapHit(false); setMsg(null) }} />
                    <button type="button" aria-label="인원 늘리기" onClick={() => { const cur = Number.isInteger(party) ? party : 0; setCapHit(cur >= CAPACITY); setPartyStr(String(Math.min(CAPACITY, cur + 1))); setMsg(null) }}>+</button>
                  </div>
                </div>
              </div>
              <p id="party-err" className="field-err" role="alert" hidden={partyError === ''}>{partyError}</p>
              <label>연락처
                <input type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(fmtPhone(e.target.value))} autoComplete="tel" required aria-invalid={phone !== '' && !phoneOk} />
                <small>취소할 때 같은 번호가 필요합니다. 다른 사람에게는 보이지 않습니다.</small>
              </label>
              <div className="row2 org-row">
                <label>소속 구분
                  <select value={orgType} onChange={(e) => setOrgType(e.target.value as OrgType)}>
                    {ORG_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                  </select>
                </label>
                <label>부서 · 브랜드 · 업체명<input value={org} onChange={(e) => setOrg(e.target.value)} maxLength={40} required /></label>
              </div>
              <div className="field"><div className="lbl-row"><label htmlFor="purpose">사용 목적</label><label className="chk"><input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} />비공개</label></div><textarea id="purpose" rows={2} maxLength={200} placeholder="예: 팀 회의, 협력사 미팅" value={purpose} onChange={(e) => setPurpose(e.target.value)} />{hidden && <small className="hint2">다른 사람에게는 &lsquo;바쁨&rsquo;으로만 표시됩니다.</small>}</div>
              <button className="submit" disabled={!canSubmit}>{busy ? '예약 중…' : '예약 확정하기'}</button>
              {msg && <p className={`msg ${msg.ok ? 'ok' : 'bad'}`} role="status">{msg.text}</p>}
            </form>
            {api.mode === 'local' && <p className="demo">데모 모드: 예약이 이 브라우저에만 저장됩니다.</p>}
          </aside>
        </div>
      </main>

      {selectedLabel && (
        <div className="dock">
          <div><b>{fullLabel(day)}</b> {selectedLabel}</div>
          <button type="button" onClick={goForm}>정보 입력하기</button>
        </div>
      )}

      {toast && <div className="toast" role="status">{toast}</div>}

      {editing && (
        <div className="overlay" onClick={closeEdit}>
          <div className="dialog edit-dlg" role="dialog" aria-modal="true" aria-labelledby="edit-title" onClick={(e) => e.stopPropagation()}>
            <h2 id="edit-title">예약 내용 수정</h2>
            <p className="edit-when">{fullLabel(editing.day)} · {fmtTime(editing.start)} – {fmtTime(editing.end)}</p>
            {!edit ? <p className="note">불러오는 중…</p> : (
              <form onSubmit={saveEdit}>
                <div className="row3">
                  <label>날짜
                    <select value={edit.day} onChange={(e) => {
                      const d = e.target.value
                      const first = SLOT_STARTS.find((m) => !isPast(d, m, tick) && !busyAt(d, m))
                      setEdit(first === undefined ? { ...edit, day: d } : { ...edit, day: d, start: first, end: first + STEP }); setEditMsg('')
                    }}>
                      {days.map((d) => <option key={d} value={d}>{fullLabel(d)}</option>)}
                    </select>
                  </label>
                  <label>시작
                    <select value={edit.start} onChange={(e) => { const st = Number(e.target.value); setEdit({ ...edit, start: st, end: st + STEP }); setEditMsg('') }}>
                      {!SLOT_STARTS.includes(edit.start) && <option value={edit.start}>{fmtTime(edit.start)}</option>}
                      {SLOT_STARTS.map((m) => {
                        const off = isPast(edit.day, m, tick) || busyAt(edit.day, m)
                        return <option key={m} value={m} disabled={off && m !== edit.start}>{fmtTime(m)}{isPast(edit.day, m, tick) ? ' (지남)' : busyAt(edit.day, m) ? ' (예약됨)' : ''}</option>
                      })}
                    </select>
                  </label>
                  <label>종료
                    <select value={edit.end} onChange={(e) => { setEdit({ ...edit, end: Number(e.target.value) }); setEditMsg('') }}>
                      {(() => {
                        const ends: number[] = []
                        for (let m = edit.start; SLOT_STARTS.includes(m) && !busyAt(edit.day, m); m += STEP) ends.push(m + STEP)
                        if (!ends.includes(edit.end)) ends.unshift(edit.end)
                        return ends.map((m) => <option key={m} value={m}>{fmtTime(m)}</option>)
                      })()}
                    </select>
                  </label>
                </div>
                <div className="row2">
                  <label>이름<input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} maxLength={30} required /></label>
                  <div className="field">
                    <label htmlFor="edit-party">인원 (최대 {CAPACITY}명)</label>
                    <input id="edit-party" type="number" inputMode="numeric" value={editPartyStr} aria-invalid={editPartyErr !== ''} onChange={(e) => { setEditPartyStr(e.target.value); setEditMsg('') }} />
                  </div>
                </div>
                {editPartyErr && <p className="field-err" role="alert">{editPartyErr}</p>}
                <div className="row2">
                  <label>소속 구분
                    <select value={edit.orgType} onChange={(e) => setEdit({ ...edit, orgType: e.target.value as OrgType })}>
                      {ORG_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                    </select>
                  </label>
                  <label>부서 · 브랜드 · 업체명<input value={edit.org} onChange={(e) => setEdit({ ...edit, org: e.target.value })} maxLength={40} required /></label>
                </div>
                <div className="field">
                  <div className="lbl-row"><label htmlFor="edit-purpose">사용 목적</label><label className="chk"><input type="checkbox" checked={edit.hidden} onChange={(e) => setEdit({ ...edit, hidden: e.target.checked })} />비공개</label></div>
                  <textarea id="edit-purpose" rows={2} maxLength={200} value={edit.purpose} onChange={(e) => setEdit({ ...edit, purpose: e.target.value })} />
                </div>
                <p className="note">날짜·시간을 바꾸면 다른 예약과 겹치지 않는 경우에만 저장됩니다.</p>
                {editMsg && !editPartyErr && <p className="msg bad" role="status">{editMsg}</p>}
                <div className="btns">
                  <button type="button" className="ghost" disabled={editBusy} onClick={closeEdit}>닫기</button>
                  <button type="submit" className="save" disabled={editBusy || !edit.name.trim() || !edit.org.trim()}>{editBusy ? '저장 중…' : '저장'}</button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {askCancel && (
        <div className="overlay" onClick={() => !cancelling && setAskCancel(null)}>
          <div className="dialog cancel-dlg" role="alertdialog" aria-modal="true" aria-labelledby="cancel-title" aria-describedby="cancel-desc" onClick={(e) => e.stopPropagation()}>
            <h2 id="cancel-title">예약을 취소하시겠습니까?</h2>
            <dl>
              <div><dt>날짜</dt><dd>{fullLabel(askCancel.day)}</dd></div>
              <div><dt>시간</dt><dd>{fmtTime(askCancel.start)} – {fmtTime(askCancel.end)}</dd></div>
            </dl>
            <p id="cancel-desc" className="warn-note">취소된 내역은 복구할 수 없습니다.</p>
            <div className="btns">
              <button type="button" className="ghost" autoFocus disabled={cancelling} onClick={() => setAskCancel(null)}>돌아가기</button>
              <button type="button" className="danger" disabled={cancelling} onClick={() => cancel(askCancel)}>{cancelling ? '취소 중…' : '예약 취소'}</button>
            </div>
          </div>
        </div>
      )}

      {done && (
        <div className="overlay" onClick={() => setDone(null)}>
          <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="done-title" onClick={(e) => e.stopPropagation()}>
            <div className="check" aria-hidden="true">✓</div>
            <h2 id="done-title">예약이 확정되었습니다</h2>
            <dl>
              <div><dt>날짜</dt><dd>{fullLabel(done.day)}</dd></div>
              <div><dt>시간</dt><dd>{fmtTime(done.start)} – {fmtTime(done.end)} · {done.end - done.start}분</dd></div>
              <div><dt>인원</dt><dd>{done.party}명</dd></div>
              <div><dt>예약자</dt><dd>{done.org} {done.name}</dd></div>
            </dl>
            <p className="note">취소는 이 화면의 &lsquo;예약 현황&rsquo;에서 할 수 있습니다.</p>
            <button ref={okRef} className="submit" onClick={() => setDone(null)}>확인</button>
          </div>
        </div>
      )}
    </>
  )
}
