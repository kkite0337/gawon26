import { useEffect, useMemo, useState } from 'react'
import ConfirmDialog from '../components/ConfirmDialog'
import { supabase } from '../lib/supabase'

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토']
const KINDS = [
  { id: 'personal', label: '개인일정' },
  { id: 'together', label: '함께일정' },
  { id: 'expected', label: '예상일정' },
]
const MARKS = ['kkite', 'cjftn88', 'together', 'expected-kkite', 'expected-cjftn88']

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

function formatClock(value) {
  if (!value) return ''
  return String(value).slice(0, 5)
}

function formatRange(item) {
  const start = formatClock(item.start_time)
  const end = formatClock(item.end_time)
  return end ? `${start} ~ ${end}` : start
}

function createId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `personal-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function missingTable(message) {
  return /schema cache|does not exist|personal_events/i.test(message ?? '')
}

function kindOf(value) {
  return KINDS.find((item) => item.id === value)?.id ?? 'personal'
}

function markOf(item) {
  const kind = kindOf(item?.category)
  if (kind === 'together') return 'together'
  const author = item?.created_by === 'cjftn88' ? 'cjftn88' : item?.created_by === 'kkite' ? 'kkite' : ''
  if (!author) return ''
  return kind === 'expected' ? `expected-${author}` : author
}

function withKind(row) {
  return { ...row, category: kindOf(row?.category) }
}

function saveError(message) {
  if (/category/i.test(message ?? '')) return '분류를 저장하려면 SQL을 한 번 실행해야 합니다.'
  if (missingTable(message)) return '일정을 저장하려면 SQL을 한 번 실행해야 합니다.'
  return message
}

function EventLine({ item, onEdit, onDelete }) {
  return (
    <li className="agenda__item">
      <div className="agenda__line">
        <span className={`agenda__title personal-title personal-title--${markOf(item)}`}>
          {item.title}
        </span>
        <span className="agenda__line-end">
          {onEdit ? (
            <button type="button" className="text-action" onClick={() => onEdit(item)}>
              수정
            </button>
          ) : null}
          {onDelete ? (
            <button type="button" className="text-action" onClick={() => onDelete(item)}>
              삭제
            </button>
          ) : null}
          <span className="agenda__meta">{KINDS.find((kind) => kind.id === kindOf(item.category)).label}</span>
          <span className="agenda__meta">{formatRange(item)}</span>
        </span>
      </div>
      {item.detail ? <p className="agenda__detail">{item.detail}</p> : null}
    </li>
  )
}

export default function PersonalPage({ userId }) {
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
  const [pendingDelete, setPendingDelete] = useState(null)
  const [categoryReady, setCategoryReady] = useState(false)
  const [todos, setTodos] = useState([])
  const [todoText, setTodoText] = useState('')
  const [todoError, setTodoError] = useState('')
  const [todoBusy, setTodoBusy] = useState(false)

  const year = cursor.getFullYear()
  const month = cursor.getMonth()
  const monthKey = `${year}-${String(month + 1).padStart(2, '0')}`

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

  const monthGroups = useMemo(() => {
    const sorted = events
      .filter((item) => item.event_date.startsWith(monthKey))
      .slice()
      .sort(
        (left, right) =>
          left.event_date.localeCompare(right.event_date) ||
          formatClock(left.start_time).localeCompare(formatClock(right.start_time)) ||
          String(left.created_at ?? '').localeCompare(String(right.created_at ?? '')),
      )
    const groups = []
    for (const item of sorted) {
      const last = groups[groups.length - 1]
      if (!last || last.date !== item.event_date) groups.push({ date: item.event_date, items: [item] })
      else last.items.push(item)
    }
    return groups
  }, [events, monthKey])

  const selectedEvents = (selectedDate ? eventsByDate.get(selectedDate) ?? [] : [])
    .slice()
    .sort(
      (left, right) =>
        formatClock(left.start_time).localeCompare(formatClock(right.start_time)) ||
        String(left.created_at ?? '').localeCompare(String(right.created_at ?? '')),
    )

  useEffect(() => {
    if (!supabase) return undefined

    let active = true

    async function loadEvents() {
      let { data, error: loadError } = await supabase
        .from('personal_events')
        .select('id, event_date, category, title, start_time, end_time, detail, created_by, created_at')
        .order('event_date', { ascending: true })

      let categoryReadyNow = true
      if (loadError && /category/i.test(loadError.message ?? '')) {
        categoryReadyNow = false
        const fallback = await supabase
          .from('personal_events')
          .select('id, event_date, title, start_time, end_time, detail, created_by, created_at')
          .order('event_date', { ascending: true })
        data = fallback.data
        loadError = fallback.error
      }

      if (!active) return
      if (loadError) {
        if (!missingTable(loadError.message)) setError(loadError.message)
        return
      }
      setCategoryReady(categoryReadyNow)
      setEvents((data ?? []).map(withKind))
      setError('')
    }

    void loadEvents()

    const channel = supabase
      .channel('personal-events')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'personal_events' },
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

  useEffect(() => {
    if (!supabase) return undefined

    let active = true

    async function loadTodos() {
      const { data, error: loadError } = await supabase
        .from('schedule_todos')
        .select('id, body, done, created_by, created_at')
        .order('created_at', { ascending: true })

      if (!active) return
      if (loadError) {
        if (!/schema cache|does not exist|schedule_todos/i.test(loadError.message ?? '')) {
          setTodoError(loadError.message)
        }
        return
      }
      setTodos(data ?? [])
      setTodoError('')
    }

    void loadTodos()

    const channel = supabase
      .channel('schedule-todos')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'schedule_todos' },
        () => {
          void loadTodos()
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

  function openForm() {
    if (!selectedDate) {
      setError('날짜를 선택하세요.')
      return
    }
    setError('')
    setDraft({
      date: selectedDate,
      category: 'personal',
      title: '',
      start: '',
      end: '',
      detail: '',
    })
  }

  function openEdit(item) {
    if (!item || item.created_by !== userId) return
    setError('')
    setDraft({
      id: item.id,
      date: item.event_date,
      category: kindOf(item.category),
      title: item.title ?? '',
      start: formatClock(item.start_time),
      end: formatClock(item.end_time),
      detail: item.detail ?? '',
    })
  }

  function closeForm() {
    if (busy) return
    setDraft(null)
    setError('')
  }

  async function handleSubmit(event) {
    event.preventDefault()
    if (!draft || !supabase || busy) return
    const title = draft.title.trim()
    const detail = draft.detail.trim()
    const start = formatClock(draft.start)
    const end = formatClock(draft.end)
    if (!draft.date || !draft.category || !title || !start) return
    if (end && end <= start) {
      setError('끝시간은 시작시간보다 늦어야 합니다.')
      return
    }

    const category = kindOf(draft.category)
    if (!categoryReady && category !== 'personal') {
      setError('분류를 저장하려면 SQL을 한 번 실행해야 합니다.')
      return
    }
    const fields = {
      event_date: draft.date,
      title,
      start_time: start,
      end_time: end || null,
      detail,
    }
    if (categoryReady) fields.category = category
    setBusy(true)
    setError('')

    if (draft.id) {
      const { error: updateError } = await supabase
        .from('personal_events')
        .update(fields)
        .eq('id', draft.id)
        .eq('created_by', userId ?? '')
      setBusy(false)
      if (updateError) {
        setError(saveError(updateError.message))
        return
      }
      setEvents((current) =>
        current.map((item) =>
          item.id === draft.id && item.created_by === userId ? { ...item, ...fields } : item,
        ),
      )
      setSelectedDate(draft.date)
      setDraft(null)
      return
    }

    const row = {
      id: createId(),
      ...fields,
      created_by: userId ?? '',
      created_at: new Date().toISOString(),
    }
    const { error: insertError } = await supabase.from('personal_events').insert(row)
    setBusy(false)
    if (insertError) {
      setError(saveError(insertError.message))
      return
    }
    setEvents((current) => [...current, row])
    setSelectedDate(draft.date)
    setDraft(null)
  }

  function todoSaveError(message) {
    if (/schema cache|does not exist|schedule_todos/i.test(message ?? '')) {
      return 'todo를 저장하려면 SQL을 한 번 실행해야 합니다.'
    }
    return message
  }

  async function addTodo(event) {
    event.preventDefault()
    const body = todoText.trim()
    if (!body || !supabase || todoBusy) return
    const row = {
      id: createId(),
      body,
      done: false,
      created_by: userId ?? '',
      created_at: new Date().toISOString(),
    }
    setTodoBusy(true)
    setTodoError('')
    const { error: insertError } = await supabase.from('schedule_todos').insert(row)
    setTodoBusy(false)
    if (insertError) {
      setTodoError(todoSaveError(insertError.message))
      return
    }
    setTodos((current) => [...current, row])
    setTodoText('')
  }

  async function toggleTodo(item) {
    if (!supabase || todoBusy) return
    const done = !item.done
    setTodoBusy(true)
    const { error: updateError } = await supabase
      .from('schedule_todos')
      .update({ done })
      .eq('id', item.id)
    setTodoBusy(false)
    if (updateError) {
      setTodoError(todoSaveError(updateError.message))
      return
    }
    setTodos((current) => current.map((todo) => (todo.id === item.id ? { ...todo, done } : todo)))
  }

  async function deleteTodo(item) {
    if (!supabase || !item || item.created_by !== userId || todoBusy) return
    setTodoBusy(true)
    setTodoError('')
    const { error: deleteError } = await supabase
      .from('schedule_todos')
      .delete()
      .eq('id', item.id)
      .eq('created_by', userId)
    setTodoBusy(false)
    if (deleteError) {
      setTodoError(todoSaveError(deleteError.message))
      return
    }
    setTodos((current) => current.filter((todo) => todo.id !== item.id))
  }

  async function deleteEvent(item) {
    if (!supabase || !item || item.created_by !== userId || busy) return
    setBusy(true)
    setError('')
    const { error: deleteError } = await supabase
      .from('personal_events')
      .delete()
      .eq('id', item.id)
      .eq('created_by', userId)
    setBusy(false)
    setPendingDelete(null)
    if (deleteError) {
      setError(deleteError.message)
      return
    }
    setEvents((current) => current.filter((event) => event.id !== item.id))
  }

  return (
    <section className="workspace__panel calendar-page">
      <div className="calendar-page__head">
        <h2 className="page-title">일정 캘린더</h2>
        <button type="button" className="calendar-add" aria-label="일정 추가" onClick={openForm}>
          +
        </button>
      </div>
      {error && !draft ? <p className="form-error">{error}</p> : null}
      <div className="calendar__grid">
        <div className="calendar__main">
          <article className="panel-card month-cal personal-cal" aria-label="일정 캘린더">
            <div className="month-cal__head">
              <button type="button" className="month-cal__nav" aria-label="이전 달" onClick={() => shiftMonth(-1)}>
                {'<'}
              </button>
              <h3 className="month-cal__title">
                {year}년 {month + 1}월
              </h3>
              <button type="button" className="month-cal__nav" aria-label="다음 달" onClick={() => shiftMonth(1)}>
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
                const marks = MARKS.filter((id) => dayEvents.some((item) => markOf(item) === id))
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
                  weekday === 0 ? 'month-cal__num--sun' : '',
                  weekday === 6 ? 'month-cal__num--sat' : '',
                ]
                  .filter(Boolean)
                  .join(' ')

                if (day == null) return <div key={`${year}-${month}-${index}`} className={className} />

                return (
                  <button
                    key={`${year}-${month}-${index}`}
                    type="button"
                    className={className}
                    role="gridcell"
                    aria-current={isToday ? 'date' : undefined}
                    aria-pressed={selectedDate === dayKey}
                    onClick={() => {
                      setSelectedDate(dayKey)
                      setError((current) => (current === '날짜를 선택하세요.' ? '' : current))
                    }}
                  >
                    <span className={numClass}>{day}</span>
                    <span className="personal-cal__dots">
                      {marks.map((id) => (
                        <span key={id} className={`personal-cal__dot personal-cal__dot--${id}`} />
                      ))}
                    </span>
                  </button>
                )
              })}
            </div>
          </article>
          <section className="schedule-todo" aria-label="todo">
            <h3 className="schedule-todo__title">todo</h3>
            <form className="schedule-todo__form" onSubmit={addTodo}>
              <input
                aria-label="todo"
                value={todoText}
                onChange={(event) => setTodoText(event.target.value)}
              />
              <button type="submit" disabled={todoBusy}>
                추가
              </button>
            </form>
            {todoError ? <p className="form-error">{todoError}</p> : null}
            {todos.length > 0 ? (
              <ul className="schedule-todo__list">
                {todos.map((item) => (
                  <li
                    key={item.id}
                    className={
                      item.done
                        ? `schedule-todo__item schedule-todo__item--${item.created_by} is-done`
                        : `schedule-todo__item schedule-todo__item--${item.created_by}`
                    }
                  >
                    <label>
                      <input
                        type="checkbox"
                        checked={Boolean(item.done)}
                        onChange={() => {
                          void toggleTodo(item)
                        }}
                      />
                      <span>{item.body}</span>
                    </label>
                    {item.created_by === userId ? (
                      <button type="button" className="text-action" onClick={() => void deleteTodo(item)}>
                        삭제
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
        </div>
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
                {selectedEvents.length === 1 && selectedEvents[0].created_by === userId ? (
                  <div className="agenda__actions">
                    <button
                      type="button"
                      className="text-action"
                      onClick={() => openEdit(selectedEvents[0])}
                    >
                      수정
                    </button>
                    <button
                      type="button"
                      className="text-action"
                      onClick={() => setPendingDelete(selectedEvents[0])}
                    >
                      삭제
                    </button>
                  </div>
                ) : null}
              </div>
              {selectedEvents.length > 0 ? (
                <ul className="agenda__list">
                  {selectedEvents.map((item) => {
                    const mine = item.created_by === userId
                    const onLine = mine && selectedEvents.length > 1
                    return (
                      <EventLine
                        key={item.id}
                        item={item}
                        onEdit={onLine ? openEdit : null}
                        onDelete={onLine ? setPendingDelete : null}
                      />
                    )
                  })}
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
        open={Boolean(pendingDelete)}
        title="일정 삭제"
        message={
          pendingDelete
            ? `${formatDayLabel(pendingDelete.event_date)} ${pendingDelete.title} 일정을 삭제할까요?`
            : ''
        }
        confirmLabel="삭제"
        cancelLabel="취소"
        onConfirm={() => {
          void deleteEvent(pendingDelete)
        }}
        onCancel={() => {
          if (!busy) setPendingDelete(null)
        }}
      />

      {draft ? (
        <div className="dialog-backdrop" role="presentation" onClick={closeForm}>
          <div
            className="dialog dialog--form"
            role="dialog"
            aria-modal="true"
            aria-labelledby="personal-form-title"
            onClick={(event) => event.stopPropagation()}
          >
            <h3 id="personal-form-title" className="dialog__title">
              {draft.id ? '일정 수정' : '일정 추가'}
            </h3>
            <form className="event-form" onSubmit={handleSubmit}>
              <div className="field">
                <label htmlFor="personal-date">날짜</label>
                <input
                  id="personal-date"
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
                  {KINDS.map((item) => (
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
                        name="personal-category"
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
                <label htmlFor="personal-title">일정제목</label>
                <input
                  id="personal-title"
                  type="text"
                  required
                  value={draft.title}
                  onChange={(event) =>
                    setDraft((current) => ({ ...current, title: event.target.value }))
                  }
                />
              </div>
              <div className="field">
                <span id="personal-time-label">일정시간</span>
                <div className="time-range">
                  <input
                    id="personal-start"
                    type="time"
                    required
                    aria-label="시작시간"
                    value={draft.start}
                    onChange={(event) =>
                      setDraft((current) => ({ ...current, start: event.target.value }))
                    }
                  />
                  <span aria-hidden="true">~</span>
                  <input
                    id="personal-end"
                    type="time"
                    aria-label="끝시간"
                    value={draft.end}
                    onChange={(event) =>
                      setDraft((current) => ({ ...current, end: event.target.value }))
                    }
                  />
                </div>
              </div>
              <div className="field">
                <label htmlFor="personal-detail">상세</label>
                <textarea
                  id="personal-detail"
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
