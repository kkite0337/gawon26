import { createClient } from 'npm:@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const BOARDS = {
  g: {
    challengerId: 'kkite',
    challengerName: '가연',
    verifierId: 'cjftn88',
    verifierName: '원규',
  },
  w: {
    challengerId: 'cjftn88',
    challengerName: '원규',
    verifierId: 'kkite',
    verifierName: '가연',
  },
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

function parseHm(value: string) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value)
  if (!match) return null
  return Number(match[1]) * 60 + Number(match[2])
}

function seoulClock(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Seoul',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now)
  const weekday = parts.find((part) => part.type === 'weekday')?.value
  const hour = Number(parts.find((part) => part.type === 'hour')?.value)
  const minute = Number(parts.find((part) => part.type === 'minute')?.value)
  const days: Record<string, number> = {
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
    Sun: 7,
  }
  return { day: days[weekday ?? ''] ?? 0, minutes: hour * 60 + minute }
}

function isPushDndActive(
  row: { days?: number[] | null; start_time?: string | null; end_time?: string | null } | null,
) {
  const selected = (row?.days ?? []).map(Number).filter((day) => day >= 1 && day <= 7)
  if (!selected.length) return false
  const start = parseHm(row?.start_time ?? '')
  const end = parseHm(row?.end_time ?? '')
  if (start == null || end == null) return false
  const { day, minutes } = seoulClock()
  if (!day) return false
  const days = new Set(selected)
  if (start === end) return days.has(day)
  if (start < end) return days.has(day) && minutes >= start && minutes < end
  const previous = day === 1 ? 7 : day - 1
  return (days.has(day) && minutes >= start) || (days.has(previous) && minutes < end)
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'POST만 사용할 수 있습니다.' }, 405)

  const publicKey = Deno.env.get('VAPID_PUBLIC_KEY') ?? ''
  const privateKey = Deno.env.get('VAPID_PRIVATE_KEY') ?? ''
  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
  if (!publicKey || !privateKey || !supabaseUrl || !serviceKey) {
    return json({ error: '푸시 설정이 아직 없습니다.' }, 500)
  }

  let board = ''
  let kind = 'star-edit'
  let voucherId = ''
  let requestKind = ''
  let requestDate = ''
  let weekStart = ''
  let itemId = ''
  let requestId = ''
  try {
    const body = await req.json()
    board = typeof body?.board === 'string' ? body.board : ''
    kind =
      body?.kind === 'coupon-use' ||
      body?.kind === 'flash-register' ||
      body?.kind === 'habit-star' ||
      body?.kind === 'challenge-star'
        ? body.kind
        : 'star-edit'
    voucherId = typeof body?.voucherId === 'string' ? body.voucherId : ''
    requestId = typeof body?.requestId === 'string' ? body.requestId : ''
    requestKind = body?.requestKind === 'weekly' ? 'weekly' : 'daily'
    requestDate = typeof body?.requestDate === 'string' ? body.requestDate : ''
    weekStart = typeof body?.weekStart === 'string' ? body.weekStart : ''
    itemId = typeof body?.itemId === 'string' ? body.itemId : ''
  } catch {
    return json({ error: '요청 내용을 읽지 못했습니다.' }, 400)
  }

  const roles = BOARDS[board]
  if (!roles) return json({ error: '알 수 없는 보드입니다.' }, 400)

  const supabase = createClient(supabaseUrl, serviceKey)
  let targetUserId = roles.challengerId
  let title = '보유 별 수정'
  let message = `${roles.verifierName}님이 보유 별을 수정하려고 합니다.`

  if (kind === 'coupon-use') {
    if (!voucherId) return json({ error: '쿠폰을 찾지 못했습니다.' }, 400)
    const { data: voucher, error: voucherError } = await supabase
      .from('vouchers')
      .select('board, reward_name, status')
      .eq('id', voucherId)
      .maybeSingle()
    if (voucherError) return json({ error: voucherError.message }, 500)
    if (!voucher || voucher.board !== board || voucher.status !== 'pending') {
      return json({ sent: 0, skipped: true })
    }
    targetUserId = roles.verifierId
    title = '쿠폰 사용 요청'
    message = `${roles.challengerName}님이 ${voucher.reward_name} 쿠폰을 사용하려고 합니다.`
  } else if (kind === 'flash-register') {
    const { data: flashes, error: flashError } = await supabase
      .from('flash_challenges')
      .select('id')
      .eq('board', board)
      .limit(1)
    if (flashError) return json({ error: flashError.message }, 500)
    if (!flashes?.length) return json({ sent: 0, skipped: true })
    targetUserId = roles.challengerId
    title = '돌발 챌린지 등록!'
    message = '돌발 챌린지가 등록됐어요. 확인해보세요!'
  } else if (kind === 'habit-star') {
    const who = roles.challengerName === '가연' ? '가연이가' : '원규가'
    let habitLabel = '매일 - 오늘의'
    if (requestKind === 'weekly') {
      if (!weekStart || !itemId) return json({ error: '습관을 찾지 못했습니다.' }, 400)
      const { data: weeklyRequest, error: weeklyError } = await supabase
        .from('habit_weekly_star_requests')
        .select('status')
        .eq('board', board)
        .eq('week_start', weekStart)
        .eq('item_id', itemId)
        .maybeSingle()
      if (weeklyError) return json({ error: weeklyError.message }, 500)
      if (weeklyRequest?.status !== 'pending') return json({ sent: 0, skipped: true })
      const { data: weeklyItem, error: itemError } = await supabase
        .from('habit_weekly_items')
        .select('name')
        .eq('board', board)
        .eq('id', itemId)
        .maybeSingle()
      if (itemError) return json({ error: itemError.message }, 500)
      habitLabel = weeklyItem?.name?.trim() || '일주일'
    } else {
      if (!requestDate) return json({ error: '습관을 찾지 못했습니다.' }, 400)
      const { data: dailyRequest, error: dailyError } = await supabase
        .from('habit_star_requests')
        .select('status')
        .eq('board', board)
        .eq('request_date', requestDate)
        .maybeSingle()
      if (dailyError) return json({ error: dailyError.message }, 500)
      if (dailyRequest?.status !== 'pending') return json({ sent: 0, skipped: true })
    }
    targetUserId = roles.verifierId
    title = '습관 별 부여 요청'
    message = `${who} ${habitLabel} 습관을 완료했습니다. 별을 부여해주세요!`
  } else if (kind === 'challenge-star') {
    if (!requestId) return json({ error: '요청을 찾지 못했습니다.' }, 400)
    const { data: challengeRequest, error: challengeRequestError } = await supabase
      .from('challenge_star_requests')
      .select('board, challenge_name, status')
      .eq('id', requestId)
      .maybeSingle()
    if (challengeRequestError) return json({ error: challengeRequestError.message }, 500)
    if (
      !challengeRequest ||
      challengeRequest.board !== board ||
      challengeRequest.status !== 'pending'
    ) {
      return json({ sent: 0, skipped: true })
    }
    targetUserId = roles.verifierId
    title = '챌린지 별 부여 요청'
    message = `${roles.challengerName}님이 ${challengeRequest.challenge_name} 항목을 완료했습니다. 별을 부여해주세요!`
  } else {
    const { data: points, error: pointsError } = await supabase
      .from('board_points')
      .select('edit_access')
      .eq('board', board)
      .maybeSingle()
    if (pointsError) return json({ error: pointsError.message }, 500)
    if (points?.edit_access !== 'pending') return json({ sent: 0, skipped: true })
  }

  const { data: dnd, error: dndError } = await supabase
    .from('push_dnd')
    .select('days, start_time, end_time')
    .eq('user_id', targetUserId)
    .maybeSingle()
  if (!dndError && isPushDndActive(dnd)) {
    return json({ sent: 0, skipped: true })
  }

  const staleBefore = new Date(Date.now() - 45000).toISOString()
  const { data: subscriptions, error: subscriptionError } = await supabase
    .from('push_subscriptions')
    .select('endpoint, p256dh, auth, app_visible, visible_at')
    .eq('user_id', targetUserId)
  if (subscriptionError) return json({ error: subscriptionError.message }, 500)

  const deliverable = (subscriptions ?? []).filter((row) => {
    if (!row.app_visible) return true
    if (!row.visible_at) return true
    return row.visible_at < staleBefore
  })

  webpush.setVapidDetails('https://gawon26.kr', publicKey, privateKey)

  const payload = JSON.stringify({
    title,
    body: message,
    url: '/',
  })

  let sent = 0
  for (const row of deliverable) {
    try {
      await webpush.sendNotification(
        {
          endpoint: row.endpoint,
          keys: { p256dh: row.p256dh, auth: row.auth },
        },
        payload,
      )
      sent += 1
    } catch (error) {
      const status = error?.statusCode
      if (status === 404 || status === 410) {
        await supabase.from('push_subscriptions').delete().eq('endpoint', row.endpoint)
      }
    }
  }

  return json({ sent })
})
