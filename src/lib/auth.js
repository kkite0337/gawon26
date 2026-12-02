import { supabase, toAuthEmail } from './supabase'

export async function signInWithId(id, password) {
  if (!supabase) {
    throw new Error('Supabase 환경 변수가 없습니다. .env 를 설정하세요.')
  }

  const email = toAuthEmail(id)
  const username = id.trim()

  const signIn = await supabase.auth.signInWithPassword({ email, password })
  if (!signIn.error) return signIn.data

  const signUp = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: { username },
    },
  })

  if (signUp.error) {
    throw signUp.error
  }

  if (signUp.data.session) {
    return signUp.data
  }

  const retry = await supabase.auth.signInWithPassword({ email, password })
  if (retry.error) throw retry.error
  return retry.data
}

export async function signOut() {
  if (!supabase) return
  const { error } = await supabase.auth.signOut()
  if (error) throw error
}
