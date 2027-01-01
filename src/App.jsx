import { useEffect, useState } from 'react'
import { getSession, signInWithId, signOut } from './lib/auth'
import { clearPushNotifications, setPushAppVisible } from './lib/push'
import { supabaseConfigured } from './lib/supabase'
import PersonalPage from './pages/PersonalPage'
import ChallengePage from './pages/ChallengePage'
import HabitPage from './pages/HabitPage'
import StarEditAlert from './components/StarEditAlert'
import PushNotice from './components/PushNotice'
import DndNotice from './components/DndNotice'
import BoardStatusBar from './components/BoardStatusBar'

const PEOPLE = [
  { id: 'g', label: '가연' },
  { id: 'w', label: '원규' },
]

const SUBTABS = [
  { id: 'challenge', label: '챌린지' },
  { id: 'habit', label: '습관' },
]

export default function App() {
  const [session, setSession] = useState(() => getSession())
  const [person, setPerson] = useState('g')
  const [section, setSection] = useState('challenge')
  const [id, setId] = useState('')
  const [password, setPassword] = useState('')
  const [authError, setAuthError] = useState('')
  const [authBusy, setAuthBusy] = useState(false)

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
      setPerson('g')
      setSection('challenge')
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
    setPerson('g')
    setSection('challenge')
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
            <PushNotice userId={session.id} />
            <DndNotice userId={session.id} />
            <button type="button" className="text-btn" onClick={handleSignOut}>
              Sign out
            </button>
          </div>
        </header>

        <nav className="tabnav" aria-label="페이지">
          {PEOPLE.map((item) => (
            <button
              key={item.id}
              type="button"
              className={
                person === item.id ? 'tabnav__item tabnav__item--active' : 'tabnav__item'
              }
              onClick={() => {
                if (person !== item.id) setSection('challenge')
                setPerson(item.id)
              }}
            >
              {item.label}
            </button>
          ))}
          <button
            type="button"
            className={
              person === 'personal' ? 'tabnav__item tabnav__item--active' : 'tabnav__item'
            }
            onClick={() => setPerson('personal')}
          >
            일정 캘린더
          </button>
        </nav>

        {person === 'g' || person === 'w' ? (
          <nav className="tabnav tabnav--sub" aria-label="소메뉴">
            {SUBTABS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={
                  section === item.id
                    ? 'tabnav__item tabnav__item--sub tabnav__item--active'
                    : 'tabnav__item tabnav__item--sub'
                }
                onClick={() => setSection(item.id)}
              >
                {item.label}
              </button>
            ))}
          </nav>
        ) : null}

        {person === 'g' || person === 'w' ? (
          <BoardStatusBar key={person} boardKey={person} userId={session.id} />
        ) : null}

        {(person === 'g' || person === 'w') && section === 'challenge' ? (
          <ChallengePage boardKey={person} userId={session.id} />
        ) : null}

        {(person === 'g' || person === 'w') && section === 'habit' ? (
          <HabitPage boardKey={person} userId={session.id} />
        ) : null}

        {person === 'personal' ? <PersonalPage userId={session.id} /> : null}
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
