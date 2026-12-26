import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { createGroup } from '../data/groups'
import { db } from '../firebase'
import { useMe } from '../session'
import { ErrorText, errorCode, errorMessage, Field, useAction } from '../ui'
import { groupNameError, LIMITS } from '../validate'
import { usePrune } from './usePrune'

export function NewGroup() {
  const { person, profile } = useMe()
  const navigate = useNavigate()
  usePrune()
  const [name, setName] = useState('')
  const [tried, setTried] = useState(false)
  const { busy, error, run } = useAction()
  const full = profile.groupIds.length >= LIMITS.groupsPerPerson

  function submit(event: FormEvent) {
    event.preventDefault()
    setTried(true)
    if (groupNameError(name)) return
    void run(
      async () => navigate(`/g/${await createGroup(db, person, name.trim())}`, { replace: true }),
      (e) => (errorCode(e) === 'permission-denied' ? 'You can be in up to 5 groups.' : errorMessage(e)),
    )
  }

  return (
    <main className="screen pad">
      <Link className="link back" to="/friends">
        Friends
      </Link>
      <h1 className="display">Name your group</h1>
      {full && !busy ? (
        <p>You’re in 5 groups, which is the most. Leave one to create another.</p>
      ) : (
        <form className="stack" onSubmit={submit} noValidate>
          <Field id="group-name" label="Group name" maxLength={LIMITS.groupName} value={name}
            onChange={(e) => setName(e.target.value)} error={tried ? groupNameError(name) : null} />
          <ErrorText>{error}</ErrorText>
          <button className="btn btn-big" disabled={busy}>
            Create group
          </button>
        </form>
      )}
    </main>
  )
}
