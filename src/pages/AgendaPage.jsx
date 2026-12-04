import { useEffect, useMemo, useState } from 'react'
import ConfirmDialog from '../components/ConfirmDialog'
import { supabase } from '../lib/supabase'

const EMPTY_FORM = { id: '', title: '', detail: '', status: '' }
const AUTHORS = { kkite: '가연', cjftn88: '원규' }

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

function formatWrittenDate(value) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat('ko-KR', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(date)
}

function authorName(owner) {
  return AUTHORS[owner] || owner || '작성자'
}

function createId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `agenda-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

export default function AgendaPage({ userId }) {
  const [items, setItems] = useState([])
  const [form, setForm] = useState(null)
  const [showDrafts, setShowDrafts] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState(false)
  const [pendingDelete, setPendingDelete] = useState(null)

  const columns = useMemo(() => {
    const saved = items
      .filter((item) => item.status === 'saved')
      .slice()
      .sort((left, right) => {
        const leftChecked = Boolean(left.checked)
        const rightChecked = Boolean(right.checked)
        if (leftChecked !== rightChecked) return leftChecked ? 1 : -1
        if (leftChecked) {
          return String(left.checked_at ?? '').localeCompare(String(right.checked_at ?? ''))
        }
        const leftEdited = left.updated_at || left.created_at
        const rightEdited = right.updated_at || right.created_at
        return String(leftEdited ?? '').localeCompare(String(rightEdited ?? ''))
      })
    const groups = [[], [], []]
    const rowCount = Math.ceil(saved.length / groups.length)
    saved.forEach((item, index) => {
      const column = rowCount === 0 ? 0 : Math.min(groups.length - 1, Math.floor(index / rowCount))
      groups[column].push(item)
    })
    return groups
  }, [items])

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
        .select(
          'id, title, detail, status, owner, column_index, checked, checked_at, created_at, updated_at',
        )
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

  function openSaved(item) {
    setForm({
      id: item.id,
      title: item.title ?? '',
      detail: item.detail ?? '',
      status: 'saved',
    })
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

    const id = form.id || createId()
    const existingSaved = items.find((item) => item.id === id && item.status === 'saved')
    const columnIndex =
      status === 'saved'
        ? (existingSaved?.column_index ??
          items.filter((item) => item.status === 'saved').length % 3)
        : (existingSaved?.column_index ?? 0)
    const writtenAt = existingSaved?.created_at ?? new Date().toISOString()
    setBusy(true)
    setError('')
    let writeError
    try {
      const result = await supabase.from('agenda_items').upsert({
        id,
        title,
        detail,
        status,
        owner: existingSaved?.owner || userId || '',
        column_index: columnIndex,
        checked: existingSaved?.checked ?? false,
        checked_at: existingSaved?.checked_at ?? null,
        created_at: writtenAt,
        updated_at: new Date().toISOString(),
      })
      writeError = result.error
    } catch (caught) {
      setBusy(false)
      setNotice('')
      setError(caught instanceof Error ? caught.message : '저장하지 못했습니다.')
      return
    }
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
      owner: existingSaved?.owner || userId || '',
      column_index: columnIndex,
      checked: existingSaved?.checked ?? false,
      checked_at: existingSaved?.checked_at ?? null,
      created_at: writtenAt,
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

  async function toggleChecked(item) {
    if (!supabase) return
    const checked = !item.checked
    const checkedAt = checked ? new Date().toISOString() : null
    setItems((current) =>
      current.map((row) =>
        row.id === item.id ? { ...row, checked, checked_at: checkedAt } : row,
      ),
    )
    const { error: updateError } = await supabase
      .from('agenda_items')
      .update({ checked, checked_at: checkedAt })
      .eq('id', item.id)
    if (updateError) {
      setItems((current) =>
        current.map((row) => (row.id === item.id ? item : row)),
      )
      setError(
        missingTable(updateError.message)
          ? '안건을 저장하려면 SQL을 한 번 실행해야 합니다.'
          : updateError.message,
      )
    }
  }

  async function deleteItem(item) {
    if (!supabase || !item) return
    setBusy(true)
    const { error: deleteError } = await supabase.from('agenda_items').delete().eq('id', item.id)
    setBusy(false)
    if (deleteError) {
      setError(
        missingTable(deleteError.message)
          ? '안건을 저장하려면 SQL을 한 번 실행해야 합니다.'
          : deleteError.message,
      )
      return
    }
    setItems((current) => current.filter((row) => row.id !== item.id))
    setPendingDelete(null)
  }

  return (
    <section className="workspace__panel">
      <div className="calendar-page__head">
        <h2 className="page-title">안건</h2>
        <div className="agenda-page__actions">
          <button
            type="button"
            className={editing ? 'agenda-edit agenda-edit--active' : 'agenda-edit'}
            aria-pressed={editing}
            onClick={() => setEditing((current) => !current)}
          >
            수정
          </button>
          <button type="button" className="calendar-add" aria-label="안건 추가" onClick={openForm}>
            +
          </button>
        </div>
      </div>

      {error && !form ? <p className="form-error">{error}</p> : null}

      {columns.some((group) => group.length > 0) ? (
        <div className="topic-board">
          {columns.map((group, column) => (
            <div key={column} className="topic-column">
              {group.map((item) => (
                <article
                  key={item.id}
                  className={
                    item.checked ? 'panel-card topic-card topic-card--checked' : 'panel-card topic-card'
                  }
                >
                  <div className="topic-card__meta">
                    <input
                      type="checkbox"
                      className="topic-card__check"
                      checked={Boolean(item.checked)}
                      aria-label={`${item.title} 완료`}
                      onChange={() => {
                        void toggleChecked(item)
                      }}
                    />
                    <span className="topic-card__author">{authorName(item.owner)}</span>
                    <time className="topic-card__date" dateTime={item.updated_at || item.created_at}>
                      {formatWrittenDate(item.updated_at || item.created_at)}
                    </time>
                    {editing ? (
                      <>
                        <button
                          type="button"
                          className="text-action"
                          onClick={() => openSaved(item)}
                        >
                          수정
                        </button>
                        <button
                          type="button"
                          className="topic-card__remove"
                          aria-label={`${item.title} 삭제`}
                          onClick={() => setPendingDelete(item)}
                        >
                          ×
                        </button>
                      </>
                    ) : null}
                  </div>
                  <h3 className="topic-card__title">{item.title}</h3>
                  {item.detail ? <p className="topic-card__detail">{item.detail}</p> : null}
                </article>
              ))}
            </div>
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
              {form.status === 'draft' ? '임시저장 안건' : form.status === 'saved' ? '안건 수정' : '안건 추가'}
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
                {form.status === 'saved' ? null : (
                  <>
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
                  </>
                )}
                <button type="submit" className="dialog__btn dialog__btn--primary" disabled={busy}>
                  {busy ? '저장 중' : '저장'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title="안건 삭제"
        message={
          pendingDelete?.title
            ? `${pendingDelete.title} 안건을 삭제할까요?`
            : '이 안건을 삭제할까요?'
        }
        confirmLabel="삭제"
        cancelLabel="취소"
        onConfirm={() => {
          void deleteItem(pendingDelete)
        }}
        onCancel={() => {
          if (!busy) setPendingDelete(null)
        }}
      />
    </section>
  )
}
