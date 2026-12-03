import { useEffect, useRef, useState } from 'react'
import { getSession, signInWithId, signOut } from './lib/auth'
import { supabase, supabaseConfigured } from './lib/supabase'
import AgendaPage from './pages/AgendaPage'
import CalendarPage from './pages/CalendarPage'
import ChallengePage from './pages/ChallengePage'
import StarEditAlert from './components/StarEditAlert'

const NOTE_ID = 'main'
const TABS = [
  { id: 'g-challenge', label: 'G챌린지' },
  { id: 'w-challenge', label: 'W챌린지' },
  { id: 'calendar', label: '캘린더' },
  { id: 'agenda', label: '안건' },
  { id: 'tbd', label: '미정' },
]

export default function App() {
  const [session, setSession] = useState(() => getSession())
  const [tab, setTab] = useState('tbd')
  const [id, setId] = useState('')
  const [password, setPassword] = useState('')
  const [authError, setAuthError] = useState('')
  const [authBusy, setAuthBusy] = useState(false)
  const [content, setContent] = useState('')
  const [syncState, setSyncState] = useState('idle')
  const [updatedBy, setUpdatedBy] = useState('')
  const saveTimer = useRef(null)
  const usernameRef = useRef('user')

  useEffect(() => {
    if (!supabase || !session) return

    let active = true
    usernameRef.current = session.id

    async function loadNote() {
      setSyncState('loading')
      const { data, error } = await supabase
        .from('notes')
        .select('content, updated_by')
        .eq('id', NOTE_ID)
        .maybeSingle()

      if (!active) return
      if (error) {
        setSyncState('error')
        setAuthError(error.message)
        return
      }

      setContent(data?.content ?? '')
      setUpdatedBy(data?.updated_by ?? '')
      setSyncState('live')
    }

    void loadNote()

    const channel = supabase
      .channel(`notes:${NOTE_ID}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'notes',
          filter: `id=eq.${NOTE_ID}`,
        },
        (payload) => {
          const row = payload.new
          if (!row || typeof row.content !== 'string') return
          setContent(row.content)
          setUpdatedBy(row.updated_by ?? '')
          setSyncState('live')
        },
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') setSyncState('live')
      })

    return () => {
      active = false
      clearTimeout(saveTimer.current)
      void supabase.removeChannel(channel)
    }
  }, [session])

  function queueSave(nextContent) {
    if (!supabase || !session) return
    clearTimeout(saveTimer.current)
    setSyncState('saving')
    saveTimer.current = setTimeout(async () => {
      const { error } = await supabase.from('notes').upsert({
        id: NOTE_ID,
        content: nextContent,
        updated_at: new Date().toISOString(),
        updated_by: usernameRef.current,
      })
      if (error) {
        setSyncState('error')
        setAuthError(error.message)
        return
      }
      setUpdatedBy(usernameRef.current)
      setAuthError('')
      setSyncState('live')
    }, 400)
  }

  function handleNoteChange(event) {
    const next = event.target.value
    setContent(next)
    queueSave(next)
  }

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
    setContent('')
    setUpdatedBy('')
    setAuthError('')
    setTab('tbd')
  }

  if (session) {
    return (
      <main
        className={
          tab === 'calendar' || tab === 'agenda' ? 'workspace workspace--wide' : 'workspace'
        }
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

        {tab === 'calendar' ? <CalendarPage userId={session.id} /> : null}

        {tab === 'agenda' ? <AgendaPage userId={session.id} /> : null}

        {tab === 'tbd' ? (
          <section className="workspace__panel">
            <h2 className="page-title">미정</h2>
            <label className="field-label" htmlFor="note">
              Shared board
            </label>
            <textarea
              id="note"
              className="note"
              value={content}
              onChange={handleNoteChange}
              spellCheck={false}
            />
            <p className="workspace__hint">
              {updatedBy
                ? `마지막 수정: ${updatedBy}`
                : '여러 기기에서 동시에 열면 실시간으로 맞춰집니다.'}
            </p>
            {authError ? <p className="form-error">{authError}</p> : null}
          </section>
        ) : null}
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
