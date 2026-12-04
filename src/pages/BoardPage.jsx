import { useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { applyEdit, parseRuns, plainText, serializeRuns } from '../lib/textRuns'

const NOTE_ID = 'main'
const NAMES = { kkite: '가연', cjftn88: '원규' }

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
      const nextRuns = parseRuns(row.content)
      if (serializeRuns(nextRuns) === serializeRuns(runsRef.current)) {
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
        content: serializeRuns(nextRuns),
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
