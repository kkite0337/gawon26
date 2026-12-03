import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'

const EMPTY_FORM = { id: '', title: '', detail: '', status: '' }

function missingTable(message) {
  return /schema cache|does not exist|agenda_items/i.test(message ?? '')
}

function formatStamp(value) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat('ko-KR', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

export default function AgendaPage({ userId }) {
  const [items, setItems] = useState([])
  const [form, setForm] = useState(null)
  const [showDrafts, setShowDrafts] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const saved = useMemo(
    () =>
      items
        .filter((item) => item.status === 'saved')
        .slice()
        .sort((left, right) => String(right.updated_at ?? '').localeCompare(String(left.updated_at ?? ''))),
    [items],
  )

  const drafts = useMemo(
    () =>
      items
        .filter((item) => item.status === 'draft' && item.owner === userId)
        .slice()
        .sort((left, right) => String(right.updated_at ?? '').localeCompare(String(left.updated_at ?? ''))),
    [items, userId],
  )

  useEffect(() => {
    if (!supabase) return undefined

    let active = true

    async function loadItems() {
      const { data, error: loadError } = await supabase
        .from('agenda_items')
        .select('id, title, detail, status, owner, created_at, updated_at')
        .order('updated_at', { ascending: false })

      if (!active) return
      if (loadError) {
        if (!missingTable(loadError.message)) setError(loadError.message)
        return
      }
      setItems(data ?? [])
      setError('')
    }

    void loadItems()

    const channel = supabase
      .channel('agenda-items')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'agenda_items' },
        () => {
          void loadItems()
        },
      )
      .subscribe()

    return () => {
      active = false
      void supabase.removeChannel(channel)
    }
  }, [])

  function openForm() {
    setForm({ ...EMPTY_FORM })
    setShowDrafts(false)
    setNotice('')
    setError('')
  }

  function closeForm() {
    if (busy) return
    setForm(null)
    setShowDrafts(false)
    setNotice('')
    setError('')
  }

  function openDraft(item) {
    setForm({
      id: item.id,
      title: item.title ?? '',
      detail: item.detail ?? '',
      status: 'draft',
    })
    setShowDrafts(false)
    setNotice('')
    setError('')
  }

  async function writeItem(status) {
    if (!form || !supabase) return
    const title = form.title.trim()
    const detail = form.detail.trim()
    if (status === 'saved' && !title) {
      setNotice('')
      setError('제목을 입력해 주세요.')
      return
    }
    if (status === 'draft' && !title && !detail) {
      setNotice('')
      setError('제목이나 상세글을 입력해 주세요.')
      return
    }

    const id = form.id || crypto.randomUUID()
    setBusy(true)
    setError('')
    const { error: writeError } = await supabase.from('agenda_items').upsert({
      id,
      title,
      detail,
      status,
      owner: userId ?? '',
      updated_at: new Date().toISOString(),
    })
    setBusy(false)

    if (writeError) {
      setNotice('')
      setError(
        missingTable(writeError.message)
          ? '안건을 저장하려면 SQL을 한 번 실행해야 합니다.'
          : writeError.message,
      )
      return
    }

    const row = {
      id,
      title,
      detail,
      status,
      owner: userId ?? '',
      updated_at: new Date().toISOString(),
    }
    setItems((current) => {
      const next = current.filter((item) => item.id !== id)
      next.unshift(row)
      return next
    })

    if (status === 'draft') {
      setForm((current) => ({ ...current, id, status: 'draft' }))
      setNotice('임시저장했습니다.')
      return
    }

    setForm(null)
    setShowDrafts(false)
    setNotice('')
  }

  return (
    <section className="workspace__panel">
      <div className="calendar-page__head">
        <h2 className="page-title">안건</h2>
        <button type="button" className="calendar-add" aria-label="안건 추가" onClick={openForm}>
          +
        </button>
      </div>

      {error && !form ? <p className="form-error">{error}</p> : null}

      {saved.length > 0 ? (
        <div className="topic-list">
          {saved.map((item) => (
            <article key={item.id} className="panel-card topic-card">
              <h3 className="topic-card__title">{item.title}</h3>
              {item.detail ? <p className="topic-card__detail">{item.detail}</p> : null}
            </article>
          ))}
        </div>
      ) : (
        <p className="workspace__hint">저장된 안건이 없습니다.</p>
      )}

      {form ? (
        <div className="dialog-backdrop" role="presentation" onClick={closeForm}>
          <div
            className="dialog dialog--form"
            role="dialog"
            aria-modal="true"
            aria-labelledby="agenda-form-title"
            onClick={(event) => event.stopPropagation()}
          >
            <h3 id="agenda-form-title" className="dialog__title">
              {form.status === 'draft' ? '임시저장 안건' : '안건 추가'}
            </h3>
            <form
              className="event-form"
              onSubmit={(event) => {
                event.preventDefault()
                void writeItem('saved')
              }}
            >
              {showDrafts ? (
                <div className="draft-list">
                  {drafts.length > 0 ? (
                    drafts.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        className={
                          item.id === form.id
                            ? 'draft-list__item draft-list__item--current'
                            : 'draft-list__item'
                        }
                        onClick={() => openDraft(item)}
                      >
                        <span className="draft-list__title">{item.title || '제목 없음'}</span>
                        <span className="draft-list__time">{formatStamp(item.updated_at)}</span>
                      </button>
                    ))
                  ) : (
                    <p className="workspace__hint">임시저장한 안건이 없습니다.</p>
                  )}
                </div>
              ) : null}

              <div className="field">
                <label htmlFor="agenda-title">제목</label>
                <input
                  id="agenda-title"
                  type="text"
                  value={form.title}
                  onChange={(event) => {
                    const title = event.target.value
                    setForm((current) => ({ ...current, title }))
                    setNotice('')
                  }}
                />
              </div>

              <div className="field">
                <label htmlFor="agenda-detail">상세글</label>
                <textarea
                  id="agenda-detail"
                  value={form.detail}
                  onChange={(event) => {
                    const detail = event.target.value
                    setForm((current) => ({ ...current, detail }))
                    setNotice('')
                  }}
                />
              </div>

              {notice ? <p className="agenda-form__notice">{notice}</p> : null}
              {error ? <p className="form-error">{error}</p> : null}

              <div className="dialog__actions agenda-form__actions">
                <button
                  type="button"
                  className="dialog__btn"
                  disabled={busy}
                  onClick={() => setShowDrafts((current) => !current)}
                >
                  저장목록
                </button>
                <button
                  type="button"
                  className="dialog__btn"
                  disabled={busy}
                  onClick={() => {
                    void writeItem('draft')
                  }}
                >
                  {busy ? '저장 중' : '임시저장'}
                </button>
                <button type="submit" className="dialog__btn dialog__btn--primary" disabled={busy}>
                  {busy ? '저장 중' : '저장'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </section>
  )
}
