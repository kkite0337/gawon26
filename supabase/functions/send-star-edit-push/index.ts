import { createClient } from 'npm:@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const BOARD_TARGETS = {
  g: { userId: 'kkite', verifierName: '원규' },
  w: { userId: 'cjftn88', verifierName: '가연' },
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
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
  try {
    const body = await req.json()
    board = typeof body?.board === 'string' ? body.board : ''
  } catch {
    return json({ error: '요청 내용을 읽지 못했습니다.' }, 400)
  }

  const target = BOARD_TARGETS[board]
  if (!target) return json({ error: '알 수 없는 보드입니다.' }, 400)

  const supabase = createClient(supabaseUrl, serviceKey)
  const { data: points, error: pointsError } = await supabase
    .from('board_points')
    .select('edit_access')
    .eq('board', board)
    .maybeSingle()
  if (pointsError) return json({ error: pointsError.message }, 500)
  if (points?.edit_access !== 'pending') return json({ sent: 0, skipped: true })

  const staleBefore = new Date(Date.now() - 45000).toISOString()
  const { data: subscriptions, error: subscriptionError } = await supabase
    .from('push_subscriptions')
    .select('endpoint, p256dh, auth, app_visible, visible_at')
    .eq('user_id', target.userId)
  if (subscriptionError) return json({ error: subscriptionError.message }, 500)

  const deliverable = (subscriptions ?? []).filter((row) => {
    if (!row.app_visible) return true
    if (!row.visible_at) return true
    return row.visible_at < staleBefore
  })

  webpush.setVapidDetails('https://gawon26.kr', publicKey, privateKey)

  const payload = JSON.stringify({
    title: '보유 별 수정',
    body: `${target.verifierName}님이 보유 별을 수정하려고 합니다.`,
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
