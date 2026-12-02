import { useEffect, useMemo, useState } from 'react'
import ConfirmDialog from '../components/ConfirmDialog'
import { BOARD_ROLES, CHALLENGES, REWARDS } from '../data/catalog'
import { supabase } from '../lib/supabase'

export default function ChallengePage({ boardKey, userId }) {
  const roles = BOARD_ROLES[boardKey]
  const isChallenger = userId === roles.challengerId
  const isVerifier = userId === roles.verifierId

  const [points, setPoints] = useState(0)
  const [checks, setChecks] = useState({})
  const [vouchers, setVouchers] = useState([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [dialog, setDialog] = useState(null)

  const pendingVouchers = useMemo(
    () => vouchers.filter((item) => item.status === 'pending'),
    [vouchers],
  )
  const ownedVouchers = useMemo(
    () => vouchers.filter((item) => item.status === 'owned' || item.status === 'pending'),
    [vouchers],
  )

  useEffect(() => {
    if (!supabase) return undefined

    let active = true

    async function load() {
      const [pointsRes, checksRes, vouchersRes] = await Promise.all([
        supabase.from('board_points').select('points').eq('board', boardKey).maybeSingle(),
        supabase
          .from('challenge_checks')
          .select('challenge_id, completed')
          .eq('board', boardKey),
        supabase
          .from('vouchers')
          .select('id, reward_id, reward_name, cost, status, created_at')
          .eq('board', boardKey)
          .order('created_at', { ascending: false }),
      ])

      if (!active) return

      if (pointsRes.error || checksRes.error || vouchersRes.error) {
        setError(
          pointsRes.error?.message ||
            checksRes.error?.message ||
            vouchersRes.error?.message ||
            '불러오기 실패',
        )
        return
      }

      if (!pointsRes.data) {
        await supabase.from('board_points').upsert({ board: boardKey, points: 0 })
      }

      setPoints(pointsRes.data?.points ?? 0)
      const nextChecks = {}
      for (const row of checksRes.data ?? []) {
        nextChecks[row.challenge_id] = Boolean(row.completed)
      }
      setChecks(nextChecks)
      setVouchers(vouchersRes.data ?? [])
      setError('')
    }

    void load()

    const channel = supabase
      .channel(`challenge-${boardKey}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'board_points', filter: `board=eq.${boardKey}` },
        (payload) => {
          if (payload.new?.points != null) setPoints(payload.new.points)
        },
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'challenge_checks',
          filter: `board=eq.${boardKey}`,
        },
        (payload) => {
          const row = payload.new
          if (!row?.challenge_id) return
          setChecks((prev) => ({ ...prev, [row.challenge_id]: Boolean(row.completed) }))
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
    if (!supabase || busy || checks[challenge.id]) return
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

      setChecks((prev) => ({ ...prev, [challenge.id]: true }))
      setPoints(nextPoints)
    } catch (err) {
      setError(err.message || '체크에 실패했습니다.')
    } finally {
      setBusy(false)
    }
  }

  function askClaimReward(reward) {
    if (!isChallenger || points < reward.cost) return
    setDialog({
      type: 'claim',
      reward,
      title: '보상권 획득',
      message: `${reward.name} 보상권을 ${reward.cost}점으로 바꿀까요?\n현재 점수 ${points} → ${points - reward.cost}`,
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
      setError(err.message || '보상권 획득에 실패했습니다.')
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
      title: '보상권 사용',
      message: `${voucher.reward_name} 보상권을 사용할까요?\n${roles.verifierName}에게 확인 요청이 갑니다.`,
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
  }

  return (
    <section className="workspace__panel challenge">
      <div className="challenge__header">
        <div>
          <h2 className="page-title">{roles.title}</h2>
          <p className="workspace__hint">
            {isChallenger
              ? `${roles.challengerName} 화면 · ${roles.verifierName}가 체크·승인합니다`
              : `${roles.verifierName} 화면 · ${roles.challengerName}의 챌린지를 확인합니다`}
          </p>
        </div>
        <div className="points-badge" aria-label="누적 점수">
          <span className="points-badge__label">누적 점수</span>
          <strong className="points-badge__value">{points}</strong>
        </div>
      </div>

      {error ? <p className="form-error">{error}</p> : null}

      {isVerifier && pendingVouchers.length > 0 ? (
        <div className="use-requests">
          <h3 className="section-title">보상권 사용 요청</h3>
          <ul className="item-list">
            {pendingVouchers.map((voucher) => (
              <li key={voucher.id} className="item-list__row item-list__row--request">
                <div>
                  <strong>{roles.challengerName}</strong>님이{' '}
                  <strong>{voucher.reward_name}</strong> 보상권을 사용하려고 합니다.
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
          <h3 className="section-title">챌린지 항목</h3>
          <ul className="item-list">
            {CHALLENGES.map((challenge) => {
              const done = Boolean(checks[challenge.id])
              return (
                <li key={challenge.id} className="item-list__row">
                  <div className="item-list__inline">
                    <span className="item-list__name">{challenge.name}</span>
                    <span
                      className="item-list__stars"
                      aria-label={`${challenge.points}점`}
                    >
                      {'★'.repeat(challenge.points)}
                    </span>
                  </div>
                  {isVerifier ? (
                    <button
                      type="button"
                      className={done ? 'chip-btn chip-btn--done' : 'chip-btn chip-btn--primary'}
                      disabled={busy || done}
                      onClick={() => void completeChallenge(challenge)}
                    >
                      {done ? '완료' : '체크'}
                    </button>
                  ) : done ? (
                    <span className="status-tag status-tag--done">완료</span>
                  ) : null}
                </li>
              )
            })}
          </ul>
        </div>

        <div className="challenge__col challenge__col--right">
          <div>
            <h3 className="section-title">보상 목록</h3>
            <ul className="item-list">
              {REWARDS.map((reward) => {
                const canClaim = isChallenger && points >= reward.cost
                return (
                  <li key={reward.id} className="item-list__row">
                    <div>
                      <div className="item-list__name">{reward.name}</div>
                      <div className="item-list__meta">{reward.cost}점</div>
                    </div>
                    {isChallenger ? (
                      <button
                        type="button"
                        className="chip-btn chip-btn--primary"
                        disabled={busy || !canClaim}
                        onClick={() => askClaimReward(reward)}
                      >
                        선택
                      </button>
                    ) : (
                      <span className="status-tag">목록</span>
                    )}
                  </li>
                )
              })}
            </ul>
          </div>

          <div>
            <h3 className="section-title">획득한 보상권</h3>
            {ownedVouchers.length === 0 ? (
              <p className="workspace__hint">아직 획득한 보상권이 없습니다.</p>
            ) : (
              <ul className="item-list">
                {ownedVouchers.map((voucher) => (
                  <li key={voucher.id} className="item-list__row">
                    <div>
                      <div className="item-list__name">{voucher.reward_name}</div>
                      <div className="item-list__meta">
                        {voucher.status === 'pending' ? '사용 승인 대기' : `${voucher.cost}점으로 획득`}
                      </div>
                    </div>
                    {isChallenger && voucher.status === 'owned' ? (
                      <button
                        type="button"
                        className="chip-btn chip-btn--primary"
                        disabled={busy}
                        onClick={() => askUseVoucher(voucher)}
                      >
                        사용
                      </button>
                    ) : (
                      <span className="status-tag">
                        {voucher.status === 'pending' ? '대기' : '보유'}
                      </span>
                    )}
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
