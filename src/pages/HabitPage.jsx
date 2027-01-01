import { useEffect, useMemo, useRef, useState } from 'react'
import ConfirmDialog from '../components/ConfirmDialog'
import { BOARD_ROLES } from '../data/catalog'
import { notifyHabitStarRequest } from '../lib/push'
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

function makeHabitId(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
}

function checkKey(itemId, date) {
  return `${itemId}|${date}`
}

function slotKey(itemId, slot) {
  return `${itemId}|${slot}`
}

function clampCount(value, max) {
  const next = Math.floor(Number(value) || 1)
  return Math.min(max, Math.max(1, next))
}

function digitsOnly(value) {
  return String(value ?? '').replace(/\D/g, '')
}

function sortWeeklyByStars(list) {
  return [...list].sort((a, b) => clampCount(a.stars, 10) - clampCount(b.stars, 10))
}

function promptStorageKey(kind, board, stamp, itemId = '') {
  if (kind === 'daily') return `gawon26.habit-prompt.v2.${kind}.${board}.${stamp}.${itemId}`
  return `gawon26.habit-prompt.${kind}.${board}.${stamp}.${itemId}`
}

function readRequestItemIds(value) {
  if (!Array.isArray(value)) return []
  return value.filter((id) => typeof id === 'string')
}

function wasPrompted(key) {
  try {
    return localStorage.getItem(key) === '1'
  } catch {
    return false
  }
}

function markPrompted(key) {
  try {
    localStorage.setItem(key, '1')
  } catch {
    // Ignore storage failures and keep the in-memory guard.
  }
}

function readPromptedHabitIds(key) {
  try {
    const raw = localStorage.getItem(key)
    if (raw == null || raw === '') return null
    if (raw === '1') return 'legacy'
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return null
    return parsed.filter((id) => typeof id === 'string')
  } catch {
    return null
  }
}

function writePromptedHabitIds(key, ids) {
  try {
    localStorage.setItem(key, JSON.stringify(ids))
  } catch {
    // Ignore storage failures and keep the in-memory guard.
  }
}

