import { useEffect, useMemo, useRef, useState } from 'react'
import ConfirmDialog from '../components/ConfirmDialog'
import { BOARD_ROLES, CHALLENGES, REWARDS } from '../data/catalog'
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

export default function ChallengePage({ boardKey, userId }) {
  const roles = BOARD_ROLES[boardKey]
  const isChallenger = userId === roles.challengerId
  const isVerifier = userId === roles.verifierId

  const [points, setPoints] = useState(0)
  const [editAccess, setEditAccess] = useState(null)
  const [challenges, setChallenges] = useState([])
  const [rewards, setRewards] = useState([])
  const [loading, setLoading] = useState(true)
  const [editing, setEditing] = useState(false)
  const [editingRewards, setEditingRewards] = useState(false)
  const [editingPoints, setEditingPoints] = useState(false)
  const [pointsDraft, setPointsDraft] = useState(0)
  const [vouchers, setVouchers] = useState([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [dialog, setDialog] = useState(null)
  const editingRef = useRef(false)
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
        if (!editingRewardsRef.current) {
          setRewards(cloneChallenges(rewardList))
        }
        setError('')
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
      const { error: checkError } = await supabase.from('challenge_checks').upsert({
        board: boardKey,
        challenge_id: challenge.id,
        completed: true,
        completed_at: new Date().toISOString(),
      })
      if (checkError) throw checkError

      const nextPoints = points + challenge.points
      const { error: pointsError } = await supabase.from('board_points').upsert({
        board: boardKey,
        points: nextPoints,
        updated_at: new Date().toISOString(),
      })
      if (pointsError) throw pointsError

      setPoints(nextPoints)
    } catch (err) {
      setError(err.message || '체크에 실패했습니다.')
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

  async function resolvePointsEdit(approve) {
    if (!supabase || busy || !isChallenger || editAccess !== 'pending') return
    setBusy(true)
    setError('')
    try {
      const nextAccess = approve ? 'granted' : null
      const { error: pointsError } = await supabase
        .from('board_points')
        .update({
          edit_access: nextAccess,
          updated_at: new Date().toISOString(),
        })
        .eq('board', boardKey)
      if (pointsError) throw pointsError
      setEditAccess(nextAccess)
    } catch (err) {
      setError(err.message || '별 개수 수정 처리에 실패했습니다.')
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

      {isChallenger && editAccess === 'pending' ? (
        <div className="panel-card use-requests">
          <div className="panel-card__head">
            <h3 className="section-title">보유 ★ 수정 요청</h3>
          </div>
          <ul className="item-list">
            <li className="item-list__row item-list__row--request">
              <div>
                <strong>{roles.verifierName}</strong>님이 보유 별을 수정하려고 합니다.
              </div>
              <div className="item-list__actions">
                <button
                  type="button"
                  className="chip-btn chip-btn--primary"
                  disabled={busy}
                  onClick={() => void resolvePointsEdit(true)}
                >
                  확인
                </button>
                <button
                  type="button"
                  className="chip-btn"
                  disabled={busy}
                  onClick={() => void resolvePointsEdit(false)}
                >
                  거절
                </button>
              </div>
            </li>
          </ul>
        </div>
      ) : null}

      {isVerifier && editAccess === 'pending' ? (
        <p className="workspace__hint">보유 ★ 수정 승인 대기 중</p>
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
                    className="chip-btn"
                    disabled={busy}
                    onClick={() => void resolveUseRequest(voucher, false)}
                  >
                    거절
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="challenge__grid">
        <div className="challenge__col">
          <div className="panel-card">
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
                    <span
                      className="item-list__stars item-list__stars--end"
                      aria-label={`${challenge.points}점`}
                    >
                      {'★'.repeat(challenge.points)}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="challenge__col challenge__col--right">
          <div className="panel-card">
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

          <div className="panel-card">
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
                      <div className="item-list__meta">
                        {voucher.status === 'pending'
                          ? '사용 승인 대기'
                          : `${voucher.cost}점으로 획득`}
                      </div>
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
