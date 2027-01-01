import { useEffect, useState } from 'react'
import ConfirmDialog from './ConfirmDialog'
import { BOARD_ROLES } from '../data/catalog'
import { supabase } from '../lib/supabase'

function seoulToday() {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date())
  const read = (type) => parts.find((part) => part.type === type)?.value ?? ''
  return `${read('year')}-${read('month')}-${read('day')}`
}

function pointsBoardForHabit(habitBoard) {
  return habitBoard === 'g' ? 'w' : 'g'
}

export default function HabitStarAlert({ userId }) {
  const [request, setRequest] = useState(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!supabase || !userId) return undefined

    let active = true
    const today = seoulToday()

    async function load() {
      const { data, error } = await supabase
        .from('habit_star_requests')
        .select('board, request_date, status')
        .eq('request_date', today)
        .eq('status', 'pending')
      if (!active || error) return
      const pending = (data ?? []).find((row) => BOARD_ROLES[row.board]?.challengerId === userId)
      setRequest(pending ?? null)
    }

    void load()
    const timer = setInterval(() => {
      void load()
    }, 2000)

    const channel = supabase
      .channel(`habit-star-${userId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'habit_star_requests' },
        () => {
          void load()
        },
      )
      .subscribe()

    return () => {
      active = false
      clearInterval(timer)
      void supabase.removeChannel(channel)
    }
  }, [userId])

  async function resolve(approve) {
    if (!supabase || !request || busy) return
    setBusy(true)
    try {
      const { data, error } = await supabase
        .from('habit_star_requests')
        .update({
          status: approve ? 'granted' : 'rejected',
          updated_at: new Date().toISOString(),
        })
        .eq('board', request.board)
        .eq('request_date', request.request_date)
        .eq('status', 'pending')
        .select('board')
      if (error) throw error

      if (approve && data?.length) {
        const starBoard = pointsBoardForHabit(request.board)
        const { data: pointsRow, error: pointsReadError } = await supabase
          .from('board_points')
          .select('points')
          .eq('board', starBoard)
          .maybeSingle()
        if (pointsReadError) throw pointsReadError
        const nextPoints = (pointsRow?.points ?? 0) + 1
        const { error: pointsError } = await supabase.from('board_points').upsert({
          board: starBoard,
          points: nextPoints,
          updated_at: new Date().toISOString(),
        })
        if (pointsError) throw pointsError
      }

      setRequest(null)
    } catch {
      // Keep the dialog open so the partner can try again.
    } finally {
      setBusy(false)
    }
  }

  return (
    <ConfirmDialog
      open={Boolean(request)}
      title="루틴 완료"
      message="오늘의 루틴을 완료했습니다. 별을 부여하시겠습니까?"
      confirmLabel="확인"
      cancelLabel="거절"
      onConfirm={() => void resolve(true)}
      onCancel={() => void resolve(false)}
    />
  )
}
