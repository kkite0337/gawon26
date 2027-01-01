import { useEffect, useState } from 'react'
import {
  enablePush,
  isStandaloneApp,
  pushSupported,
  registerPushWorker,
  syncPushSubscription,
} from '../lib/push'

export default function PushNotice({ userId }) {
  const [status, setStatus] = useState(() =>
    pushSupported() && Notification.permission === 'granted' ? 'on' : 'idle',
  )
  const [message, setMessage] = useState('')
  const iphone = /iPhone|iPad|iPod/i.test(navigator.userAgent)
  const standalone = isStandaloneApp()

  useEffect(() => {
    void registerPushWorker().catch(() => {})
    if (pushSupported() && Notification.permission === 'granted') {
      void syncPushSubscription(userId).catch(() => {})
    }
  }, [userId])

  async function handleEnable() {
    setStatus('busy')
    setMessage('')
    try {
      await enablePush(userId)
      setStatus('on')
      setMessage('알림이 켜졌습니다.')
    } catch (error) {
      setStatus('idle')
      setMessage(error.message || '알림을 켜지 못했습니다.')
    }
  }

  if (status === 'on') {
    return <span className="push-notice__state">알림 켜짐</span>
  }

  if (iphone && !standalone) {
    return <span className="push-notice__hint">홈 화면 앱에서 알림을 켤 수 있습니다.</span>
  }

  if (!pushSupported()) {
    return null
  }

  return (
    <span className="push-notice">
      <button type="button" className="text-btn" disabled={status === 'busy'} onClick={() => void handleEnable()}>
        알림 켜기
      </button>
      {message ? <span className="push-notice__hint">{message}</span> : null}
    </span>
  )
}
