import { useEffect, useRef, useState } from 'react'
import { BOARD_ROLES } from '../data/catalog'
import { supabase } from '../lib/supabase'

const MAX_LENGTH = 100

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

function fitTextarea(node) {
  if (!node) return
  node.style.height = 'auto'
  node.style.height = `${node.scrollHeight}px`
}

export default function HabitPage({ boardKey, userId }) {
  const roles = BOARD_ROLES[boardKey]
  const canWrite = userId === roles.verifierId
  const writerLabel = roles.verifierName === '가연' ? '가연이' : '원규가'
  const today = useRef(seoulToday()).current
  const [content, setContent] = useState('')
  const [error, setError] = useState('')
  const boxRef = useRef(null)
  const saveTimer = useRef(null)
  const contentRef = useRef('')

  useEffect(() => {
    contentRef.current = content
    fitTextarea(boxRef.current)
  }, [content])

  useEffect(() => {
    if (!supabase) return undefined

    let active = true

    function adopt(row) {
      if (!row || row.note_date && row.note_date !== today.iso) return
      const next = typeof row.content === 'string' ? row.content.slice(0, MAX_LENGTH) : ''
      if (next === contentRef.current) return
      contentRef.current = next
      setContent(next)
      setError('')
    }

    async function load() {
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

    void load()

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
      .subscribe()

    return () => {
      active = false
      clearTimeout(saveTimer.current)
      void supabase.removeChannel(channel)
    }
  }, [boardKey, today.iso])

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
        {error ? <p className="form-error">{error}</p> : null}
      </div>
    </section>
  )
}
