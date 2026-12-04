import { useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'

const NOTE_ID = 'main'
const MARKER = '@@gawon-note@@'
const NAMES = { kkite: '가연', cjftn88: '원규' }

function plainText(runs) {
  return runs.map((run) => run.text).join('')
}

function serialize(runs) {
  return MARKER + JSON.stringify({ runs })
}

function parseNote(content) {
  if (typeof content === 'string' && content.startsWith(MARKER)) {
    try {
      const parsed = JSON.parse(content.slice(MARKER.length))
      if (Array.isArray(parsed.runs)) {
        return parsed.runs
          .filter((run) => run && typeof run.text === 'string')
          .map((run) => ({ by: typeof run.by === 'string' ? run.by : '', text: run.text }))
      }
    } catch {
      return content ? [{ by: '', text: content }] : []
    }
  }
  return content ? [{ by: '', text: content }] : []
}

function applyEdit(runs, nextText, author) {
  const prev = plainText(runs)
  const chars = []
  for (const run of runs) {
    for (const ch of run.text) chars.push({ ch, by: run.by })
  }

  let start = 0
  while (start < prev.length && start < nextText.length && prev[start] === nextText[start]) {
    start += 1
  }
  let prevEnd = prev.length
  let nextEnd = nextText.length
  while (prevEnd > start && nextEnd > start && prev[prevEnd - 1] === nextText[nextEnd - 1]) {
    prevEnd -= 1
    nextEnd -= 1
  }

  const inserted = [...nextText.slice(start, nextEnd)].map((ch) => ({ ch, by: author }))
  const merged = chars.slice(0, start).concat(inserted, chars.slice(prevEnd))
  const nextRuns = []
  for (const item of merged) {
    const last = nextRuns[nextRuns.length - 1]
    if (last && last.by === item.by) last.text += item.ch
    else nextRuns.push({ by: item.by, text: item.ch })
  }
  return nextRuns
}

function authorName(id) {
  return NAMES[id] || id || ''
}

function formatUpdated(by, at) {
  const name = authorName(by)
  if (!at) return name ? `마지막 수정: ${name}` : '여러 기기에서 동시에 열면 실시간으로 맞춰집니다.'
  const date = new Date(at)
  if (Number.isNaN(date.getTime())) {
    return name ? `마지막 수정: ${name}` : '여러 기기에서 동시에 열면 실시간으로 맞춰집니다.'
  }
  const stamp = `${date.getFullYear()}년 ${date.getMonth() + 1}월 ${date.getDate()}일 ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
  return name ? `마지막 수정: ${name} ${stamp}` : `마지막 수정: ${stamp}`
}

export default function BoardPage({ userId, onSyncState }) {
  const [runs, setRuns] = useState([])
  const [updatedBy, setUpdatedBy] = useState('')
  const [updatedAt, setUpdatedAt] = useState('')
  const [error, setError] = useState('')
  const colorsRef = useRef(null)
  const saveTimer = useRef(null)
  const runsRef = useRef([])
  const userRef = useRef(userId)

  useEffect(() => {
    userRef.current = userId
  }, [userId])

  useEffect(() => {
    runsRef.current = runs
  }, [runs])

  useEffect(() => {
    if (!supabase) return undefined

    let active = true

    function adopt(row) {
      if (!row || typeof row.content !== 'string') return
      const nextRuns = parseNote(row.content)
      if (serialize(nextRuns) === serialize(runsRef.current)) {
        setUpdatedBy(row.updated_by ?? '')
        setUpdatedAt(row.updated_at ?? '')
        onSyncState?.('live')
        return
      }
      runsRef.current = nextRuns
      setRuns(nextRuns)
      setUpdatedBy(row.updated_by ?? '')
      setUpdatedAt(row.updated_at ?? '')
      setError('')
      onSyncState?.('live')
    }

    async function loadNote() {
      onSyncState?.('loading')
      const { data, error: loadError } = await supabase
        .from('notes')
        .select('content, updated_by, updated_at')
        .eq('id', NOTE_ID)
        .maybeSingle()

      if (!active) return
      if (loadError) {
        onSyncState?.('error')
        setError(loadError.message)
        return
      }
      adopt(data ?? { content: '', updated_by: '', updated_at: '' })
    }

    void loadNote()

    const channel = supabase
      .channel(`notes:${NOTE_ID}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'notes',
          filter: `id=eq.${NOTE_ID}`,
        },
        (payload) => {
          adopt(payload.new)
        },
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') onSyncState?.('live')
      })

    return () => {
      active = false
      clearTimeout(saveTimer.current)
      void supabase.removeChannel(channel)
    }
  }, [onSyncState])

  function queueSave(nextRuns) {
    if (!supabase) return
    clearTimeout(saveTimer.current)
    onSyncState?.('saving')
    saveTimer.current = setTimeout(async () => {
      const updatedAtValue = new Date().toISOString()
      const { error: saveError } = await supabase.from('notes').upsert({
        id: NOTE_ID,
        content: serialize(nextRuns),
        updated_at: updatedAtValue,
        updated_by: userRef.current,
      })
      if (saveError) {
        onSyncState?.('error')
        setError(saveError.message)
        return
      }
      setUpdatedBy(userRef.current)
      setUpdatedAt(updatedAtValue)
      setError('')
      onSyncState?.('live')
    }, 400)
  }

  function handleNoteChange(event) {
    const nextText = event.target.value
    const nextRuns = applyEdit(runsRef.current, nextText, userRef.current ?? '')
    runsRef.current = nextRuns
    setRuns(nextRuns)
    queueSave(nextRuns)
  }

  function handleScroll(event) {
    if (!colorsRef.current) return
    colorsRef.current.scrollTop = event.target.scrollTop
    colorsRef.current.scrollLeft = event.target.scrollLeft
  }

  const text = plainText(runs)

  return (
    <section className="workspace__panel">
      <h2 className="page-title">게시판</h2>
      <div className="note-shell">
        <div className="note-colors" ref={colorsRef} aria-hidden="true">
          {runs.map((run, index) => (
            <span key={index} className={run.by ? `note-run note-run--${run.by}` : undefined}>
              {run.text}
            </span>
          ))}
          {text.length === 0 || text.endsWith('\n') ? '\u200b' : null}
        </div>
        <textarea
          id="note"
          className="note note--colored"
          aria-label="게시판"
          value={text}
          onChange={handleNoteChange}
          onScroll={handleScroll}
          spellCheck={false}
        />
      </div>
      <p className="workspace__hint">{formatUpdated(updatedBy, updatedAt)}</p>
      {error ? <p className="form-error">{error}</p> : null}
    </section>
  )
}
