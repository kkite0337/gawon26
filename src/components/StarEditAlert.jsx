import { useEffect, useState } from 'react'
import ConfirmDialog from './ConfirmDialog'
import { BOARD_ROLES } from '../data/catalog'
import { supabase } from '../lib/supabase'

export default function StarEditAlert({ userId }) {
  const [request, setRequest] = useState(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!supabase || !userId) return undefined

    let active = true

    async function load() {
      const { data, error } = await supabase.from('board_points').select('board, edit_access')
      if (!active || error) return
      const pending = (data ?? []).find((row) => {
        const roles = BOARD_ROLES[row.board]
        return roles?.challengerId === userId && row.edit_access === 'pending'
      })
      setRequest(pending ? BOARD_ROLES[pending.board] : null)
    }

    void load()
    const timer = setInterval(() => {
      void load()
    }, 2000)

    const channel = supabase
      .channel(`star-edit-${userId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'board_points' },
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
    const { error } = await supabase
      .from('board_points')
      .update({
        edit_access: approve ? 'granted' : null,
        updated_at: new Date().toISOString(),
      })
      .eq('board', request.board)
    if (!error) setRequest(null)
    setBusy(false)
  }

  return (
    <ConfirmDialog
      open={Boolean(request)}
      title="보유 ★ 수정 요청"
      message={`${request?.verifierName ?? ''}님이 보유 별을 수정하려고 합니다.`}
      confirmLabel="확인"
      cancelLabel="거절"
      onConfirm={() => void resolve(true)}
      onCancel={() => void resolve(false)}
    />
  )
}
