import {
  EmailAuthProvider,
  GoogleAuthProvider,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  reauthenticateWithRedirect,
  type User,
} from 'firebase/auth'
import { useState, type FormEvent } from 'react'
import { auth } from '../firebase'
import { ErrorText, errorCode, Field, useAction } from '../ui'
import { REDIRECT_INSTEAD } from './SignIn'

const hasPassword = () => !!auth.currentUser?.providerData.some((p) => p.providerId === 'password')

async function google(user: User) {
  // Just back from the redirect below, or only just signed in.
  const { authTime } = await user.getIdTokenResult()
  if (Date.now() - Date.parse(authTime) < 4 * 60_000) return
  const provider = new GoogleAuthProvider()
  try {
    await reauthenticateWithPopup(user, provider)
  } catch (error: unknown) {
    if (!REDIRECT_INSTEAD.includes(errorCode(error))) throw error
    // Leaves the page. They come back signed in and tap the button once more.
    await reauthenticateWithRedirect(user, provider)
  }
}

/** Signing in again proves it's really you before anything is removed. */
export function SignInAgain({ action, then }: { action: string; then: () => Promise<unknown> }) {
  const [password, setPassword] = useState('')
  const { busy, error, run } = useAction()

  function submit(event: FormEvent) {
    event.preventDefault()
    const user = auth.currentUser
    if (!user) return
    void run(async () => {
      if (hasPassword())
        await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email ?? '', password))
      else await google(user)
      await then()
    })
  }

  return (
    <form className="stack" onSubmit={submit} noValidate>
      {hasPassword() && (
        <Field id="again" label="Your password" type="password" autoComplete="current-password"
          value={password} onChange={(e) => setPassword(e.target.value)} />
      )}
      <ErrorText>{error}</ErrorText>
      <button className="btn" disabled={busy || (hasPassword() && !password)}>
        {busy ? 'Working…' : action}
      </button>
    </form>
  )
}
