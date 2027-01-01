import { useEffect, useMemo, useRef, useState } from 'react'
import ConfirmDialog from '../components/ConfirmDialog'
import { BOARD_ROLES, CHALLENGES, REWARDS } from '../data/catalog'
import {
  notifyChallengeStarRequest,
  notifyCouponUseRequest,
  notifyFlashChallengeRegistered,
  notifyStarEditRequest,
} from '../lib/push'
import { supabase } from '../lib/supabase'

function cloneChallenges(list) {
  return list.map((item) => ({ ...item }))
}

function makeChallengeId() {
  return `c_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
}

function makeRewardId() {
  return `r_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
}

function makeFlashId() {
  return `f_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
}

function seoulNow() {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date())
  const read = (type) => parts.find((part) => part.type === type)?.value ?? ''
  return {
    date: `${read('year')}-${read('month')}-${read('day')}`,
    minutes: Number(read('hour')) * 60 + Number(read('minute')),
  }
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

function isFlashExpired(deadline) {
  if (!deadline) return false
  const now = seoulNow()
  if (deadline < now.date) return true
  if (deadline > now.date) return false
  return now.minutes >= 23 * 60 + 59
}

function earliestDeadline() {
  const now = seoulNow()
  if (now.minutes >= 23 * 60 + 59) return addDays(now.date, 1)
  return now.date
}

function formatFlashDate(deadline) {
  const [, month, day] = String(deadline).split('-')
  return `~${Number(month)}월${Number(day)}일`
}

function sortFlashesByDate(list) {
  return list
    .map((item, index) => ({ item, index }))
    .sort((a, b) => String(a.item.deadline).localeCompare(String(b.item.deadline)) || a.index - b.index)
    .map(({ item }) => item)
}

export default function ChallengePage({ boardKey, userId }) {
  const roles = BOARD_ROLES[boardKey]
  const isChallenger = userId === roles.challengerId
  const isVerifier = userId === roles.verifierId

  const [points, setPoints] = useState(0)
  const [editAccess, setEditAccess] = useState(null)
  const [challenges, setChallenges] = useState([])
  const [flashes, setFlashes] = useState([])
  const [rewards, setRewards] = useState([])
  const [loading, setLoading] = useState(true)
  const [editing, setEditing] = useState(false)
  const [editingFlash, setEditingFlash] = useState(false)
  const [editingRewards, setEditingRewards] = useState(false)
  const [editingPoints, setEditingPoints] = useState(false)
  const [pointsDraft, setPointsDraft] = useState(0)
  const [vouchers, setVouchers] = useState([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [dialog, setDialog] = useState(null)
  const [habitRequests, setHabitRequests] = useState([])
  const [challengeRequests, setChallengeRequests] = useState([])
  const editingRef = useRef(false)
  const editingFlashRef = useRef(false)
  const editingRewardsRef = useRef(false)

  const pendingVouchers = useMemo(
    () => vouchers.filter((item) => item.status === 'pending'),
    [vouchers],
  )
  const ownedVouchers = useMemo(
    () => vouchers.filter((item) => item.status === 'owned' || item.status === 'pending'),
    [vouchers],
  )

  useEffect(() => {
    editingRef.current = editing
  }, [editing])

  useEffect(() => {
    editingFlashRef.current = editingFlash
  }, [editingFlash])

  useEffect(() => {
    editingRewardsRef.current = editingRewards
  }, [editingRewards])

  useEffect(() => {
    if (!supabase) {
      setLoading(false)
      return undefined
    }

    let active = true
    setLoading(true)

    async function ensureChallengeItems(rows) {
      if (rows.length > 0) return rows
      const seed = CHALLENGES.map((item, index) => ({
        id: item.id,
        board: boardKey,
        name: item.name,
        points: item.points,
        sort_order: index,
      }))
      const { error: seedError } = await supabase.from('challenge_items').insert(seed)
      if (seedError) throw seedError
      return seed
    }

    async function loadChallenges() {
      const { data, error: itemsError } = await supabase
        .from('challenge_items')
        .select('id, name, points, sort_order')
        .eq('board', boardKey)
        .order('sort_order', { ascending: true })

      if (itemsError) throw itemsError
      const rows = await ensureChallengeItems(data ?? [])
      return rows.map((row) => ({
        id: row.id,
        name: row.name,
        points: row.points,
      }))
    }

    async function ensureRewardItems(rows) {
      if (rows.length > 0) return rows
      const seed = REWARDS.map((item, index) => ({
        id: item.id,
        board: boardKey,
        name: item.name,
        cost: item.cost,
        sort_order: index,
      }))
      const { error: seedError } = await supabase.from('reward_items').insert(seed)
      if (seedError) throw seedError
      return seed
    }

    async function loadRewards() {
      const { data, error: itemsError } = await supabase
        .from('reward_items')
        .select('id, name, cost, sort_order')
        .eq('board', boardKey)
        .order('sort_order', { ascending: true })

      if (itemsError) throw itemsError
      const rows = await ensureRewardItems(data ?? [])
      return rows.map((row) => ({
        id: row.id,
        name: row.name,
        cost: row.cost,
      }))
    }

    async function loadFlashes() {
      const { data, error: itemsError } = await supabase
        .from('flash_challenges')
        .select('id, name, points, deadline, sort_order')
        .eq('board', boardKey)
        .order('deadline', { ascending: true })

      if (itemsError) throw itemsError
      const rows = (data ?? []).map((row) => ({
        id: row.id,
        name: row.name,
        points: row.points,
        deadline: row.deadline,
      }))
      const expiredIds = rows.filter((item) => isFlashExpired(item.deadline)).map((item) => item.id)
      if (expiredIds.length > 0) {
        const { error: purgeError } = await supabase
          .from('flash_challenges')
          .delete()
          .eq('board', boardKey)
          .in('id', expiredIds)
        if (purgeError) throw purgeError
      }
      return sortFlashesByDate(rows.filter((item) => !isFlashExpired(item.deadline)))
    }

    async function load() {
      try {
        const [pointsRes, vouchersRes, challengeList, rewardList] = await Promise.all([
          supabase
            .from('board_points')
            .select('points, edit_access')
            .eq('board', boardKey)
            .maybeSingle(),
          supabase
            .from('vouchers')
            .select('id, reward_id, reward_name, cost, status, created_at')
            .eq('board', boardKey)
            .order('created_at', { ascending: false }),
          loadChallenges(),
          loadRewards(),
        ])
        let flashList = []
        let flashOk = true
        try {
          flashList = await loadFlashes()
        } catch (flashError) {
          flashOk = false
          if (!active) return
          setError(flashError.message || '돌발 챌린지를 불러오지 못했습니다.')
        }

        if (!active) return

        if (pointsRes.error || vouchersRes.error) {
          setError(pointsRes.error?.message || vouchersRes.error?.message || '불러오기 실패')
          return
        }

        if (!pointsRes.data) {
          await supabase.from('board_points').upsert({ board: boardKey, points: 0 })
        }

        setPoints(pointsRes.data?.points ?? 0)
        setEditAccess(pointsRes.data?.edit_access ?? null)
        setVouchers(vouchersRes.data ?? [])
        if (!editingRef.current) {
          setChallenges(cloneChallenges(challengeList))
        }
        if (!editingFlashRef.current) {
          setFlashes(cloneChallenges(flashList))
        }
        if (!editingRewardsRef.current) {
          setRewards(cloneChallenges(rewardList))
        }
        if (flashOk) setError('')
      } catch (err) {
        if (!active) return
        setError(err.message || '불러오기 실패')
      } finally {
        if (active) setLoading(false)
      }
    }

    void load()

    const channel = supabase
      .channel(`challenge-${boardKey}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'board_points', filter: `board=eq.${boardKey}` },
        (payload) => {
          if (!payload.new) return
          if (payload.new.points != null) setPoints(payload.new.points)
          setEditAccess(payload.new.edit_access ?? null)
        },
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'challenge_items',
          filter: `board=eq.${boardKey}`,
        },
        () => {
          if (editingRef.current) return
          void loadChallenges()
            .then((list) => {
              if (!editingRef.current) setChallenges(cloneChallenges(list))
            })
            .catch((err) => setError(err.message || '목록 동기화 실패'))
        },
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'flash_challenges',
          filter: `board=eq.${boardKey}`,
        },
        () => {
          if (editingFlashRef.current) return
          void loadFlashes()
            .then((list) => {
              if (!editingFlashRef.current) setFlashes(cloneChallenges(list))
            })
            .catch((err) => setError(err.message || '돌발 챌린지 동기화 실패'))
        },
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'reward_items',
          filter: `board=eq.${boardKey}`,
        },
        () => {
          if (editingRewardsRef.current) return
          void loadRewards()
            .then((list) => {
              if (!editingRewardsRef.current) setRewards(cloneChallenges(list))
            })
            .catch((err) => setError(err.message || '쿠폰 목록 동기화 실패'))
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'vouchers', filter: `board=eq.${boardKey}` },
        () => {
          void supabase
            .from('vouchers')
            .select('id, reward_id, reward_name, cost, status, created_at')
            .eq('board', boardKey)
            .order('created_at', { ascending: false })
            .then(({ data, error: fetchError }) => {
              if (fetchError) {
                setError(fetchError.message)
                return
              }
              setVouchers(data ?? [])
            })
        },
      )
      .subscribe()

    const flashTimer = setInterval(() => {
      if (editingFlashRef.current) return
      void loadFlashes()
        .then((list) => {
          if (!editingFlashRef.current) setFlashes(cloneChallenges(list))
        })
        .catch((err) => setError(err.message || '돌발 챌린지 동기화 실패'))
    }, 30000)

    const timer = setInterval(async () => {
      const { data, error: refreshError } = await supabase
        .from('board_points')
        .select('points, edit_access')
        .eq('board', boardKey)
        .maybeSingle()
      if (!active || refreshError || !data) return
      setPoints(data.points ?? 0)
      setEditAccess(data.edit_access ?? null)
    }, 2000)

    return () => {
      active = false
      clearInterval(timer)
      clearInterval(flashTimer)
      void supabase.removeChannel(channel)
    }
  }, [boardKey])

  useEffect(() => {
    if (!supabase || !isVerifier) {
      setHabitRequests([])
      return undefined
    }

    let active = true
    const habitBoard = boardKey

    async function loadHabitRequests() {
      const today = seoulNow().date
      const weekStart = weekStartOf(today)
      const [dailyRes, weeklyRes, weeklyItemRes] = await Promise.all([
        supabase
          .from('habit_star_requests')
          .select('board, request_date, status')
          .eq('board', habitBoard)
          .eq('request_date', today)
          .eq('status', 'pending'),
        supabase
          .from('habit_weekly_star_requests')
          .select('board, week_start, item_id, stars, status')
          .eq('board', habitBoard)
          .eq('week_start', weekStart)
          .eq('status', 'pending'),
        supabase.from('habit_weekly_items').select('id, name').eq('board', habitBoard),
      ])
      if (!active) return
      if (dailyRes.error || weeklyRes.error) {
        setHabitRequests([])
        return
      }
      const weeklyNames = Object.fromEntries(
        (weeklyItemRes.data ?? []).map((item) => [item.id, item.name]),
      )
      setHabitRequests([
        ...(dailyRes.data ?? []).map((row) => ({
          kind: 'daily',
          board: row.board,
          request_date: row.request_date,
          stars: 1,
        })),
        ...(weeklyRes.data ?? []).map((row) => ({
          kind: 'weekly',
          board: row.board,
          week_start: row.week_start,
          item_id: row.item_id,
          name: weeklyNames[row.item_id] || '',
          stars: row.stars,
        })),
      ])
    }

    void loadHabitRequests()
    const timer = setInterval(() => {
      void loadHabitRequests()
    }, 2000)
    const channel = supabase
      .channel(`habit-grant-${boardKey}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'habit_star_requests' }, () => {
        void loadHabitRequests()
      })
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'habit_weekly_star_requests' },
        () => {
          void loadHabitRequests()
        },
      )
      .subscribe()

    return () => {
      active = false
      clearInterval(timer)
      void supabase.removeChannel(channel)
    }
  }, [boardKey, isVerifier])

  useEffect(() => {
    if (!supabase) {
      setChallengeRequests([])
      return undefined
    }

    let active = true

    async function loadChallengeRequests() {
      const { data, error: requestError } = await supabase
        .from('challenge_star_requests')
        .select('id, board, challenge_id, challenge_name, points, status')
        .eq('board', boardKey)
        .eq('status', 'pending')
        .order('created_at', { ascending: true })
      if (!active) return
      if (requestError) {
        setChallengeRequests([])
        return
      }
      setChallengeRequests(data ?? [])
    }

    void loadChallengeRequests()
    const channel = supabase
      .channel(`challenge-star-${boardKey}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'challenge_star_requests',
          filter: `board=eq.${boardKey}`,
        },
        () => {
          void loadChallengeRequests()
        },
      )
      .subscribe()

    return () => {
      active = false
      void supabase.removeChannel(channel)
    }
  }, [boardKey])

  async function completeChallenge(challenge) {
    if (!supabase || busy || editing) return
    setBusy(true)
    setError('')
    try {
      const nextPoints = points + challenge.points
      const { error: pointsError } = await supabase.from('board_points').upsert({
        board: boardKey,
        points: nextPoints,
        updated_at: new Date().toISOString(),
      })
      if (pointsError) throw pointsError

      const pending = challengeRequests.find((item) => item.challenge_id === challenge.id)
      if (pending) {
        const { error: requestError } = await supabase
          .from('challenge_star_requests')
          .update({
            status: 'granted',
            updated_at: new Date().toISOString(),
          })
          .eq('id', pending.id)
          .eq('status', 'pending')
        if (requestError) throw requestError
        setChallengeRequests((prev) => prev.filter((item) => item.id !== pending.id))
      }

      setPoints(nextPoints)
    } catch (err) {
      setError(err.message || '체크에 실패했습니다.')
    } finally {
      setBusy(false)
    }
  }

  async function requestChallengeStar(challenge) {
    if (!supabase || busy || !isChallenger) return
    if (challengeRequests.some((item) => item.challenge_id === challenge.id)) return
    setBusy(true)
    setError('')
    try {
      const { data, error: requestError } = await supabase
        .from('challenge_star_requests')
        .insert({
          board: boardKey,
          challenge_id: challenge.id,
          challenge_name: challenge.name,
          points: challenge.points,
          status: 'pending',
          requested_by: userId,
        })
        .select('id, board, challenge_id, challenge_name, points, status')
        .single()
      if (requestError) throw requestError
      setChallengeRequests((prev) => [...prev, data])
      void notifyChallengeStarRequest(boardKey, data.id).catch(() => {})
    } catch (err) {
      setError(err.message || '별 부여 요청에 실패했습니다.')
    } finally {
      setBusy(false)
    }
  }

  async function resolveChallengeRequest(request, approve) {
    if (!supabase || busy || !isVerifier) return
    setBusy(true)
    setError('')
    try {
      const { data, error: requestError } = await supabase
        .from('challenge_star_requests')
        .update({
          status: approve ? 'granted' : 'rejected',
          updated_at: new Date().toISOString(),
        })
        .eq('id', request.id)
        .eq('status', 'pending')
        .select('id')
      if (requestError) throw requestError

      if (approve && data?.length) {
        const { data: pointsRow, error: pointsReadError } = await supabase
          .from('board_points')
          .select('points')
          .eq('board', boardKey)
          .maybeSingle()
        if (pointsReadError) throw pointsReadError
        const nextPoints = (pointsRow?.points ?? 0) + (request.points || 1)
        const { error: pointsError } = await supabase.from('board_points').upsert({
          board: boardKey,
          points: nextPoints,
          updated_at: new Date().toISOString(),
        })
        if (pointsError) throw pointsError
        setPoints(nextPoints)
      }

      setChallengeRequests((prev) => prev.filter((item) => item.id !== request.id))
    } catch (err) {
      setError(err.message || '별 부여 요청 처리에 실패했습니다.')
    } finally {
      setBusy(false)
    }
  }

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

  function startEdit() {
    if (!isVerifier) return
    setEditing(true)
  }

  function addChallenge() {
    if (!isVerifier) return
    setEditing(true)
    setChallenges((prev) => [
      ...prev,
      { id: makeChallengeId(), name: '새 챌린지', points: 1 },
    ])
  }

  function updateChallenge(id, patch) {
    setChallenges((prev) =>
      prev.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    )
  }

  function askDeleteChallenge(challenge) {
    if (!isVerifier) return
    setDialog({
      type: 'deleteChallenge',
      challenge,
      title: '챌린지 삭제',
      message: `"${challenge.name || '이 항목'}"을(를) 삭제할까요?`,
    })
  }

  function removeChallenge(challengeId) {
    setChallenges((prev) => prev.filter((item) => item.id !== challengeId))
    setDialog(null)
  }

  async function saveChallenges() {
    if (!supabase || busy || !isVerifier) return

    const cleaned = challenges
      .map((item) => ({
        id: item.id,
        board: boardKey,
        name: item.name.trim(),
        points: Math.min(10, Math.max(1, Number(item.points) || 1)),
      }))
      .sort((a, b) => a.points - b.points)
      .map((item, index) => ({ ...item, sort_order: index }))

    if (cleaned.some((item) => !item.name)) {
      setError('챌린지 제목을 모두 입력해 주세요.')
      return
    }

    setBusy(true)
    setError('')
    try {
      const { error: deleteError } = await supabase
        .from('challenge_items')
        .delete()
        .eq('board', boardKey)
      if (deleteError) throw deleteError

      if (cleaned.length > 0) {
        const { error: insertError } = await supabase.from('challenge_items').insert(cleaned)
        if (insertError) throw insertError
      }

      setChallenges(
        cleaned.map((item) => ({
          id: item.id,
          name: item.name,
          points: item.points,
        })),
      )
      setEditing(false)
    } catch (err) {
      setError(err.message || '저장에 실패했습니다.')
    } finally {
      setBusy(false)
    }
  }

  function startEditFlash() {
    if (!isVerifier) return
    setEditingFlash(true)
  }

  function addFlash() {
    if (!isVerifier) return
    setEditingFlash(true)
    setFlashes((prev) =>
      sortFlashesByDate([
        ...prev,
        { id: makeFlashId(), name: '새 챌린지', points: 1, deadline: earliestDeadline() },
      ]),
    )
  }

  function updateFlash(id, patch) {
    setFlashes((prev) =>
      sortFlashesByDate(prev.map((item) => (item.id === id ? { ...item, ...patch } : item))),
    )
  }

  function askDeleteFlash(item) {
    if (!isVerifier) return
    setDialog({
      type: 'deleteFlash',
      flash: item,
      title: '돌발 챌린지 삭제',
      message: `"${item.name || '이 항목'}"을(를) 삭제할까요?`,
    })
  }

  function removeFlash(flashId) {
    setFlashes((prev) => prev.filter((item) => item.id !== flashId))
    setDialog(null)
  }

  async function saveFlashes() {
    if (!supabase || busy || !isVerifier) return

    const cleaned = flashes
      .map((item) => ({
        id: item.id,
        board: boardKey,
        name: item.name.trim(),
        points: Math.min(10, Math.max(1, Number(item.points) || 1)),
        deadline: item.deadline,
      }))
      .sort((a, b) => String(a.deadline).localeCompare(String(b.deadline)))
      .map((item, index) => ({ ...item, sort_order: index }))

    if (cleaned.some((item) => !item.name)) {
      setError('돌발 챌린지 제목을 모두 입력해 주세요.')
      return
    }
    if (cleaned.some((item) => !item.deadline)) {
      setError('돌발 챌린지 마감 날짜를 모두 선택해 주세요.')
      return
    }
    if (cleaned.some((item) => isFlashExpired(item.deadline))) {
      setError('마감 시각이 지난 돌발 챌린지는 저장할 수 없습니다.')
      return
    }

    setBusy(true)
    setError('')
    try {
      const { data: existing, error: existingError } = await supabase
        .from('flash_challenges')
        .select('id')
        .eq('board', boardKey)
      if (existingError) throw existingError
      const existingIds = new Set((existing ?? []).map((item) => item.id))
      const registeredNew = cleaned.some((item) => !existingIds.has(item.id))

      const { error: deleteError } = await supabase
        .from('flash_challenges')
        .delete()
        .eq('board', boardKey)
      if (deleteError) throw deleteError

      if (cleaned.length > 0) {
        const { error: insertError } = await supabase.from('flash_challenges').insert(cleaned)
        if (insertError) throw insertError
      }

      setFlashes(
        cleaned.map((item) => ({
          id: item.id,
          name: item.name,
          points: item.points,
          deadline: item.deadline,
        })),
      )
      setEditingFlash(false)
      if (registeredNew) void notifyFlashChallengeRegistered(boardKey).catch(() => {})
    } catch (err) {
      setError(err.message || '저장에 실패했습니다.')
    } finally {
      setBusy(false)
    }
  }

  async function selectFlash(item) {
    if (!supabase || busy || editingFlash || !isVerifier) return
    setBusy(true)
    setError('')
    try {
      if (isFlashExpired(item.deadline)) {
        const { error: deleteError } = await supabase
          .from('flash_challenges')
          .delete()
          .eq('board', boardKey)
          .eq('id', item.id)
        if (deleteError) throw deleteError
        setFlashes((prev) => prev.filter((row) => row.id !== item.id))
        return
      }

      const nextPoints = points + item.points
      const { error: pointsError } = await supabase.from('board_points').upsert({
        board: boardKey,
        points: nextPoints,
        updated_at: new Date().toISOString(),
      })
      if (pointsError) throw pointsError

      const { error: deleteError } = await supabase
        .from('flash_challenges')
        .delete()
        .eq('board', boardKey)
        .eq('id', item.id)
      if (deleteError) throw deleteError

      setPoints(nextPoints)
      setFlashes((prev) => prev.filter((row) => row.id !== item.id))
    } catch (err) {
      setError(err.message || '선택에 실패했습니다.')
    } finally {
      setBusy(false)
    }
  }

  function startEditRewards() {
    if (!isVerifier) return
    setEditingRewards(true)
  }

  function addReward() {
    if (!isVerifier) return
    setEditingRewards(true)
    setRewards((prev) => [...prev, { id: makeRewardId(), name: '새 쿠폰', cost: 1 }])
  }

  function updateReward(id, patch) {
    setRewards((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)))
  }

  function askDeleteReward(reward) {
    if (!isVerifier) return
    setDialog({
      type: 'deleteReward',
      reward,
      title: '쿠폰 삭제',
      message: `"${reward.name || '이 항목'}"을(를) 삭제할까요?`,
    })
  }

  function removeReward(rewardId) {
    setRewards((prev) => prev.filter((item) => item.id !== rewardId))
    setDialog(null)
  }

  async function saveRewards() {
    if (!supabase || busy || !isVerifier) return

    const cleaned = rewards
      .map((item) => ({
        id: item.id,
        board: boardKey,
        name: item.name.trim(),
        cost: Math.min(99, Math.max(1, Number(item.cost) || 1)),
      }))
      .sort((a, b) => a.cost - b.cost)
      .map((item, index) => ({ ...item, sort_order: index }))

    if (cleaned.some((item) => !item.name)) {
      setError('쿠폰 제목을 모두 입력해 주세요.')
      return
    }

    setBusy(true)
    setError('')
    try {
      const { error: deleteError } = await supabase
        .from('reward_items')
        .delete()
        .eq('board', boardKey)
      if (deleteError) throw deleteError

      if (cleaned.length > 0) {
        const { error: insertError } = await supabase.from('reward_items').insert(cleaned)
        if (insertError) throw insertError
      }

      setRewards(
        cleaned.map((item) => ({
          id: item.id,
          name: item.name,
          cost: item.cost,
        })),
      )
      setEditingRewards(false)
    } catch (err) {
      setError(err.message || '저장에 실패했습니다.')
    } finally {
      setBusy(false)
    }
  }

  function askClaimReward(reward) {
    if (!isChallenger || points < reward.cost) return
    setDialog({
      type: 'claim',
      reward,
      title: '쿠폰 획득',
      message: `${reward.name} 쿠폰을 ${reward.cost}점으로 바꿀까요?\n현재 점수 ${points} → ${points - reward.cost}`,
    })
  }

  async function claimReward(reward) {
    if (!supabase || busy) return
    setBusy(true)
    setError('')
    try {
      if (points < reward.cost) {
        throw new Error('점수가 부족합니다.')
      }
      const nextPoints = points - reward.cost
      const { error: pointsError } = await supabase.from('board_points').upsert({
        board: boardKey,
        points: nextPoints,
        updated_at: new Date().toISOString(),
      })
      if (pointsError) throw pointsError

      const { data, error: voucherError } = await supabase
        .from('vouchers')
        .insert({
          board: boardKey,
          reward_id: reward.id,
          reward_name: reward.name,
          cost: reward.cost,
          status: 'owned',
        })
        .select('id, reward_id, reward_name, cost, status, created_at')
        .single()
      if (voucherError) throw voucherError

      setPoints(nextPoints)
      setVouchers((prev) => [data, ...prev])
    } catch (err) {
      setError(err.message || '쿠폰 획득에 실패했습니다.')
    } finally {
      setBusy(false)
      setDialog(null)
    }
  }

  async function resolveHabitRequest(request, approve) {
    if (!supabase || busy || !isVerifier) return
    setBusy(true)
    setError('')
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
      const { data, error: requestError } = await query
      if (requestError) throw requestError

      if (approve && data?.length) {
        const { data: pointsRow, error: pointsReadError } = await supabase
          .from('board_points')
          .select('points')
          .eq('board', request.board)
          .maybeSingle()
        if (pointsReadError) throw pointsReadError
        const nextPoints = (pointsRow?.points ?? 0) + (request.stars || 1)
        const { error: pointsError } = await supabase.from('board_points').upsert({
          board: request.board,
          points: nextPoints,
          updated_at: new Date().toISOString(),
        })
        if (pointsError) throw pointsError
        if (request.board === boardKey) setPoints(nextPoints)
      }

      setHabitRequests((prev) =>
        prev.filter((item) =>
          request.kind === 'weekly'
            ? !(item.kind === 'weekly' && item.item_id === request.item_id)
            : item.kind !== 'daily',
        ),
      )
    } catch (err) {
      setError(err.message || '별 부여 요청 처리에 실패했습니다.')
    } finally {
      setBusy(false)
    }
  }

  function askUseVoucher(voucher) {
    if (!isChallenger || voucher.status !== 'owned') return
    setDialog({
      type: 'use',
      voucher,
      title: '쿠폰 사용',
      message: `${voucher.reward_name} 쿠폰을 사용할까요?\n${roles.verifierName}에게 확인 요청이 갑니다.`,
    })
  }

  async function requestUseVoucher(voucher) {
    if (!supabase || busy) return
    setBusy(true)
    setError('')
    try {
      const { error: updateError } = await supabase
        .from('vouchers')
        .update({ status: 'pending' })
        .eq('id', voucher.id)
      if (updateError) throw updateError
      setVouchers((prev) =>
        prev.map((item) =>
          item.id === voucher.id ? { ...item, status: 'pending' } : item,
        ),
      )
      void notifyCouponUseRequest(boardKey, voucher.id).catch(() => {})
    } catch (err) {
      setError(err.message || '사용 요청에 실패했습니다.')
    } finally {
      setBusy(false)
      setDialog(null)
    }
  }

  async function resolveUseRequest(voucher, approve) {
    if (!supabase || busy || !isVerifier) return
    setBusy(true)
    setError('')
    try {
      const nextStatus = approve ? 'used' : 'owned'
      const { error: updateError } = await supabase
        .from('vouchers')
        .update({ status: nextStatus })
        .eq('id', voucher.id)
      if (updateError) throw updateError
      setVouchers((prev) =>
        prev.map((item) =>
          item.id === voucher.id ? { ...item, status: nextStatus } : item,
        ),
      )
    } catch (err) {
      setError(err.message || '처리에 실패했습니다.')
    } finally {
      setBusy(false)
    }
  }

  function handleDialogConfirm() {
    if (!dialog) return
    if (dialog.type === 'claim') void claimReward(dialog.reward)
    if (dialog.type === 'use') void requestUseVoucher(dialog.voucher)
    if (dialog.type === 'deleteChallenge') removeChallenge(dialog.challenge.id)
    if (dialog.type === 'deleteFlash') removeFlash(dialog.flash.id)
    if (dialog.type === 'deleteReward') removeReward(dialog.reward.id)
  }

  if (loading) {
    return (
      <section className="workspace__panel challenge">
        <div className="challenge__header">
          <h2 className="page-title">{roles.title}</h2>
        </div>
        <p className="status-line">로딩 중</p>
      </section>
    )
  }

  return (
    <section className="workspace__panel challenge">
      <div className="challenge__header">
        <h2 className="page-title">{roles.title}</h2>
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

      {isVerifier && habitRequests.length > 0 ? (
        <div className="panel-card use-requests">
          <div className="panel-card__head">
            <h3 className="section-title">습관 별 부여 요청</h3>
          </div>
          <ul className="item-list">
            {habitRequests.map((request) => (
              <li
                key={request.kind === 'weekly' ? `weekly-${request.item_id}` : 'daily'}
                className="item-list__row item-list__row--request"
              >
                <div>
                  {roles.challengerName}님이{' '}
                  <strong>
                    {request.kind === 'weekly'
                      ? `일주일${request.name ? ` - ${request.name}` : ''}`
                      : '매일'}
                  </strong>{' '}
                  습관을 완료했습니다 (별 {request.stars}개)
                </div>
                <div className="item-list__actions">
                  <button
                    type="button"
                    className="chip-btn chip-btn--primary"
                    disabled={busy}
                    onClick={() => void resolveHabitRequest(request, true)}
                  >
                    확인
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label="거절"
                    disabled={busy}
                    onClick={() => void resolveHabitRequest(request, false)}
                  >
                    ×
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {isVerifier && challengeRequests.length > 0 ? (
        <div className="panel-card use-requests">
          <div className="panel-card__head">
            <h3 className="section-title">챌린지 별 부여 요청</h3>
          </div>
          <ul className="item-list">
            {challengeRequests.map((request) => (
              <li key={request.id} className="item-list__row item-list__row--request">
                <div>
                  {roles.challengerName}님이 <strong>{request.challenge_name}</strong> 항목을
                  완료했습니다
                </div>
                <div className="item-list__actions">
                  <button
                    type="button"
                    className="chip-btn chip-btn--primary"
                    disabled={busy}
                    onClick={() => void resolveChallengeRequest(request, true)}
                  >
                    확인
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label="거절"
                    disabled={busy}
                    onClick={() => void resolveChallengeRequest(request, false)}
                  >
                    ×
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {isVerifier && pendingVouchers.length > 0 ? (
        <div className="panel-card use-requests">
          <div className="panel-card__head">
            <h3 className="section-title">쿠폰 사용 요청</h3>
          </div>
          <ul className="item-list">
            {pendingVouchers.map((voucher) => (
              <li key={voucher.id} className="item-list__row item-list__row--request">
                <div>
                  <strong>{roles.challengerName}</strong>님이{' '}
                  <strong>{voucher.reward_name}</strong> 쿠폰을 사용하려고 합니다.
                </div>
                <div className="item-list__actions">
                  <button
                    type="button"
                    className="chip-btn chip-btn--primary"
                    disabled={busy}
                    onClick={() => void resolveUseRequest(voucher, true)}
                  >
                    확인
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label="거절"
                    disabled={busy}
                    onClick={() => void resolveUseRequest(voucher, false)}
                  >
                    ×
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="challenge__grid">
        <div className="challenge__col">
          <div className="panel-card challenge__flash">
            <div className="panel-card__head">
              <h3 className="section-title">돌발 챌린지</h3>
              {isVerifier ? (
                <div className="panel-card__actions">
                  <button type="button" className="text-action" disabled={busy} onClick={addFlash}>
                    추가
                  </button>
                  <button
                    type="button"
                    className="text-action"
                    disabled={busy}
                    onClick={startEditFlash}
                  >
                    수정
                  </button>
                  <button
                    type="button"
                    className="text-action text-action--strong"
                    disabled={busy || !editingFlash}
                    onClick={() => void saveFlashes()}
                  >
                    저장
                  </button>
                </div>
              ) : null}
            </div>
            {flashes.length === 0 && !editingFlash ? (
              <p className="workspace__hint">등록된 돌발 챌린지가 없습니다.</p>
            ) : (
              <ul className="item-list">
                {flashes.map((item) => (
                  <li key={item.id} className="item-list__row">
                    {editingFlash && isVerifier ? (
                      <div className="item-list__inline item-list__inline--edit">
                        <input
                          className="edit-input edit-input--date"
                          type="date"
                          min={earliestDeadline()}
                          value={item.deadline}
                          onChange={(event) =>
                            updateFlash(item.id, { deadline: event.target.value })
                          }
                          aria-label="마감 날짜"
                        />
                        <input
                          className="edit-input"
                          value={item.name}
                          onChange={(event) => updateFlash(item.id, { name: event.target.value })}
                          aria-label="돌발 챌린지 제목"
                        />
                        <label className="star-edit">
                          <span>★</span>
                          <input
                            className="edit-input edit-input--num"
                            type="number"
                            min="1"
                            max="10"
                            value={item.points}
                            onChange={(event) =>
                              updateFlash(item.id, { points: Number(event.target.value) })
                            }
                            aria-label="별 개수"
                          />
                        </label>
                      </div>
                    ) : isVerifier ? (
                      <div className="item-list__inline item-list__inline--flash">
                        <span className="flash-date">{formatFlashDate(item.deadline)}</span>
                        <span className="item-list__name">{item.name}</span>
                        <span className="item-list__stars" aria-label={`${item.points}점`}>
                          {'★'.repeat(item.points)}
                        </span>
                      </div>
                    ) : (
                      <div className="item-list__inline item-list__inline--flash">
                        <span className="flash-date">{formatFlashDate(item.deadline)}</span>
                        <span className="item-list__name">{item.name}</span>
                      </div>
                    )}
                    {editingFlash && isVerifier ? (
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label="삭제"
                        disabled={busy}
                        onClick={() => askDeleteFlash(item)}
                      >
                        ×
                      </button>
                    ) : isVerifier ? (
                      <button
                        type="button"
                        className="chip-btn chip-btn--primary"
                        disabled={busy}
                        onClick={() => void selectFlash(item)}
                      >
                        선택
                      </button>
                    ) : (
                      <span className="item-list__stars item-list__stars--end" aria-label={`${item.points}점`}>
                        {'★'.repeat(item.points)}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="panel-card challenge__tasks">
            <div className="panel-card__head">
              <h3 className="section-title">챌린지 목록</h3>
              {isVerifier ? (
                <div className="panel-card__actions">
                  <button
                    type="button"
                    className="text-action"
                    disabled={busy}
                    onClick={addChallenge}
                  >
                    추가
                  </button>
                  <button
                    type="button"
                    className="text-action"
                    disabled={busy}
                    onClick={startEdit}
                  >
                    수정
                  </button>
                  <button
                    type="button"
                    className="text-action text-action--strong"
                    disabled={busy || !editing}
                    onClick={() => void saveChallenges()}
                  >
                    저장
                  </button>
                </div>
              ) : null}
            </div>
            <ul className="item-list">
              {challenges.map((challenge) => (
                <li key={challenge.id} className="item-list__row">
                  {editing && isVerifier ? (
                    <div className="item-list__inline item-list__inline--edit">
                      <input
                        className="edit-input"
                        value={challenge.name}
                        onChange={(event) =>
                          updateChallenge(challenge.id, { name: event.target.value })
                        }
                        aria-label="챌린지 제목"
                      />
                      <label className="star-edit">
                        <span>★</span>
                        <input
                          className="edit-input edit-input--num"
                          type="number"
                          min="1"
                          max="10"
                          value={challenge.points}
                          onChange={(event) =>
                            updateChallenge(challenge.id, {
                              points: Number(event.target.value),
                            })
                          }
                          aria-label="별 개수"
                        />
                      </label>
                    </div>
                  ) : isVerifier ? (
                    <div className="item-list__inline">
                      <span className="item-list__name">{challenge.name}</span>
                      <span
                        className="item-list__stars"
                        aria-label={`${challenge.points}점`}
                      >
                        {'★'.repeat(challenge.points)}
                      </span>
                    </div>
                  ) : (
                    <span className="item-list__name">{challenge.name}</span>
                  )}
                  {editing && isVerifier ? (
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label="삭제"
                      disabled={busy}
                      onClick={() => askDeleteChallenge(challenge)}
                    >
                      ×
                    </button>
                  ) : isVerifier ? (
                    <button
                      type="button"
                      className="chip-btn chip-btn--primary"
                      disabled={busy}
                      onClick={() => void completeChallenge(challenge)}
                    >
                      체크
                    </button>
                  ) : (
                    <span className="item-list__end">
                      <span
                        className="item-list__stars item-list__stars--end"
                        aria-label={`${challenge.points}점`}
                      >
                        {'★'.repeat(challenge.points)}
                      </span>
                      {isChallenger ? (
                        <button
                          type="button"
                          className="chip-btn chip-btn--primary"
                          disabled={
                            busy ||
                            challengeRequests.some((item) => item.challenge_id === challenge.id)
                          }
                          onClick={() => void requestChallengeStar(challenge)}
                        >
                          {challengeRequests.some((item) => item.challenge_id === challenge.id)
                            ? '대기'
                            : '요청'}
                        </button>
                      ) : null}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="challenge__col challenge__col--right">
          <div className="panel-card challenge__rewards">
            <div className="panel-card__head">
              <h3 className="section-title">쿠폰 목록</h3>
              {isVerifier ? (
                <div className="panel-card__actions">
                  <button type="button" className="text-action" disabled={busy} onClick={addReward}>
                    추가
                  </button>
                  <button
                    type="button"
                    className="text-action"
                    disabled={busy}
                    onClick={startEditRewards}
                  >
                    수정
                  </button>
                  <button
                    type="button"
                    className="text-action text-action--strong"
                    disabled={busy || !editingRewards}
                    onClick={() => void saveRewards()}
                  >
                    저장
                  </button>
                </div>
              ) : null}
            </div>
            <ul className="item-list">
              {rewards.map((reward) => {
                const canClaim = isChallenger && points >= reward.cost && !editingRewards
                return (
                  <li key={reward.id} className="item-list__row">
                    {editingRewards && isVerifier ? (
                      <div className="item-list__inline item-list__inline--edit">
                        <input
                          className="edit-input"
                          value={reward.name}
                          onChange={(event) =>
                            updateReward(reward.id, { name: event.target.value })
                          }
                          aria-label="쿠폰 제목"
                        />
                        <label className="star-edit">
                          <span>★</span>
                          <input
                            className="edit-input edit-input--num"
                            type="number"
                            min="1"
                            max="99"
                            value={reward.cost}
                            onChange={(event) =>
                              updateReward(reward.id, { cost: Number(event.target.value) })
                            }
                            aria-label="별 개수"
                          />
                        </label>
                      </div>
                    ) : (
                      <span className="item-list__name">{reward.name}</span>
                    )}
                    {editingRewards && isVerifier ? (
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label="삭제"
                        disabled={busy}
                        onClick={() => askDeleteReward(reward)}
                      >
                        ×
                      </button>
                    ) : (
                      <div className="item-list__end">
                        <span
                          className="item-list__stars item-list__stars--end"
                          aria-label={`${reward.cost}점`}
                        >
                          ★*{reward.cost}
                        </span>
                        {isChallenger ? (
                          <button
                            type="button"
                            className="chip-btn chip-btn--primary"
                            disabled={busy || !canClaim || editing}
                            onClick={() => askClaimReward(reward)}
                          >
                            선택
                          </button>
                        ) : null}
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          </div>

          <div className="panel-card challenge__owned">
            <div className="panel-card__head">
              <h3 className="section-title">획득한 쿠폰</h3>
            </div>
            {ownedVouchers.length === 0 ? (
              <p className="workspace__hint">아직 획득한 쿠폰이 없습니다.</p>
            ) : (
              <ul className="item-list">
                {ownedVouchers.map((voucher) => (
                  <li key={voucher.id} className="item-list__row">
                    <div>
                      <div className="item-list__name">{voucher.reward_name}</div>
                      {voucher.status === 'pending' ? (
                        <div className="item-list__meta">사용 승인 대기</div>
                      ) : null}
                    </div>
                    {isChallenger && voucher.status === 'owned' ? (
                      <button
                        type="button"
                        className="chip-btn chip-btn--primary"
                        disabled={busy || editing || editingRewards}
                        onClick={() => askUseVoucher(voucher)}
                      >
                        사용
                      </button>
                    ) : voucher.status === 'pending' ? (
                      <span className="status-tag">대기</span>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(dialog)}
        title={dialog?.title || ''}
        message={dialog?.message || ''}
        confirmLabel="확인"
        cancelLabel="취소"
        onCancel={() => setDialog(null)}
        onConfirm={handleDialogConfirm}
      />
    </section>
  )
}
