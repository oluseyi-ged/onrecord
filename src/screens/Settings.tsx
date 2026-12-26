import { signOut } from 'firebase/auth'
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { renameSelf } from '../data/groups'
import { setHideSeal, showSealed } from '../data/letter'
import { markDeleting } from '../data/account'
import { auth, db, forgetDevice } from '../firebase'
import { PRIVACY_NOTE } from '../plan'
import { useMe } from '../session'
import { ErrorText, Field, useAction } from '../ui'
import { displayNameError, LIMITS } from '../validate'
import { SignInAgain } from './reauth'

export function Settings() {
  const { person, profile } = useMe()
  const [name, setName] = useState(profile.name)
  const [saved, setSaved] = useState(false)
  const { busy, error, run } = useAction()
  const seal = useAction()
  const [leaving, setLeaving] = useState(false)

  function submit(event: FormEvent) {
    event.preventDefault()
    if (displayNameError(name)) return
    void run(async () => {
      await renameSelf(db, person.uid, name.trim(), profile.groupIds)
      setSaved(true)
    })
  }

  return (
    <main className="screen">
      <header className="head">
        <h1>Settings</h1>
        <Link className="link" to="/">
          Your 2027
        </Link>
      </header>
      <div className="rows">
        <form className="row stack" onSubmit={submit} noValidate>
          <Field id="name" label="Your name" maxLength={LIMITS.displayName} value={name}
            onChange={(e) => { setName(e.target.value); setSaved(false) }} error={displayNameError(name)} />
          <ErrorText>{error}</ErrorText>
          <button className="btn" disabled={busy}>{saved ? 'Saved' : 'Save name'}</button>
        </form>
        <div className="row">
          <label className="choice">
            <input type="checkbox" checked={!profile.hideSeal} disabled={seal.busy}
              onChange={(e) => {
                const show = e.target.checked
                void seal.run(async () => {
                  await setHideSeal(db, person.uid, !show)
                  if (profile.sealedAt) await showSealed(db, person.uid, profile.groupIds, show)
                })
              }} />
            <span>Let friends see that I’ve sealed a letter</span>
          </label>
          <ErrorText>{seal.error}</ErrorText>
        </div>
        <p className="row">{PRIVACY_NOTE}</p>
        <div className="row">
          <button type="button" className="link" onClick={() => void signOut(auth).then(forgetDevice)}>
            Sign out
          </button>
        </div>
        <div className="row stack">
          {leaving ? (
            <>
              <p>
                This removes your plans, their history, your letter and your name from your groups, for good.
                It can’t be undone.
              </p>
              <SignInAgain action="Delete everything" then={() => markDeleting(db, person.uid)} />
              <button type="button" className="link" onClick={() => setLeaving(false)}>Keep my account</button>
            </>
          ) : (
            <button type="button" className="link" onClick={() => setLeaving(true)}>Delete my account</button>
          )}
        </div>
      </div>
    </main>
  )
}
