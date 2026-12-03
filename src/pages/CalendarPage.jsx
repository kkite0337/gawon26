import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토']

const CATEGORIES = [
  { id: 'home', label: '집' },
  { id: 'outing', label: '외출' },
  { id: 'travel', label: '여행' },
  { id: 'other', label: '기타' },
]

function isSameDay(left, right) {
  return (
    left.getFullYear() === right.getFullYear() &&
    left.getMonth() === right.getMonth() &&
    left.getDate() === right.getDate()
  )
}

function toDateInput(date) {
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

function friendlyError(message) {
  if (/schema cache|does not exist|calendar_events/i.test(message ?? '')) {
    return '일정을 저장하려면 SQL을 한 번 실행해야 합니다.'
  }
  return message
}

export default function CalendarPage({ userId }) {
  const today = useMemo(() => new Date(), [])
  const [cursor, setCursor] = useState(
    () => new Date(today.getFullYear(), today.getMonth(), 1),
  )
  const [events, setEvents] = useState([])
  const [draft, setDraft] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const year = cursor.getFullYear()
  const month = cursor.getMonth()

  const cells = useMemo(() => {
    const leading = new Date(year, month, 1).getDay()
    const count = new Date(year, month + 1, 0).getDate()
    const days = []
    for (let index = 0; index < leading; index += 1) days.push(null)
    for (let day = 1; day <= count; day += 1) days.push(day)
    while (days.length % 7 !== 0) days.push(null)
    return days
  }, [year, month])

  const eventsByDate = useMemo(() => {
    const grouped = new Map()
    for (const item of events) {
      const list = grouped.get(item.event_date) ?? []
      list.push(item)
      grouped.set(item.event_date, list)
    }
    return grouped
  }, [events])

  useEffect(() => {
    if (!supabase) return undefined

    let active = true

    async function loadEvents() {
      const { data, error: loadError } = await supabase
        .from('calendar_events')
        .select('id, event_date, category, title, detail, created_at')
        .order('created_at', { ascending: true })

      if (!active) return
      if (loadError) {
        if (!/schema cache|does not exist|calendar_events/i.test(loadError.message ?? '')) {
          setError(friendlyError(loadError.message))
        }
        return
      }
      setEvents(data ?? [])
      setError('')
    }

    void loadEvents()

    const channel = supabase
      .channel('calendar-events')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'calendar_events' },
        () => {
          void loadEvents()
        },
      )
      .subscribe()

    return () => {
      active = false
      void supabase.removeChannel(channel)
    }
  }, [])

  function shiftMonth(delta) {
    setCursor(new Date(year, month + delta, 1))
  }

  function openForm(date) {
    setError('')
    setDraft({
      date: toDateInput(date),
      category: '',
      title: '',
      detail: '',
    })
  }

  function closeForm() {
    if (busy) return
    setDraft(null)
  }

  async function handleSubmit(event) {
    event.preventDefault()
    if (!draft || !supabase) return

    const title = draft.title.trim()
    const detail = draft.detail.trim()
    if (!draft.date || !draft.category || !title) return

    setBusy(true)
    setError('')
    const { error: insertError } = await supabase.from('calendar_events').insert({
      id: `e_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      event_date: draft.date,
      category: draft.category,
      title,
      detail,
      created_by: userId ?? '',
    })
    setBusy(false)

    if (insertError) {
      setError(friendlyError(insertError.message))
      return
    }

    setDraft(null)
  }

  return (
    <section className="workspace__panel calendar-page">
      <h2 className="page-title">캘린더</h2>
      {error && !draft ? <p className="form-error">{error}</p> : null}
      <div className="calendar__grid">
        <article className="panel-card month-cal" aria-label="월별 캘린더">
          <div className="month-cal__head">
            <button type="button" className="text-action" onClick={() => shiftMonth(-1)}>
              이전
            </button>
            <h3 className="month-cal__title">
              {year}년 {month + 1}월
            </h3>
            <button type="button" className="text-action" onClick={() => shiftMonth(1)}>
              다음
            </button>
          </div>
          <div className="month-cal__weekdays">
            {WEEKDAYS.map((label) => (
              <span key={label} className="month-cal__weekday">
                {label}
              </span>
            ))}
          </div>
          <div className="month-cal__days" role="grid" aria-label={`${year}년 ${month + 1}월`}>
            {cells.map((day, index) => {
              const date = day == null ? null : new Date(year, month, day)
              const isToday = date != null && isSameDay(date, today)
              const dayKey = date == null ? '' : toDateInput(date)
              const dayEvents = eventsByDate.get(dayKey) ?? []
              const className = day == null
                ? 'month-cal__day month-cal__day--empty'
                : isToday
                  ? 'month-cal__day month-cal__day--today'
                  : 'month-cal__day'
              return (
                <div
                  key={`${year}-${month}-${index}`}
                  className={className}
                  role="gridcell"
                  aria-current={isToday ? 'date' : undefined}
                >
                  {day == null ? null : (
                    <>
                      <div className="month-cal__day-head">
                        <span className="month-cal__num">{day}</span>
                        <button
                          type="button"
                          className="month-cal__add"
                          aria-label={`${month + 1}월 ${day}일 일정 추가`}
                          onClick={() => openForm(date)}
                        >
                          +
                        </button>
                      </div>
                      {dayEvents.length > 0 ? (
                        <ul className="month-cal__events">
                          {dayEvents.map((item) => (
                            <li
                              key={item.id}
                              className={`month-cal__event month-cal__event--${item.category}`}
                              title={item.detail ? `${item.title}\n${item.detail}` : item.title}
                            >
                              {item.title}
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </>
                  )}
                </div>
              )
            })}
          </div>
        </article>
        <div className="calendar__side" />
      </div>

      {draft ? (
        <div className="dialog-backdrop" role="presentation" onClick={closeForm}>
          <div
            className="dialog dialog--form"
            role="dialog"
            aria-modal="true"
            aria-labelledby="event-form-title"
            onClick={(event) => event.stopPropagation()}
          >
            <h3 id="event-form-title" className="dialog__title">
              일정 추가
            </h3>
            <form className="event-form" onSubmit={handleSubmit}>
              <div className="field">
                <label htmlFor="event-date">날짜</label>
                <input
                  id="event-date"
                  type="date"
                  required
                  value={draft.date}
                  onChange={(event) =>
                    setDraft((current) => ({ ...current, date: event.target.value }))
                  }
                />
              </div>

              <fieldset className="field category-field">
                <legend>분류</legend>
                <div className="category-pick">
                  {CATEGORIES.map((item) => (
                    <label
                      key={item.id}
                      className={
                        draft.category === item.id
                          ? `category-pick__item category-pick__item--${item.id} is-selected`
                          : `category-pick__item category-pick__item--${item.id}`
                      }
                    >
                      <input
                        type="radio"
                        name="category"
                        value={item.id}
                        required
                        checked={draft.category === item.id}
                        onChange={() =>
                          setDraft((current) => ({ ...current, category: item.id }))
                        }
                      />
                      {item.label}
                    </label>
                  ))}
                </div>
              </fieldset>

              <div className="field">
                <label htmlFor="event-title">일정제목</label>
                <input
                  id="event-title"
                  type="text"
                  required
                  value={draft.title}
                  onChange={(event) =>
                    setDraft((current) => ({ ...current, title: event.target.value }))
                  }
                />
              </div>

              <div className="field">
                <label htmlFor="event-detail">상세</label>
                <textarea
                  id="event-detail"
                  value={draft.detail}
                  onChange={(event) =>
                    setDraft((current) => ({ ...current, detail: event.target.value }))
                  }
                />
              </div>

              {error ? <p className="form-error">{error}</p> : null}

              <div className="dialog__actions">
                <button type="button" className="dialog__btn" onClick={closeForm} disabled={busy}>
                  취소
                </button>
                <button type="submit" className="dialog__btn dialog__btn--primary" disabled={busy}>
                  {busy ? '추가 중' : '추가'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </section>
  )
}
