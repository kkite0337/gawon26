const ACCOUNTS = {
  cjftn88: '53365114',
  kkite: '030102',
}

const SESSION_KEY = 'gawon26.session'

export function getSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed?.id || !(parsed.id in ACCOUNTS)) return null
    return parsed
  } catch {
    return null
  }
}

export function signInWithId(id, password) {
  const username = id.trim()
  const expected = ACCOUNTS[username]
  if (!expected || expected !== password) {
    throw new Error('아이디 또는 비밀번호가 올바르지 않습니다.')
  }

  const session = { id: username }
  localStorage.setItem(SESSION_KEY, JSON.stringify(session))
  return session
}

export function signOut() {
  localStorage.removeItem(SESSION_KEY)
}
