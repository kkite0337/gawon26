const BUNDLE_PATTERN = /\/assets\/index-[A-Za-z0-9_-]+\.js/

function currentBundle() {
  const script = document.querySelector('script[type="module"][src*="/assets/index-"]')
  return script?.getAttribute('src') || ''
}

async function reloadIfUpdated() {
  const current = currentBundle()
  if (!current) return

  const response = await fetch(`/?app-update=${Date.now()}`, { cache: 'no-store' })
  if (!response.ok) return

  const html = await response.text()
  const next = html.match(BUNDLE_PATTERN)?.[0]
  if (next && current !== next && !current.endsWith(next)) {
    window.location.reload()
  }
}

export function watchForAppUpdate() {
  const check = () => {
    void reloadIfUpdated().catch(() => {})
    if ('serviceWorker' in navigator) {
      void navigator.serviceWorker.getRegistration().then((registration) => registration?.update())
    }
  }

  check()
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') check()
  })
  window.addEventListener('pageshow', check)
  window.setInterval(check, 60000)
}
