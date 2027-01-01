import { useEffect, useMemo, useRef, useState } from 'react'
import ConfirmDialog from '../components/ConfirmDialog'
import { BOARD_ROLES } from '../data/catalog'
import { supabase } from '../lib/supabase'

const MAX_LENGTH = 100
const WEEKDAYS = ['월', '화', '수', '목', '금', '토', '일']

function seoulToday() {
  const now = new Date()
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now)
  const read = (type) => parts.find((part) => part.type === type)?.value ?? ''
  const iso = `${read('year')}-${read('month')}-${read('day')}`
  const label = new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    weekday: 'long',
  }).format(now)
  return { iso, label }
}

function addDays(isoDate, days) {
  const [year, month, day] = isoDate.split('-').map(Number)
  const next = new Date(Date.UTC(year, month - 1, day + days))
  const y = next.getUTCFullYear()
  const m = String(next.getUTCMonth() + 1).padStart(2, '0')
  const d = String(next.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function weekDays(isoDate) {
  const [year, month, day] = isoDate.split('-').map(Number)
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay()
  const mondayOffset = weekday === 0 ? -6 : 1 - weekday
  return WEEKDAYS.map((label, index) => {
    const iso = addDays(isoDate, mondayOffset + index)
    return {
      iso,
      label,
      day: Number(iso.slice(8)),
    }
  })
}

function fitTextarea(node) {
  if (!node) return
  node.style.height = 'auto'
  node.style.height = `${node.scrollHeight}px`
}

function makeHabitId() {
  return `h_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
}

function checkKey(itemId, date) {
  return `${itemId}|${date}`
}

export default function HabitPage({ boardKey, userId }) {
  const roles = BOARD_ROLES[boardKey]
  const canWrite = userId === roles.verifierId
  const writerLabel = roles.verifierName === '가연' ? '가연이' : '원규가'
  const today = useRef(seoulToday()).current
  const days = useMemo(() => weekDays(today.iso), [today.iso])
  const [content, setContent] = useState('')
  const [error, setError] = useState('')
  const [items, setItems] = useState([])
  const [savedItems, setSavedItems] = useState([])
  const [checks, setChecks] = useState(() => new Set())
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [dialog, setDialog] = useState(null)
  const [requestStatus, setRequestStatus] = useState(null)
  const [starPrompt, setStarPrompt] = useState(false)
  const [checklistReady, setChecklistReady] = useState(false)
  const [requestReady, setRequestReady] = useState(false)
  const boxRef = useRef(null)
  const saveTimer = useRef(null)
  const contentRef = useRef('')
  const editingRef = useRef(false)
  const wasCompleteRef = useRef(false)

  const targetCount = savedItems.length
  const achievedCount = savedItems.filter((item) => checks.has(checkKey(item.id, today.iso))).length
  const allDone = targetCount > 0 && achievedCount === targetCount
  const rateLabel = `${String(achievedCount).padStart(2, '0')}/${String(targetCount).padStart(2, '0')}`

  useEffect(() => {
    contentRef.current = content
    fitTextarea(boxRef.current)
  }, [content])

  useEffect(() => {
    editingRef.current = editing
  }, [editing])

  useEffect(() => {
    if (!supabase) return undefined

    let active = true

    function adopt(row) {
      if (!row) return
      if (row.note_date && row.note_date !== today.iso) return
      const next = typeof row.content === 'string' ? row.content.slice(0, MAX_LENGTH) : ''
      if (next === contentRef.current) return
      contentRef.current = next
      setContent(next)
    }

    async function loadNote() {
      const { data, error: loadError } = await supabase
        .from('habit_notes')
        .select('content, note_date')
        .eq('board', boardKey)
        .eq('note_date', today.iso)
        .maybeSingle()
      if (!active) return
      if (loadError) {
        setError(loadError.message)
        return
      }
      adopt(data ?? { content: '', note_date: today.iso })
    }

    async function loadChecklist() {
      const [itemRes, checkRes] = await Promise.all([
        supabase
          .from('habit_items')
          .select('id, name, sort_order')
          .eq('board', boardKey)
          .order('sort_order', { ascending: true }),
        supabase
          .from('habit_checks')
          .select('item_id, check_date')
          .eq('board', boardKey)
          .in(
            'check_date',
            days.map((day) => day.iso),
          ),
      ])
      if (!active) return
      if (itemRes.error || checkRes.error) {
        setError(itemRes.error?.message || checkRes.error?.message || '습관 목록을 불러오지 못했습니다.')
        return
      }
      const nextItems = (itemRes.data ?? []).map((item) => ({
        id: item.id,
        name: item.name,
      }))
      setSavedItems(nextItems)
      if (!editingRef.current) setItems(nextItems)
      setChecks(new Set((checkRes.data ?? []).map((row) => checkKey(row.item_id, row.check_date))))
      setChecklistReady(true)
    }

    async function loadRequest() {
      const { data, error: requestError } = await supabase
        .from('habit_star_requests')
        .select('status')
        .eq('board', boardKey)
        .eq('request_date', today.iso)
        .maybeSingle()
      if (!active) return
      if (requestError) {
        setError(requestError.message)
        setRequestStatus(null)
        setRequestReady(true)
        return
      }
      setRequestStatus(data?.status ?? null)
      setRequestReady(true)
    }

    void loadNote()
    void loadChecklist()
    void loadRequest()

    const channel = supabase
      .channel(`habit-${boardKey}-${today.iso}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'habit_notes',
          filter: `board=eq.${boardKey}`,
        },
        (payload) => {
          if (payload.new?.note_date !== today.iso) return
          adopt(payload.new)
        },
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'habit_items',
          filter: `board=eq.${boardKey}`,
        },
        () => {
          if (!editingRef.current) void loadChecklist()
        },
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'habit_checks',
          filter: `board=eq.${boardKey}`,
        },
        () => {
          void loadChecklist()
        },
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'habit_star_requests',
          filter: `board=eq.${boardKey}`,
        },
        () => {
          void loadRequest()
        },
      )
      .subscribe()

    return () => {
      active = false
      clearTimeout(saveTimer.current)
      void supabase.removeChannel(channel)
    }
  }, [boardKey, days, today.iso])

  function queueSave(next) {
    if (!supabase || !canWrite) return
    clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(async () => {
      const { error: saveError } = await supabase.from('habit_notes').upsert({
        board: boardKey,
        note_date: today.iso,
        content: next,
        updated_at: new Date().toISOString(),
        updated_by: userId,
      })
      if (saveError) setError(saveError.message)
    }, 400)
  }

  function handleChange(event) {
    const next = event.target.value.slice(0, MAX_LENGTH)
    contentRef.current = next
    setContent(next)
    queueSave(next)
  }

  function startEdit() {
    if (!canWrite) return
    setEditing(true)
  }

  function addItem() {
    if (!canWrite) return
    setEditing(true)
    setItems((prev) => [...prev, { id: makeHabitId(), name: '' }])
  }

  function updateItem(id, name) {
    setItems((prev) => prev.map((item) => (item.id === id ? { ...item, name } : item)))
  }

  function askDelete(item) {
    if (!canWrite) return
    setDialog({
      item,
      title: '습관 삭제',
      message: `"${item.name || '이 항목'}"을(를) 삭제할까요?`,
    })
  }

  function removeItem() {
    if (!dialog?.item) return
    setItems((prev) => prev.filter((item) => item.id !== dialog.item.id))
    setDialog(null)
  }

  async function saveItems() {
    if (!supabase || busy || !canWrite) return

    const cleaned = items.map((item, index) => ({
      id: item.id,
      board: boardKey,
      name: item.name.trim(),
      sort_order: index,
    }))

    if (cleaned.some((item) => !item.name)) {
      setError('습관 이름을 모두 입력해 주세요.')
      return
    }

    setBusy(true)
    setError('')
    try {
      const keepIds = cleaned.map((item) => item.id)
      const { data: existing, error: existingError } = await supabase
        .from('habit_items')
        .select('id')
        .eq('board', boardKey)
      if (existingError) throw existingError

      const removed = (existing ?? []).map((row) => row.id).filter((id) => !keepIds.includes(id))

      if (cleaned.length > 0) {
        const { error: upsertError } = await supabase.from('habit_items').upsert(cleaned)
        if (upsertError) throw upsertError
      }

      if (removed.length > 0) {
        const { error: checkError } = await supabase
          .from('habit_checks')
          .delete()
          .eq('board', boardKey)
          .in('item_id', removed)
        if (checkError) throw checkError

        const { error: deleteError } = await supabase
          .from('habit_items')
          .delete()
          .eq('board', boardKey)
          .in('id', removed)
        if (deleteError) throw deleteError
      }

      if (cleaned.length === 0 && (existing ?? []).length > 0) {
        const { error: clearChecksError } = await supabase.from('habit_checks').delete().eq('board', boardKey)
        if (clearChecksError) throw clearChecksError
        const { error: clearItemsError } = await supabase.from('habit_items').delete().eq('board', boardKey)
        if (clearItemsError) throw clearItemsError
      }

      const nextItems = cleaned.map((item) => ({ id: item.id, name: item.name }))
      setItems(nextItems)
      setSavedItems(nextItems)
      setChecks((prev) => {
        const next = new Set()
        prev.forEach((key) => {
          const itemId = key.split('|')[0]
          if (keepIds.includes(itemId)) next.add(key)
        })
        return next
      })
      setEditing(false)
    } catch (err) {
      setError(err.message || '저장에 실패했습니다.')
    } finally {
      setBusy(false)
    }
  }

  async function toggleCheck(itemId, date) {
    if (!supabase || !canWrite || editing || busy) return
    const key = checkKey(itemId, date)
    const wasOn = checks.has(key)
    setChecks((prev) => {
      const next = new Set(prev)
      if (wasOn) next.delete(key)
      else next.add(key)
      return next
    })

    const result = wasOn
      ? await supabase
          .from('habit_checks')
          .delete()
          .eq('board', boardKey)
          .eq('item_id', itemId)
          .eq('check_date', date)
      : await supabase.from('habit_checks').upsert({
          board: boardKey,
          item_id: itemId,
          check_date: date,
        })

    if (result.error) {
      setChecks((prev) => {
        const next = new Set(prev)
        if (wasOn) next.add(key)
        else next.delete(key)
        return next
      })
      setError(result.error.message)
    }
  }

  useEffect(() => {
    if (!checklistReady || !requestReady || !canWrite) return
    if (requestStatus === 'pending' || requestStatus === 'granted') {
      setStarPrompt(false)
      wasCompleteRef.current = allDone
      return
    }
    if (allDone && !wasCompleteRef.current) setStarPrompt(true)
    wasCompleteRef.current = allDone
  }, [allDone, canWrite, checklistReady, requestReady, requestStatus])

  async function requestStar() {
    if (!supabase || !canWrite || busy || !allDone) return
    setBusy(true)
    setError('')
    try {
      const { error: requestError } = await supabase.from('habit_star_requests').upsert({
        board: boardKey,
        request_date: today.iso,
        status: 'pending',
        requested_by: userId,
        updated_at: new Date().toISOString(),
      })
      if (requestError) throw requestError
      setRequestStatus('pending')
      setStarPrompt(false)
    } catch (err) {
      setError(err.message || '별 요청에 실패했습니다.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="workspace__panel habit">
      <p className="habit__date">{today.label}</p>
      <div className="habit-note">
        <h2 className="habit-note__title">오늘의 한마디</h2>
        <textarea
          ref={boxRef}
          className="habit-note__box"
          value={content}
          onChange={handleChange}
          maxLength={MAX_LENGTH}
          readOnly={!canWrite}
          rows={4}
          aria-label="오늘의 한마디"
          placeholder={canWrite ? '오늘의 한마디를 적어 주세요.' : `${writerLabel} 작성합니다.`}
        />
        <span className="habit-note__count">
          {content.length}/{MAX_LENGTH}
        </span>
      </div>

      <div className="panel-card habit-rate">
        <h3 className="section-title">오늘의 달성률</h3>
        <p className="habit-rate__value" aria-label={`달성 ${achievedCount}, 목표 ${targetCount}`}>
          {rateLabel}
        </p>
        {allDone && canWrite && requestStatus !== 'pending' && requestStatus !== 'granted' ? (
          <button type="button" className="habit-rate__ask" onClick={() => setStarPrompt(true)}>
            오늘의 습관을 모두 완료했습니다. 별을 요청하시겠습니까?
          </button>
        ) : null}
        {requestStatus === 'pending' ? (
          <p className="habit-rate__note">별 요청을 보냈습니다.</p>
        ) : null}
        {requestStatus === 'granted' ? (
          <p className="habit-rate__note">별을 받았습니다.</p>
        ) : null}
      </div>

      <div className="panel-card habit-check">
        <div className="panel-card__head">
          <h3 className="section-title">습관 체크리스트</h3>
          {canWrite ? (
            <div className="panel-card__actions">
              {editing ? (
                <button type="button" className="text-action" disabled={busy} onClick={addItem}>
                  추가
                </button>
              ) : null}
              {editing ? (
                <button
                  type="button"
                  className="text-action text-action--strong"
                  disabled={busy}
                  onClick={() => void saveItems()}
                >
                  저장
                </button>
              ) : (
                <button type="button" className="text-action" disabled={busy} onClick={startEdit}>
                  수정
                </button>
              )}
            </div>
          ) : null}
        </div>

        {editing ? (
          items.length === 0 ? (
            <p className="workspace__hint">추가 버튼으로 습관을 적어 주세요.</p>
          ) : (
            <ul className="habit-edit">
              {items.map((item) => (
                <li key={item.id} className="habit-edit__row">
                  <input
                    className="edit-input"
                    value={item.name}
                    onChange={(event) => updateItem(item.id, event.target.value)}
                    aria-label="습관 이름"
                    placeholder="습관 이름"
                  />
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label="삭제"
                    disabled={busy}
                    onClick={() => askDelete(item)}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )
        ) : items.length === 0 ? (
          <p className="workspace__hint">등록된 습관이 없습니다.</p>
        ) : (
          <div className="habit-week">
            <div className="habit-week__corner" />
            {days.map((day) => (
              <div
                key={day.iso}
                className={
                  day.iso === today.iso ? 'habit-week__day habit-week__day--today' : 'habit-week__day'
                }
              >
                <strong>{day.day}</strong>
                <span>{day.label}</span>
              </div>
            ))}
            {items.map((item) => (
              <div key={item.id} className="habit-week__row">
                <div className="habit-week__name">{item.name}</div>
                {days.map((day) => {
                  const on = checks.has(checkKey(item.id, day.iso))
                  return (
                    <div
                      key={day.iso}
                      className={
                        day.iso === today.iso
                          ? 'habit-week__cell habit-week__cell--today'
                          : 'habit-week__cell'
                      }
                    >
                      <button
                        type="button"
                        className={on ? 'habit-week__box habit-week__box--on' : 'habit-week__box'}
                        aria-pressed={on}
                        aria-label={`${item.name} ${day.day}일 ${day.label}`}
                        disabled={!canWrite || busy}
                        onClick={() => void toggleCheck(item.id, day.iso)}
                      />
                    </div>
                  )
                })}
              </div>
            ))}
          </div>
        )}
      </div>

      {error ? <p className="form-error">{error}</p> : null}

      <ConfirmDialog
        open={Boolean(dialog)}
        title={dialog?.title || ''}
        message={dialog?.message || ''}
        confirmLabel="확인"
        cancelLabel="취소"
        onCancel={() => setDialog(null)}
        onConfirm={removeItem}
      />

      <ConfirmDialog
        open={starPrompt}
        title="오늘의 습관"
        message="오늘의 습관을 모두 완료했습니다. 별을 요청하시겠습니까?"
        confirmLabel="확인"
        cancelLabel="취소"
        onCancel={() => setStarPrompt(false)}
        onConfirm={() => void requestStar()}
      />
    </section>
  )
}
