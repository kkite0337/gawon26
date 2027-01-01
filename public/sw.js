self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting())
})

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
})

self.addEventListener('push', (event) => {
  let payload = {
    title: '보유 별 수정',
    body: '새 알림이 있습니다.',
    url: '/',
  }

  try {
    if (event.data) payload = { ...payload, ...event.data.json() }
  } catch {
    const text = event.data ? event.data.text() : ''
    if (text) payload.body = text
  }

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (windows) => {
      const appOpen = windows.some((client) => client.visibilityState === 'visible')
      await self.registration.showNotification(payload.title || '보유 별 수정', {
        body: payload.body || '',
        icon: '/assets/apple-touch-icon.png',
        badge: '/assets/favicon-48.png',
        data: { url: payload.url || '/' },
      })
      if (!appOpen) return
      const notifications = await self.registration.getNotifications()
      notifications.forEach((notification) => notification.close())
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  const target = event.notification.data?.url || '/'
  event.waitUntil(
    self.registration.getNotifications().then((notifications) => {
      notifications.forEach((notification) => notification.close())
      return self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
        for (const client of windows) {
          if ('focus' in client) return client.focus()
        }
        if (self.clients.openWindow) return self.clients.openWindow(target)
        return undefined
      })
    }),
  )
})
