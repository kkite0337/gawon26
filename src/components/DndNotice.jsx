import { useState } from 'react'
import { DND_DAYS, formatTimeInput, isValidTime, loadDnd, saveDnd } from '../lib/dnd'

export default function DndNotice({ userId }) {
  const [open, setOpen] = useState(false)
  const [days, setDays] = useState([])
  const [startTime, setStartTime] = useState('00:00')
  const [endTime, setEndTime] = useState('00:00')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function openDialog() {
    setError('')
    setOpen(true)
    try {
      const saved = await loadDnd(userId)
      setDays(saved.days)
      setStartTime(saved.startTime)
      setEndTime(saved.endTime)
    } catch (err) {
      setDays([])
      setStartTime('00:00')
      setEndTime('00:00')
      setError(err.message || '방해금지모드를 불러오지 못했습니다.')
    }
  }

  function closeDialog() {
    if (busy) return
    setOpen(false)
    setError('')
  }

  function toggleDay(day) {
    setDays((prev) => (prev.includes(day) ? prev.filter((item) => item !== day) : [...prev, day].sort((a, b) => a - b)))
  }

  async function handleConfirm() {
    if (!isValidTime(startTime) || !isValidTime(endTime)) {
      setError('시간은 00:00처럼 24시간제로 적어 주세요.')
      return
    }
    setBusy(true)
    setError('')
    try {
      await saveDnd(userId, { days, startTime, endTime })
      setOpen(false)
    } catch (err) {
      setError(err.message || '방해금지모드를 저장하지 못했습니다.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <button type="button" className="text-btn" onClick={() => void openDialog()}>
        방해금지모드
      </button>
      {open ? (
        <div className="dialog-backdrop" role="presentation" onClick={closeDialog}>
          <div
            className="dialog dialog--dnd"
            role="dialog"
            aria-modal="true"
            aria-labelledby="dnd-title"
            onClick={(event) => event.stopPropagation()}
          >
            <h3 id="dnd-title" className="dialog__title">
              방해금지모드
            </h3>
            <div className="dnd-days" role="group" aria-label="요일">
              {DND_DAYS.map((day) => (
                <button
                  key={day.id}
                  type="button"
                  className={days.includes(day.id) ? 'dnd-days__item is-selected' : 'dnd-days__item'}
                  aria-pressed={days.includes(day.id)}
                  onClick={() => toggleDay(day.id)}
                >
                  {day.label}
                </button>
              ))}
            </div>
            <div className="dnd-time">
              <input
                type="text"
                inputMode="numeric"
                autoComplete="off"
                spellCheck="false"
                maxLength={5}
                value={startTime}
                aria-label="시작 시간"
                placeholder="00:00"
                onChange={(event) => setStartTime(formatTimeInput(event.target.value))}
              />
              <span aria-hidden="true">~</span>
              <input
                type="text"
                inputMode="numeric"
                autoComplete="off"
                spellCheck="false"
                maxLength={5}
                value={endTime}
                aria-label="종료 시간"
                placeholder="00:00"
                onChange={(event) => setEndTime(formatTimeInput(event.target.value))}
              />
            </div>
            {error ? <p className="form-error">{error}</p> : null}
            <div className="dialog__actions">
              <button
                type="button"
                className="dialog__btn dialog__btn--primary"
                disabled={busy}
                onClick={() => void handleConfirm()}
              >
                확인
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  )
}
