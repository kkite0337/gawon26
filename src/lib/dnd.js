import { supabase } from './supabase'

export const DND_DAYS = [
  { id: 1, label: '월' },
  { id: 2, label: '화' },
  { id: 3, label: '수' },
  { id: 4, label: '목' },
  { id: 5, label: '금' },
  { id: 6, label: '토' },
  { id: 7, label: '일' },
]

export function formatTimeInput(value) {
  const digits = String(value ?? '')
    .replace(/\D/g, '')
    .slice(0, 4)
  if (digits.length <= 2) return digits
  return `${digits.slice(0, 2)}:${digits.slice(2)}`
}

export function isValidTime(value) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value)
}

export async function loadDnd(userId) {
  if (!supabase) throw new Error('저장소에 연결되지 않았습니다.')
  const { data, error } = await supabase
    .from('push_dnd')
    .select('days, start_time, end_time')
    .eq('user_id', userId)
    .maybeSingle()
  if (error) throw error
  return {
    days: Array.isArray(data?.days) ? data.days.map(Number).filter((day) => day >= 1 && day <= 7) : [],
    startTime: data?.start_time || '00:00',
    endTime: data?.end_time || '00:00',
  }
}

export async function saveDnd(userId, { days, startTime, endTime }) {
  if (!supabase) throw new Error('저장소에 연결되지 않았습니다.')
  const { error } = await supabase.from('push_dnd').upsert({
    user_id: userId,
    days,
    start_time: startTime,
    end_time: endTime,
    updated_at: new Date().toISOString(),
  })
  if (error) throw error
}
