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

function addDays(isoDate, days) {
  const [year, month, day] = isoDate.split('-').map(Number)
  const next = new Date(Date.UTC(year, month - 1, day + days))
  const y = next.getUTCFullYear()
  const m = String(next.getUTCMonth() + 1).padStart(2, '0')
  const d = String(next.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function weekStartOf(isoDate) {
  const [year, month, day] = isoDate.split('-').map(Number)
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay()
  const mondayOffset = weekday === 0 ? -6 : 1 - weekday
  return addDays(isoDate, mondayOffset)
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

    async function load() {
      const today = seoulToday()
      const weekStart = weekStartOf(today)
      const [dailyRes, weeklyRes] = await Promise.all([
        supabase
          .from('habit_star_requests')
          .select('board, request_date, status')
          .eq('request_date', today)
          .eq('status', 'pending'),
        supabase
          .from('habit_weekly_star_requests')
          .select('board, week_start, item_id, stars, status')
          .eq('week_start', weekStart)
          .eq('status', 'pending'),
      ])
      if (!active) return
      const daily = (dailyRes.data ?? []).find((row) => BOARD_ROLES[row.board]?.challengerId === userId)
      if (daily) {
        setRequest({ kind: 'daily', board: daily.board, request_date: daily.request_date, stars: 1 })
        return
      }
      const weekly = (weeklyRes.data ?? []).find((row) => BOARD_ROLES[row.board]?.challengerId === userId)
      setRequest(
        weekly
          ? {
              kind: 'weekly',
              board: weekly.board,
              week_start: weekly.week_start,
              item_id: weekly.item_id,
              stars: weekly.stars,
            }
          : null,
      )
    }

    void load()
    const timer = setInterval(() => {
      void load()
    }, 2000)

    const channel = supabase
      .channel(`habit-star-${userId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'habit_star_requests' }, () => {
        void load()
      })
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'habit_weekly_star_requests' },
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
      const query =
        request.kind === 'weekly'
          ? supabase
              .from('habit_weekly_star_requests')
              .update({
                status: approve ? 'granted' : 'rejected',
                updated_at: new Date().toISOString(),
              })
              .eq('board', request.board)
              .eq('week_start', request.week_start)
              .eq('item_id', request.item_id)
              .eq('status', 'pending')
              .select('board')
          : supabase
              .from('habit_star_requests')
              .update({
                status: approve ? 'granted' : 'rejected',
                updated_at: new Date().toISOString(),
              })
              .eq('board', request.board)
              .eq('request_date', request.request_date)
              .eq('status', 'pending')
              .select('board')
      const { data, error } = await query
      if (error) throw error

      if (approve && data?.length) {
        const starBoard = pointsBoardForHabit(request.board)
        const { data: pointsRow, error: pointsReadError } = await supabase
          .from('board_points')
          .select('points')
          .eq('board', starBoard)
          .maybeSingle()
        if (pointsReadError) throw pointsReadError
        const nextPoints = (pointsRow?.points ?? 0) + (request.stars || 1)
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

  const weekly = request?.kind === 'weekly'
  return (
    <ConfirmDialog
      open={Boolean(request)}
      title="루틴 완료"
      message={
        weekly
          ? `일주일 습관을 완료했습니다. 별 ${request.stars}개를 부여하시겠습니까?`
          : '오늘의 루틴을 완료했습니다. 별을 부여하시겠습니까?'
      }
      confirmLabel="확인"
      cancelLabel="거절"
      onConfirm={() => void resolve(true)}
      onCancel={() => void resolve(false)}
    />
  )
}
