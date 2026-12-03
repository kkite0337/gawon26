import { useEffect, useMemo, useState } from 'react'
import ConfirmDialog from '../components/ConfirmDialog'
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

function formatDayLabel(value) {
  const [, monthText, dayText] = value.split('-')
  return `${Number(monthText)}월 ${Number(dayText)}일`
}

function categoryOf(id) {
  return CATEGORIES.find((item) => item.id === id)
}

function EventLine({ item, onEdit }) {
  const category = categoryOf(item.category)
  return (
    <li className="agenda__item">
      <div className="agenda__line">
        <span className={`agenda__title agenda__title--${item.category}`}>{item.title}</span>
        <span className="agenda__line-end">
          {onEdit ? (
            <button type="button" className="text-action" onClick={() => onEdit(item)}>
              수정
            </button>
          ) : null}
          {category ? <span className="agenda__meta">{category.label}</span> : null}
        </span>
      </div>
      {item.detail ? <p className="agenda__detail">{item.detail}</p> : null}
    </li>
  )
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
  const [sideMode, setSideMode] = useState('summary')
  const [selectedDate, setSelectedDate] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)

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

  const monthKey = `${year}-${String(month + 1).padStart(2, '0')}`

  const eventsByDate = useMemo(() => {
    const grouped = new Map()
    for (const item of events) {
      const list = grouped.get(item.event_date) ?? []
      list.push(item)
      grouped.set(item.event_date, list)
    }
    return grouped
  }, [events])

  const monthGroups = useMemo(() => {
    const sorted = events
      .filter((item) => item.event_date.startsWith(monthKey))
      .slice()
      .sort(
        (left, right) =>
          left.event_date.localeCompare(right.event_date) ||
          String(left.created_at ?? '').localeCompare(String(right.created_at ?? '')),
      )
    const groups = []
    for (const item of sorted) {
      const last = groups[groups.length - 1]
      if (!last || last.date !== item.event_date) {
        groups.push({ date: item.event_date, items: [item] })
      } else {
        last.items.push(item)
      }
    }
    return groups
  }, [events, monthKey])

  const selectedEvents = selectedDate ? eventsByDate.get(selectedDate) ?? [] : []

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
      id: '',
      date: toDateInput(date),
      category: '',
      title: '',
      detail: '',
    })
  }

  function openEdit(item) {
    setError('')
    setDraft({
      id: item.id,
      date: item.event_date,
      category: item.category,
      title: item.title,
      detail: item.detail ?? '',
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

    if (draft.id) {
      const { error: updateError } = await supabase
        .from('calendar_events')
        .update({
          event_date: draft.date,
          category: draft.category,
          title,
          detail,
        })
        .eq('id', draft.id)
      setBusy(false)
      if (updateError) {
        setError(friendlyError(updateError.message))
        return
      }
      setEvents((current) =>
        current.map((item) =>
          item.id === draft.id
            ? { ...item, event_date: draft.date, category: draft.category, title, detail }
            : item,
        ),
      )
      setSelectedDate(draft.date)
      setDraft(null)
      return
    }

    const row = {
      id: `e_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      event_date: draft.date,
      category: draft.category,
      title,
      detail,
      created_by: userId ?? '',
      created_at: new Date().toISOString(),
    }
    const { error: insertError } = await supabase.from('calendar_events').insert(row)
    setBusy(false)

    if (insertError) {
      setError(friendlyError(insertError.message))
      return
    }

    setEvents((current) => [...current, row])
    setDraft(null)
  }

  async function deleteSelected() {
    if (!supabase || !selectedDate || busy) return
    setBusy(true)
    setError('')
    const { error: deleteError } = await supabase
      .from('calendar_events')
      .delete()
      .eq('event_date', selectedDate)
    setBusy(false)
    setConfirmDelete(false)
    if (deleteError) {
      setError(friendlyError(deleteError.message))
      return
    }
    setEvents((current) => current.filter((item) => item.event_date !== selectedDate))
  }

  return (
    <section className="workspace__panel calendar-page">
      <div className="calendar-page__head">
        <h2 className="page-title">캘린더</h2>
        <button
          type="button"
          className="calendar-add"
          aria-label="일정 추가"
          onClick={() => openForm(today)}
        >
          +
        </button>
      </div>
      {error && !draft ? <p className="form-error">{error}</p> : null}
      <div className="calendar__grid">
        <article className="panel-card month-cal" aria-label="월별 캘린더">
          <div className="month-cal__head">
            <button
              type="button"
              className="month-cal__nav"
              aria-label="이전 달"
              onClick={() => shiftMonth(-1)}
            >
              {'<'}
            </button>
            <h3 className="month-cal__title">
              {year}년 {month + 1}월
            </h3>
            <button
              type="button"
              className="month-cal__nav"
              aria-label="다음 달"
              onClick={() => shiftMonth(1)}
            >
              {'>'}
            </button>
          </div>
          <div className="month-cal__weekdays">
            {WEEKDAYS.map((label, index) => (
              <span key={label} className={`month-cal__weekday month-cal__weekday--${index}`}>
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
              const tone = dayEvents[0]?.category ?? ''
              const weekday = date == null ? -1 : date.getDay()
              const className = [
                'month-cal__day',
                day == null ? 'month-cal__day--empty' : '',
                isToday ? 'month-cal__day--today' : '',
                selectedDate && selectedDate === dayKey ? 'month-cal__day--selected' : '',
              ]
                .filter(Boolean)
                .join(' ')
              const numClass = [
                'month-cal__num',
                tone ? `month-cal__num--${tone}` : '',
                !tone && weekday === 0 ? 'month-cal__num--sun' : '',
                !tone && weekday === 6 ? 'month-cal__num--sat' : '',
              ]
                .filter(Boolean)
                .join(' ')

              if (day == null) {
                return <div key={`${year}-${month}-${index}`} className={className} />
              }

              return (
                <button
                  key={`${year}-${month}-${index}`}
                  type="button"
                  className={className}
                  role="gridcell"
                  aria-current={isToday ? 'date' : undefined}
                  aria-pressed={selectedDate === dayKey}
                  onClick={() => setSelectedDate(dayKey)}
                >
                  <span className={numClass}>{day}</span>
                  {dayEvents.length > 0 ? (
                    <ul className="month-cal__events">
                      {dayEvents.map((item) => (
                        <li
                          key={item.id}
                          className={`month-cal__event month-cal__event--${item.category}`}
                        >
                          {item.title}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </button>
              )
            })}
          </div>
        </article>
        <aside className="panel-card calendar__side">
          <div className="calendar-tabs" role="tablist" aria-label="일정 보기">
            <button
              type="button"
              role="tab"
              aria-selected={sideMode === 'summary'}
              className={
                sideMode === 'summary'
                  ? 'calendar-tabs__item calendar-tabs__item--active'
                  : 'calendar-tabs__item'
              }
              onClick={() => setSideMode('summary')}
            >
              모아보기
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={sideMode === 'detail'}
              className={
                sideMode === 'detail'
                  ? 'calendar-tabs__item calendar-tabs__item--active'
                  : 'calendar-tabs__item'
              }
              onClick={() => setSideMode('detail')}
            >
              상세보기
            </button>
          </div>

          {sideMode === 'summary' ? (
            monthGroups.length > 0 ? (
              <div className="agenda">
                {monthGroups.map((group) => (
                  <section key={group.date}>
                    <h3 className="agenda__date">{formatDayLabel(group.date)}</h3>
                    <ul className="agenda__list">
                      {group.items.map((item) => (
                        <EventLine key={item.id} item={item} />
                      ))}
                    </ul>
                  </section>
                ))}
              </div>
            ) : (
              <p className="agenda__empty">이 달의 일정이 없습니다.</p>
            )
          ) : selectedDate ? (
            <div className="agenda">
              <div className="agenda__head">
                <h3 className="agenda__date">{formatDayLabel(selectedDate)}</h3>
                {selectedEvents.length > 0 ? (
                  <div className="agenda__actions">
                    {selectedEvents.length === 1 ? (
                      <button
                        type="button"
                        className="text-action"
                        onClick={() => openEdit(selectedEvents[0])}
                      >
                        수정
                      </button>
                    ) : null}
                    <button type="button" className="text-action" onClick={() => setConfirmDelete(true)}>
                      삭제
                    </button>
                  </div>
                ) : null}
              </div>
              {selectedEvents.length > 0 ? (
                <ul className="agenda__list">
                  {selectedEvents.map((item) => (
                    <EventLine
                      key={item.id}
                      item={item}
                      onEdit={selectedEvents.length > 1 ? openEdit : null}
                    />
                  ))}
                </ul>
              ) : (
                <p className="agenda__empty">일정이 없습니다.</p>
              )}
            </div>
          ) : (
            <p className="agenda__empty">날짜를 선택하세요.</p>
          )}
        </aside>
      </div>

      <ConfirmDialog
        open={confirmDelete}
        title="일정 삭제"
        message={selectedDate ? `${formatDayLabel(selectedDate)} 일정을 삭제할까요?` : ''}
        confirmLabel="삭제"
        cancelLabel="취소"
        onConfirm={() => {
          void deleteSelected()
        }}
        onCancel={() => {
          if (!busy) setConfirmDelete(false)
        }}
      />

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
              {draft.id ? '일정 수정' : '일정 추가'}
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
                  {busy ? '저장 중' : draft.id ? '저장' : '추가'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </section>
  )
}