export default function HabitPage({ boardKey, userId }) {
  const roles = BOARD_ROLES[boardKey]
  const canEdit = userId === roles.verifierId
  const canCheck = userId === roles.challengerId
  const canWriteNote = canEdit
  const writerLabel = roles.verifierName === '가연' ? '가연이' : '원규가'
  const [today, setToday] = useState(() => seoulToday())
  const days = useMemo(() => weekDays(today.iso), [today.iso])
  const weekStart = days[0].iso
  const [content, setContent] = useState('')
  const [error, setError] = useState('')
  const [items, setItems] = useState([])
  const [savedItems, setSavedItems] = useState([])
  const [checks, setChecks] = useState(() => new Set())
  const [editing, setEditing] = useState(false)
  const [weeklyItems, setWeeklyItems] = useState([])
  const [savedWeekly, setSavedWeekly] = useState([])
  const [weeklyChecks, setWeeklyChecks] = useState(() => new Set())
  const [editingWeekly, setEditingWeekly] = useState(false)
  const [busy, setBusy] = useState(false)
  const [dialog, setDialog] = useState(null)
  const [requestItemIds, setRequestItemIds] = useState([])
  const [starPrompt, setStarPrompt] = useState(false)
  const [weeklyPrompt, setWeeklyPrompt] = useState(null)
  const [weeklyRequests, setWeeklyRequests] = useState({})
  const [checklistReady, setChecklistReady] = useState(false)
  const [requestReady, setRequestReady] = useState(false)
  const boxRef = useRef(null)
  const saveTimer = useRef(null)
  const contentRef = useRef('')
  const editingRef = useRef(false)
  const editingWeeklyRef = useRef(false)
  const wasCompleteRef = useRef(false)
  const weeklyDoneRef = useRef({})

  const targetCount = savedItems.length
  const achievedCount = savedItems.filter((item) => checks.has(checkKey(item.id, today.iso))).length
  const allDone = targetCount > 0 && achievedCount === targetCount
  const rateLabel = `${String(achievedCount).padStart(2, '0')}/${String(targetCount).padStart(2, '0')}`

  useEffect(() => {
    const timer = setInterval(() => {
      const next = seoulToday()
      setToday((prev) => (prev.iso === next.iso ? prev : next))
    }, 15000)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    contentRef.current = content
    fitTextarea(boxRef.current)
  }, [content])

  useEffect(() => {
    editingRef.current = editing
  }, [editing])

  useEffect(() => {
    editingWeeklyRef.current = editingWeekly
  }, [editingWeekly])

  useEffect(() => {
    setContent('')
    contentRef.current = ''
    setChecklistReady(false)
    setRequestReady(false)
    setRequestItemIds([])
    wasCompleteRef.current = false
    weeklyDoneRef.current = {}
    setStarPrompt(false)
    setWeeklyPrompt(null)
  }, [today.iso, weekStart])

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
      const [itemRes, checkRes, weeklyRes, weeklyCheckRes, weeklyRequestRes] = await Promise.all([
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
        supabase
          .from('habit_weekly_items')
          .select('id, name, times, stars, sort_order')
          .eq('board', boardKey)
          .order('sort_order', { ascending: true }),
        supabase
          .from('habit_weekly_checks')
          .select('item_id, slot')
          .eq('board', boardKey)
          .eq('week_start', weekStart),
        supabase
          .from('habit_weekly_star_requests')
          .select('item_id, status')
          .eq('board', boardKey)
          .eq('week_start', weekStart),
      ])
      if (!active) return
      const loadError =
        itemRes.error ||
        checkRes.error ||
        weeklyRes.error ||
        weeklyCheckRes.error ||
        weeklyRequestRes.error
      if (loadError) {
        setError(loadError.message)
        setChecklistReady(true)
        return
      }
      const nextItems = (itemRes.data ?? []).map((item) => ({
        id: item.id,
        name: item.name,
      }))
      const nextWeekly = sortWeeklyByStars(
        (weeklyRes.data ?? []).map((item) => ({
          id: item.id,
          name: item.name,
          times: item.times,
          stars: item.stars,
        })),
      )
      setSavedItems(nextItems)
      setSavedWeekly(nextWeekly)
      if (!editingRef.current) setItems(nextItems)
      if (!editingWeeklyRef.current) setWeeklyItems(nextWeekly)
      setChecks(new Set((checkRes.data ?? []).map((row) => checkKey(row.item_id, row.check_date))))
      setWeeklyChecks(
        new Set((weeklyCheckRes.data ?? []).map((row) => slotKey(row.item_id, row.slot))),
      )
      const nextRequests = {}
      ;(weeklyRequestRes.data ?? []).forEach((row) => {
        nextRequests[row.item_id] = row.status
      })
      setWeeklyRequests(nextRequests)
      setChecklistReady(true)
    }

    async function loadRequest() {
      const withIds = await supabase
        .from('habit_star_requests')
        .select('status, item_ids')
        .eq('board', boardKey)
        .eq('request_date', today.iso)
        .maybeSingle()
      const result = withIds.error
        ? await supabase
            .from('habit_star_requests')
            .select('status')
            .eq('board', boardKey)
            .eq('request_date', today.iso)
            .maybeSingle()
        : withIds
      if (!active) return
      if (result.error) {
        setError(result.error.message)
        setRequestItemIds([])
        setRequestReady(true)
        return
      }
      setRequestItemIds(readRequestItemIds(result.data?.item_ids))
      setRequestReady(true)
    }

    void loadNote()
    void loadChecklist()
    void loadRequest()

    const channel = supabase
      .channel(`habit-${boardKey}-${today.iso}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'habit_notes', filter: `board=eq.${boardKey}` },
        (payload) => {
          if (payload.new?.note_date !== today.iso) return
          adopt(payload.new)
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'habit_items', filter: `board=eq.${boardKey}` },
        () => {
          if (!editingRef.current) void loadChecklist()
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'habit_checks', filter: `board=eq.${boardKey}` },
        () => {
          void loadChecklist()
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'habit_weekly_items', filter: `board=eq.${boardKey}` },
        () => {
          if (!editingWeeklyRef.current) void loadChecklist()
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'habit_weekly_checks', filter: `board=eq.${boardKey}` },
        () => {
          void loadChecklist()
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'habit_star_requests', filter: `board=eq.${boardKey}` },
        () => {
          void loadRequest()
        },
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'habit_weekly_star_requests',
          filter: `board=eq.${boardKey}`,
        },
        () => {
          void loadChecklist()
        },
      )
      .subscribe()

    return () => {
      active = false
      clearTimeout(saveTimer.current)
      void supabase.removeChannel(channel)
    }
  }, [boardKey, days, today.iso, weekStart])

  function queueSave(next) {
    if (!supabase || !canWriteNote) return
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
    if (!canEdit) return
    setEditing(true)
  }

  function addItem() {
    if (!canEdit) return
    setEditing(true)
    setItems((prev) => [...prev, { id: makeHabitId('h'), name: '' }])
  }

  function updateItem(id, name) {
    setItems((prev) => prev.map((item) => (item.id === id ? { ...item, name } : item)))
  }

  function startWeeklyEdit() {
    if (!canEdit) return
    setEditingWeekly(true)
  }

  function addWeeklyItem() {
    if (!canEdit) return
    setEditingWeekly(true)
    setWeeklyItems((prev) => [...prev, { id: makeHabitId('w'), name: '', times: 1, stars: 1 }])
  }

  function updateWeeklyItem(id, patch) {
    setWeeklyItems((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)))
  }

  function askDelete(item, kind) {
    if (!canEdit) return
    setDialog({
      item,
      kind,
      title: '습관 삭제',
      message: `"${item.name || '이 항목'}"을(를) 삭제할까요?`,
    })
  }

  function removeItem() {
    if (!dialog?.item) return
    if (dialog.kind === 'weekly') {
      setWeeklyItems((prev) => prev.filter((item) => item.id !== dialog.item.id))
    } else {
      setItems((prev) => prev.filter((item) => item.id !== dialog.item.id))
    }
    setDialog(null)
  }

  async function saveItems() {
    if (!supabase || busy || !canEdit) return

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

  async function saveWeeklyItems() {
    if (!supabase || busy || !canEdit) return

    const cleaned = sortWeeklyByStars(
      weeklyItems.map((item) => ({
        id: item.id,
        board: boardKey,
        name: item.name.trim(),
        times: clampCount(item.times, 7),
        stars: clampCount(item.stars, 10),
      })),
    ).map((item, index) => ({
      ...item,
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
        .from('habit_weekly_items')
        .select('id')
        .eq('board', boardKey)
      if (existingError) throw existingError

      const removed = (existing ?? []).map((row) => row.id).filter((id) => !keepIds.includes(id))

      if (cleaned.length > 0) {
        const { error: upsertError } = await supabase.from('habit_weekly_items').upsert(cleaned)
        if (upsertError) throw upsertError
      }

      if (removed.length > 0) {
        const { error: checkError } = await supabase
          .from('habit_weekly_checks')
          .delete()
          .eq('board', boardKey)
          .in('item_id', removed)
        if (checkError) throw checkError
        const { error: requestError } = await supabase
          .from('habit_weekly_star_requests')
          .delete()
          .eq('board', boardKey)
          .in('item_id', removed)
        if (requestError) throw requestError
        const { error: deleteError } = await supabase
          .from('habit_weekly_items')
          .delete()
          .eq('board', boardKey)
          .in('id', removed)
        if (deleteError) throw deleteError
      }

      if (cleaned.length === 0 && (existing ?? []).length > 0) {
        const { error: clearChecksError } = await supabase
          .from('habit_weekly_checks')
          .delete()
          .eq('board', boardKey)
        if (clearChecksError) throw clearChecksError
        const { error: clearRequestError } = await supabase
          .from('habit_weekly_star_requests')
          .delete()
          .eq('board', boardKey)
        if (clearRequestError) throw clearRequestError
        const { error: clearItemsError } = await supabase
          .from('habit_weekly_items')
          .delete()
          .eq('board', boardKey)
        if (clearItemsError) throw clearItemsError
      }

      const nextItems = cleaned.map((item) => ({
        id: item.id,
        name: item.name,
        times: item.times,
        stars: item.stars,
      }))
      setWeeklyItems(nextItems)
      setSavedWeekly(nextItems)
      setEditingWeekly(false)
    } catch (err) {
      setError(err.message || '저장에 실패했습니다.')
    } finally {
      setBusy(false)
    }
  }

  async function toggleCheck(itemId, date) {
    if (!supabase || !canCheck || editing || busy) return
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

  async function toggleWeeklyCheck(itemId, slot) {
    if (!supabase || !canCheck || editingWeekly || busy) return
    const key = slotKey(itemId, slot)
    const wasOn = weeklyChecks.has(key)
    setWeeklyChecks((prev) => {
      const next = new Set(prev)
      if (wasOn) next.delete(key)
      else next.add(key)
      return next
    })

    const result = wasOn
      ? await supabase
          .from('habit_weekly_checks')
          .delete()
          .eq('board', boardKey)
          .eq('item_id', itemId)
          .eq('week_start', weekStart)
          .eq('slot', slot)
      : await supabase.from('habit_weekly_checks').upsert({
          board: boardKey,
          item_id: itemId,
          week_start: weekStart,
          slot,
        })

    if (result.error) {
      setWeeklyChecks((prev) => {
        const next = new Set(prev)
        if (wasOn) next.add(key)
        else next.delete(key)
        return next
      })
      setError(result.error.message)
    }
  }

  useEffect(() => {
    if (!checklistReady || !requestReady || !canCheck) return
    const promptKey = promptStorageKey('daily', boardKey, today.iso)
    const currentIds = savedItems.map((item) => item.id)
    let promptedIds = readPromptedHabitIds(promptKey)

    if (!allDone) {
      setStarPrompt(false)
      wasCompleteRef.current = false
      return
    }

    const becameComplete = !wasCompleteRef.current
    wasCompleteRef.current = true
    if (!becameComplete) return

    const baselineIds = requestItemIds.length > 0
      ? requestItemIds
      : Array.isArray(promptedIds)
        ? promptedIds
        : null
    const addedSincePrompt = !baselineIds || currentIds.some((id) => !baselineIds.includes(id))
    if (!addedSincePrompt) return

    writePromptedHabitIds(promptKey, currentIds)
    setStarPrompt(true)
  }, [allDone, boardKey, canCheck, checklistReady, requestItemIds, requestReady, savedItems, today.iso])

  useEffect(() => {
    if (!checklistReady || !canCheck || weeklyPrompt) return
    const newlyDone = savedWeekly.find((item) => {
      const doneCount = Array.from({ length: item.times }, (_, slot) =>
        weeklyChecks.has(slotKey(item.id, slot)),
      ).filter(Boolean).length
      const done = item.times > 0 && doneCount === item.times
      const status = weeklyRequests[item.id]
      const wasDone = weeklyDoneRef.current[item.id]
      const promptKey = promptStorageKey('weekly', boardKey, weekStart, item.id)
      weeklyDoneRef.current[item.id] = done
      return done && !wasDone && status !== 'pending' && status !== 'granted' && !wasPrompted(promptKey)
    })
    if (newlyDone) {
      markPrompted(promptStorageKey('weekly', boardKey, weekStart, newlyDone.id))
      setWeeklyPrompt(newlyDone)
    }
  }, [boardKey, canCheck, checklistReady, savedWeekly, weekStart, weeklyChecks, weeklyPrompt, weeklyRequests])

  async function requestStar() {
    if (!supabase || !canCheck || busy || !allDone) return
    setBusy(true)
    setError('')
    try {
      const itemIds = savedItems.map((item) => item.id)
      const payload = {
        board: boardKey,
        request_date: today.iso,
        status: 'pending',
        requested_by: userId,
        item_ids: itemIds,
        updated_at: new Date().toISOString(),
      }
      const withIds = await supabase.from('habit_star_requests').upsert(payload)
      const requestError = withIds.error
        ? (await supabase.from('habit_star_requests').upsert({
            board: boardKey,
            request_date: today.iso,
            status: 'pending',
            requested_by: userId,
            updated_at: new Date().toISOString(),
          })).error
        : null
      if (requestError) throw requestError
      setRequestItemIds(itemIds)
      setStarPrompt(false)
      void notifyHabitStarRequest(boardKey, { kind: 'daily', requestDate: today.iso }).catch(() => {})
    } catch (err) {
      setError(err.message || '별 요청에 실패했습니다.')
    } finally {
      setBusy(false)
    }
  }

  async function requestWeeklyStar() {
    if (!supabase || !canCheck || busy || !weeklyPrompt) return
    setBusy(true)
    setError('')
    try {
      const { error: requestError } = await supabase.from('habit_weekly_star_requests').upsert({
        board: boardKey,
        week_start: weekStart,
        item_id: weeklyPrompt.id,
        stars: weeklyPrompt.stars,
        status: 'pending',
        requested_by: userId,
        updated_at: new Date().toISOString(),
      })
      if (requestError) throw requestError
      setWeeklyRequests((prev) => ({ ...prev, [weeklyPrompt.id]: 'pending' }))
      void notifyHabitStarRequest(boardKey, {
        kind: 'weekly',
        weekStart,
        itemId: weeklyPrompt.id,
      }).catch(() => {})
      setWeeklyPrompt(null)
    } catch (err) {
      setError(err.message || '별 요청에 실패했습니다.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="workspace__panel habit">
      <p className="habit__date">{today.label}</p>
      <div className="habit__columns">
      <div className="habit__col">
      <div className="habit-note">
        <h2 className="habit-note__title">오늘의 한마디</h2>
        <textarea
          ref={boxRef}
          className="habit-note__box"
          value={content}
          onChange={handleChange}
          maxLength={MAX_LENGTH}
          readOnly={!canWriteNote}
          rows={4}
          aria-label="오늘의 한마디"
          placeholder={canWriteNote ? '오늘의 한마디를 적어 주세요.' : `${writerLabel} 작성합니다.`}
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
      </div>

      <div className="panel-card habit-check">
        <div className="panel-card__head">
          <h3 className="section-title">매일 습관 체크리스트</h3>
          {canEdit ? (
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
                    onClick={() => askDelete(item, 'daily')}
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
                        disabled={!canCheck || busy}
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
      </div>

      <div className="panel-card habit-check">
        <div className="panel-card__head">
          <h3 className="section-title">일주일 습관 체크리스트</h3>
          {canEdit ? (
            <div className="panel-card__actions">
              {editingWeekly ? (
                <button type="button" className="text-action" disabled={busy} onClick={addWeeklyItem}>
                  추가
                </button>
              ) : null}
              {editingWeekly ? (
                <button
                  type="button"
                  className="text-action text-action--strong"
                  disabled={busy}
                  onClick={() => void saveWeeklyItems()}
                >
                  저장
                </button>
              ) : (
                <button type="button" className="text-action" disabled={busy} onClick={startWeeklyEdit}>
                  수정
                </button>
              )}
            </div>
          ) : null}
        </div>

        {editingWeekly ? (
          weeklyItems.length === 0 ? (
            <p className="workspace__hint">추가 버튼으로 습관을 적어 주세요.</p>
          ) : (
            <ul className="habit-edit">
              {weeklyItems.map((item) => (
                <li key={item.id} className="habit-edit__row habit-edit__row--weekly">
                  <input
                    className="edit-input"
                    value={item.name}
                    onChange={(event) => updateWeeklyItem(item.id, { name: event.target.value })}
                    aria-label="습관 이름"
                    placeholder="습관 이름"
                  />
                  <label className="habit-edit__num">
                    <span>횟수</span>
                    <input
                      className="edit-input edit-input--num"
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      enterKeyHint="done"
                      value={item.times}
                      onChange={(event) =>
                        updateWeeklyItem(item.id, { times: digitsOnly(event.target.value) })
                      }
                      onBlur={() =>
                        updateWeeklyItem(item.id, { times: clampCount(item.times, 7) })
                      }
                      aria-label="횟수"
                    />
                  </label>
                  <label className="star-edit">
                    <span>★</span>
                    <input
                      className="edit-input edit-input--num"
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      enterKeyHint="done"
                      value={item.stars}
                      onChange={(event) =>
                        updateWeeklyItem(item.id, { stars: digitsOnly(event.target.value) })
                      }
                      onBlur={() =>
                        updateWeeklyItem(item.id, { stars: clampCount(item.stars, 10) })
                      }
                      aria-label="별 개수"
                    />
                  </label>
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label="삭제"
                    disabled={busy}
                    onClick={() => askDelete(item, 'weekly')}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )
        ) : savedWeekly.length === 0 ? (
          <p className="workspace__hint">등록된 습관이 없습니다.</p>
        ) : (
          <div className="habit-week habit-week--plain">
            {savedWeekly.map((item) => (
                <div key={item.id} className="habit-week__row">
                  <div className="habit-week__name">
                    <span>{item.name}</span>
                    <span className="item-list__stars" aria-label={`별 ${item.stars}개`}>
                      {'★'.repeat(item.stars)}
                    </span>
                  </div>
                  {Array.from({ length: 7 }, (_, column) => {
                    const slot = column - (7 - item.times)
                    if (slot < 0) {
                      return <div key={column} className="habit-week__cell" />
                    }
                    const on = weeklyChecks.has(slotKey(item.id, slot))
                    return (
                      <div key={column} className="habit-week__cell">
                        <button
                          type="button"
                          className={on ? 'habit-week__box habit-week__box--on' : 'habit-week__box'}
                          aria-pressed={on}
                          aria-label={`${item.name} ${slot + 1}번째`}
                          disabled={!canCheck || busy}
                          onClick={() => void toggleWeeklyCheck(item.id, slot)}
                        />
                      </div>
                    )
                  })}
                </div>
            ))}
          </div>
        )}
      </div>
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

      <ConfirmDialog
        open={Boolean(weeklyPrompt)}
        title="일주일 습관"
        message={`${weeklyPrompt?.name || '이 습관'}을 완료했습니다. 별 ${weeklyPrompt?.stars ?? 1}개를 요청하시겠습니까?`}
        confirmLabel="확인"
        cancelLabel="취소"
        onCancel={() => setWeeklyPrompt(null)}
        onConfirm={() => void requestWeeklyStar()}
      />
    </section>
  )
}
