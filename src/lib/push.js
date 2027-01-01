import { supabase } from './supabase'

const VAPID_PUBLIC_KEY =
  'BKAuJpBgbGHGz7esNcUvSXrCFvMQoMMYsCZFEeIOBgKxYlNCGHOY34PjApyYCGxd4llMuGo8w-kmIAV66zsT63E'

function urlBase64ToUint8Array(value) {
  const padding = '='.repeat((4 - (value.length % 4)) % 4)
  const base64 = (value + padding).replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(base64)
  return Uint8Array.from(raw, (char) => char.charCodeAt(0))
}

function bytesToBase64Url(buffer) {
  const bytes = new Uint8Array(buffer)
  let binary = ''
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte)
  })
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

export function isStandaloneApp() {
  return (
    window.navigator.standalone === true ||
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: fullscreen)').matches
  )
}

export function pushSupported() {
  return (
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  )
}

export async function registerPushWorker() {
  if (!('serviceWorker' in navigator)) return null
  return navigator.serviceWorker.register('/sw.js')
}

async function closeShownNotifications() {
  if (!('serviceWorker' in navigator)) return
  const registration = await navigator.serviceWorker.ready
  const notifications = await registration.getNotifications()
  notifications.forEach((notification) => notification.close())
}

export async function clearPushNotifications() {
  if (!('serviceWorker' in navigator) || document.visibilityState !== 'visible') return
  await registerPushWorker()
  await closeShownNotifications()
  window.setTimeout(() => {
    if (document.visibilityState === 'visible') void closeShownNotifications()
  }, 31000)
}

async function saveSubscription(userId, subscription) {
  if (!supabase) throw new Error('저장소에 연결되지 않았습니다.')
  const json = subscription.toJSON()
  const p256dh = json.keys?.p256dh || bytesToBase64Url(subscription.getKey('p256dh'))
  const auth = json.keys?.auth || bytesToBase64Url(subscription.getKey('auth'))
  const { error } = await supabase.from('push_subscriptions').upsert({
    user_id: userId,
    endpoint: subscription.endpoint,
    p256dh,
    auth,
    updated_at: new Date().toISOString(),
    app_visible: document.visibilityState === 'visible',
    visible_at: new Date().toISOString(),
  })
  if (error) throw error
}

export async function enablePush(userId) {
  if (!pushSupported()) {
    throw new Error('이 화면에서는 푸시 알림을 켤 수 없습니다.')
  }
  if (!isStandaloneApp() && /iPhone|iPad|iPod/i.test(navigator.userAgent)) {
    throw new Error('아이폰에서는 홈 화면에 추가한 앱에서 알림을 허용해 주세요.')
  }

  const permission = await Notification.requestPermission()
  if (permission !== 'granted') {
    throw new Error('알림 권한이 허용되지 않았습니다.')
  }

  const registration = await registerPushWorker()
  if (!registration) throw new Error('알림 준비에 실패했습니다.')
  await navigator.serviceWorker.ready

  const existing = await registration.pushManager.getSubscription()
  const subscription =
    existing ||
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
    }))

  await saveSubscription(userId, subscription)
  return subscription
}

export async function syncPushSubscription(userId) {
  if (!userId || !pushSupported() || Notification.permission !== 'granted') return
  const registration = await registerPushWorker()
  if (!registration) return
  const subscription = await registration.pushManager.getSubscription()
  if (!subscription) return
  await saveSubscription(userId, subscription)
}

export async function setPushAppVisible(userId, visible) {
  if (!userId || !supabase || !('serviceWorker' in navigator)) return
  const registration = await navigator.serviceWorker.ready
  const subscription = await registration.pushManager.getSubscription()
  if (!subscription) return
  const { error } = await supabase
    .from('push_subscriptions')
    .update({
      app_visible: visible,
      visible_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('user_id', userId)
    .eq('endpoint', subscription.endpoint)
  if (error) throw error
}

export async function notifyStarEditRequest(board) {
  if (!supabase) return
  await supabase.functions.invoke('send-star-edit-push', {
    body: { board },
  })
}

export async function notifyCouponUseRequest(board, voucherId) {
  if (!supabase) return
  await supabase.functions.invoke('send-star-edit-push', {
    body: { board, kind: 'coupon-use', voucherId },
  })
}

export async function notifyFlashChallengeRegistered(board) {
  if (!supabase) return
  await supabase.functions.invoke('send-star-edit-push', {
    body: { board, kind: 'flash-register' },
  })
}

export async function notifyChallengeStarRequest(board, requestId) {
  if (!supabase) return
  await supabase.functions.invoke('send-star-edit-push', {
    body: { board, kind: 'challenge-star', requestId },
  })
}

export async function notifyHabitStarRequest(board, request) {
  if (!supabase) return
  await supabase.functions.invoke('send-star-edit-push', {
    body: {
      board,
      kind: 'habit-star',
      requestKind: request.kind,
      requestDate: request.requestDate,
      weekStart: request.weekStart,
      itemId: request.itemId,
    },
  })
}
