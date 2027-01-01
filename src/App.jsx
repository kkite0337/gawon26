import { useEffect, useState } from 'react'
import { getSession, signInWithId, signOut } from './lib/auth'
import { clearPushNotifications, setPushAppVisible } from './lib/push'
import { supabaseConfigured } from './lib/supabase'
import AgendaPage from './pages/AgendaPage'
import BoardPage from './pages/BoardPage'
import CalendarPage from './pages/CalendarPage'
import PersonalPage from './pages/PersonalPage'
import ChallengePage from './pages/ChallengePage'
import HabitPage from './pages/HabitPage'
import StarEditAlert from './components/StarEditAlert'
import PushNotice from './components/PushNotice'
import DndNotice from './components/DndNotice'

const TABS = [
  { id: 'g-challenge', label: 'G챌린지' },
  { id: 'w-challenge', label: 'W챌린지' },
  { id: 'g-habit', label: 'G습관' },
  { id: 'w-habit', label: 'W습관' },
  { id: 'calendar', label: '기억 캘린더' },
  { id: 'personal', label: '일정 캘린더' },
  { id: 'agenda', label: '안건' },
  { id: 'tbd', label: '게시판' },
]

export default function App() {
  const [session, setSession] = useState(() => getSession())
  const [tab, setTab] = useState('tbd')
  const [id, setId] = useState('')
  const [password, setPassword] = useState('')
  const [authError, setAuthError] = useState('')
  const [authBusy, setAuthBusy] = useState(false)
  const [syncState, setSyncState] = useState('idle')

  useEffect(() => {
    const clear = () => {
      void clearPushNotifications().catch(() => {})
    }
    clear()
    document.addEventListener('visibilitychange', clear)
    window.addEventListener('pageshow', clear)
    return () => {
      document.removeEventListener('visibilitychange', clear)
      window.removeEventListener('pageshow', clear)
    }
  }, [])

  useEffect(() => {
    if (!session?.id) return undefined

    const syncVisible = () => {
      void setPushAppVisible(session.id, document.visibilityState === 'visible').catch(() => {})
    }
    const markHidden = () => {
      void setPushAppVisible(session.id, false).catch(() => {})
    }

    syncVisible()
    const timer = window.setInterval(syncVisible, 15000)
    document.addEventListener('visibilitychange', syncVisible)
    window.addEventListener('pageshow', syncVisible)
    window.addEventListener('pagehide', markHidden)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', syncVisible)
      window.removeEventListener('pageshow', syncVisible)
      window.removeEventListener('pagehide', markHidden)
      void setPushAppVisible(session.id, false).catch(() => {})
    }
  }, [session?.id])

  function handleSubmit(event) {
    event.preventDefault()
    setAuthError('')
    setAuthBusy(true)
    try {
      const next = signInWithId(id, password)
      setSession(next)
      setTab('tbd')
    } catch (error) {
      setAuthError(error.message || '로그인에 실패했습니다.')
    } finally {
      setAuthBusy(false)
    }
  }

  function handleSignOut() {
    signOut()
    setSession(null)
    setAuthError('')
    setSyncState('idle')
    setTab('tbd')
  }

  if (session) {
    return (
      <main
        className="workspace workspace--wide"
      >
        <StarEditAlert userId={session.id} />
        <div className="login__backdrop" aria-hidden="true" />
        <div className="login__grain" aria-hidden="true" />

        <header className="workspace__bar">
          <h1 className="workspace__brand">
            gawon<span>26</span>
          </h1>
          <div className="workspace__meta">
            {tab === 'tbd' ? (
              <span className={`sync-pill sync-pill--${syncState}`}>
                {syncLabel(syncState)}
              </span>
            ) : null}
            <PushNotice userId={session.id} />
            <DndNotice userId={session.id} />
            <button type="button" className="text-btn" onClick={handleSignOut}>
              Sign out
            </button>
          </div>
        </header>

        <nav className="tabnav" aria-label="페이지">
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={
                tab === item.id ? 'tabnav__item tabnav__item--active' : 'tabnav__item'
              }
              onClick={() => setTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </nav>

        {tab === 'g-challenge' ? (
          <ChallengePage boardKey="g" userId={session.id} />
        ) : null}

        {tab === 'w-challenge' ? (
          <ChallengePage boardKey="w" userId={session.id} />
        ) : null}

        {tab === 'g-habit' ? <HabitPage boardKey="g" userId={session.id} /> : null}

        {tab === 'w-habit' ? <HabitPage boardKey="w" userId={session.id} /> : null}

        {tab === 'calendar' ? <CalendarPage userId={session.id} /> : null}

        {tab === 'personal' ? <PersonalPage userId={session.id} /> : null}

        {tab === 'agenda' ? <AgendaPage userId={session.id} /> : null}

        {tab === 'tbd' ? <BoardPage userId={session.id} onSyncState={setSyncState} /> : null}
      </main>
    )
  }

  return (
    <main className="login">
      <div className="login__backdrop" aria-hidden="true" />
      <div className="login__grain" aria-hidden="true" />

      <div className="login__panel">
        <h1 className="login__brand">
          gawon<span>26</span>
        </h1>

        {!supabaseConfigured ? (
          <p className="form-error">
            `.env`에 `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY`를 넣고 다시
            빌드하세요.
          </p>
        ) : null}

        <form className="login__form" onSubmit={handleSubmit}>
          <div className="field">
            <label htmlFor="id">ID</label>
            <input
              id="id"
              name="id"
              type="text"
              autoComplete="username"
              value={id}
              onChange={(event) => setId(event.target.value)}
              required
              disabled={authBusy}
            />
          </div>

          <div className="field">
            <label htmlFor="password">Password</label>
            <input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
              disabled={authBusy}
            />
          </div>

          {authError ? <p className="form-error">{authError}</p> : null}

          <button className="login__submit" type="submit" disabled={authBusy}>
            {authBusy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
      </div>
    </main>
  )
}

function syncLabel(state) {
  switch (state) {
    case 'loading':
      return '연결 중'
    case 'saving':
      return '동기화 중'
    case 'live':
      return '실시간'
    case 'error':
      return '오류'
    default:
      return '대기'
  }
}
