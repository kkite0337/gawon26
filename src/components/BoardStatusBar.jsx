import { useEffect, useState } from 'react'
import { BOARD_ROLES } from '../data/catalog'
import { notifyStarEditRequest } from '../lib/push'
import { supabase } from '../lib/supabase'

function seoulDateLabel() {
  return new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    weekday: 'long',
  }).format(new Date())
}

export default function BoardStatusBar({ boardKey, userId }) {
  const roles = BOARD_ROLES[boardKey]
  const isVerifier = userId === roles.verifierId
  const [dateLabel, setDateLabel] = useState(() => seoulDateLabel())
  const [points, setPoints] = useState(0)
  const [editAccess, setEditAccess] = useState(null)
  const [editingPoints, setEditingPoints] = useState(false)
  const [pointsDraft, setPointsDraft] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const timer = setInterval(() => {
      setDateLabel(seoulDateLabel())
    }, 15000)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    if (!supabase) return undefined

    let active = true

    async function load() {
      const { data, error: loadError } = await supabase
        .from('board_points')
        .select('points, edit_access')
        .eq('board', boardKey)
        .maybeSingle()
      if (!active) return
      if (loadError) {
        setError(loadError.message || '보유 별을 불러오지 못했습니다.')
        return
      }
      if (!data) {
        await supabase.from('board_points').upsert({ board: boardKey, points: 0 })
      }
      if (!active) return
      setPoints(data?.points ?? 0)
      setEditAccess(data?.edit_access ?? null)
    }

    void load()

    const channel = supabase
      .channel(`board-status-${boardKey}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'board_points', filter: `board=eq.${boardKey}` },
        (payload) => {
          if (!payload.new) return
          if (payload.new.points != null) setPoints(payload.new.points)
          setEditAccess(payload.new.edit_access ?? null)
        },
      )
      .subscribe()

    const timer = setInterval(() => {
      void load()
    }, 2000)

    return () => {
      active = false
      clearInterval(timer)
      void supabase.removeChannel(channel)
    }
  }, [boardKey])

  async function requestPointsEdit() {
    if (!supabase || busy || !isVerifier || editAccess) return
    setBusy(true)
    setError('')
    try {
      const { error: pointsError } = await supabase
        .from('board_points')
        .update({
          edit_access: 'pending',
          updated_at: new Date().toISOString(),
        })
        .eq('board', boardKey)
      if (pointsError) throw pointsError
      setEditAccess('pending')
      void notifyStarEditRequest(boardKey).catch(() => {})
    } catch (err) {
      setError(err.message || '별 개수 수정 요청에 실패했습니다.')
    } finally {
      setBusy(false)
    }
  }

  function startEditPoints() {
    if (!isVerifier || editAccess !== 'granted') return
    setPointsDraft(points)
    setEditingPoints(true)
  }

  async function savePoints() {
    if (!supabase || busy || !isVerifier || editAccess !== 'granted') return
    const nextPoints = Math.max(0, Math.floor(Number(pointsDraft) || 0))
    setBusy(true)
    setError('')
    try {
      const { error: pointsError } = await supabase
        .from('board_points')
        .update({
          points: nextPoints,
          edit_access: null,
          updated_at: new Date().toISOString(),
        })
        .eq('board', boardKey)
      if (pointsError) throw pointsError
      setPoints(nextPoints)
      setEditAccess(null)
      setEditingPoints(false)
    } catch (err) {
      setError(err.message || '별 개수 수정에 실패했습니다.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="board-status">
      <div className="board-status__row">
        <p className="board-status__date">{dateLabel}</p>
        <div className="points-badge" aria-label="보유 별">
          <div className="points-badge__label-row">
            {isVerifier ? (
              editingPoints ? (
                <button
                  type="button"
                  className="text-action text-action--strong"
                  disabled={busy}
                  onClick={() => void savePoints()}
                >
                  저장
                </button>
              ) : (
                <button
                  type="button"
                  className={
                    editAccess === 'granted'
                      ? 'text-action text-action--strong'
                      : 'text-action'
                  }
                  disabled={busy || editAccess === 'pending'}
                  onClick={() =>
                    editAccess === 'granted'
                      ? startEditPoints()
                      : void requestPointsEdit()
                  }
                >
                  수정
                </button>
              )
            ) : null}
            <span className="points-badge__label">보유 ★</span>
          </div>
          {editingPoints && isVerifier ? (
            <input
              className="edit-input edit-input--num points-badge__input"
              type="number"
              min="0"
              value={pointsDraft}
              onChange={(event) => setPointsDraft(event.target.value)}
              aria-label="보유 별 개수"
            />
          ) : (
            <strong className="points-badge__value">{points}</strong>
          )}
        </div>
      </div>
      {error ? <p className="form-error">{error}</p> : null}
      {isVerifier && editAccess === 'pending' ? (
        <p className="workspace__hint">보유 ★ 수정 승인 대기 중</p>
      ) : null}
    </div>
  )
}
