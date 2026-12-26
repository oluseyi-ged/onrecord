import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { isMember, joinGroup, loadInvite, type Invite } from '../data/groups'
import { db } from '../firebase'
import { useMe, useSession } from '../session'
import { ErrorText, errorCode, errorMessage, Loading, useAction } from '../ui'
import { LIMITS } from '../validate'
import { Deleting } from './Deleting'
import { NameStep } from './NameStep'
import { SignInForm } from './SignIn'
import { usePrune } from './usePrune'

function Accept({ invite }: { invite: Invite }) {
  const { person, profile } = useMe()
  const navigate = useNavigate()
  const [member, setMember] = useState<boolean>()
  usePrune()
  const { busy, error, run } = useAction()

  useEffect(() => {
    isMember(db, invite.gid, person.uid).then(setMember, () => setMember(false))
  }, [invite.gid, person.uid])

  if (member === undefined) return <p role="status">Loading…</p>
  if (member) return <Link className="btn btn-big" to={`/g/${invite.gid}`}>Open the group</Link>
  if (profile.groupIds.length >= LIMITS.groupsPerPerson && !profile.groupIds.includes(invite.gid))
    return (
      <div className="stack">
        <p>You’re in 5 groups, which is the most. Leave one, then open this link again.</p>
        <Link className="btn" to="/">Your 2027</Link>
      </div>
    )

  const join = () =>
    run(
      async () => {
        await joinGroup(db, person, invite)
        await navigate(`/g/${invite.gid}`, { replace: true })
      },
      (e) =>
        errorCode(e) === 'permission-denied'
          ? 'Couldn’t join. The group may be full, or the link was just turned off.'
          : errorMessage(e),
    )

  return (
    <div className="stack">
      <ErrorText>{error}</ErrorText>
      <button type="button" className="btn btn-big" disabled={busy} onClick={() => void join()}>
        Join group
      </button>
    </div>
  )
}

export function Join() {
  const { code = '' } = useParams()
  const { user, profile, error: sessionError } = useSession()
  const [invite, setInvite] = useState<Invite | null>()
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    loadInvite(db, code).then(setInvite, (e: unknown) => setError(errorMessage(e)))
  }, [code])

  if (error) return <main className="screen pad"><ErrorText>{error}</ErrorText></main>
  if (invite === undefined || user === undefined) return <Loading />
  if (invite === null)
    return (
      <main className="screen pad">
        <h1 className="display">This link no longer works.</h1>
        <p>Ask your friend to send a new one.</p>
        <Link className="btn" to="/">Open OnRecord</Link>
      </main>
    )
  if (user && profile === null) return <NameStep />
  if (profile?.deleting) return <Deleting />

  return (
    <main className="screen pad sage">
      <p className="wordmark">OnRecord</p>
      <h1 className="display">{invite.groupName}</h1>
      <p className="lede">{invite.inviterName} invited you to put your plans for 2027 on record together.</p>
      {!user ? <SignInForm /> : profile ? <Accept invite={invite} /> : <ErrorText>{sessionError}</ErrorText>}
    </main>
  )
}
