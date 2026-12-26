// The other end of a link or a suggestion: a shop window, a shared goal, and your own requests to join.
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { isMember, loadMyGroups, type Group } from '../data/groups'
import {
  agreeGoal, askToJoin, joinApproved, loadGoal, loadMyRequests, loadRequest, loadWindow, removeRequest,
  type Goal, type Request, type ShopWindow,
} from '../data/reach'
import { db } from '../firebase'
import { useMe, useSession } from '../session'
import { ErrorText, errorCode, errorMessage, Loading, useAction } from '../ui'
import { LIMITS } from '../validate'
import { Deleting } from './Deleting'
import { NameStep } from './NameStep'
import { goalDate } from './Reaching'
import { SignInForm } from './SignIn'

const full = `You’re in ${LIMITS.groupsPerPerson} groups, which is the most. Leave one, then come back.`
const couldNotJoin = (e: unknown) =>
  errorCode(e) === 'permission-denied' ? 'Couldn’t join. The group may be full.' : errorMessage(e)

function Ask({ offer, code }: { offer: ShopWindow; code: string }) {
  const { person, profile } = useMe()
  const navigate = useNavigate()
  const [state, setState] = useState<{ member: boolean; request: Request | null }>()
  const [error, setError] = useState<string | null>(null)
  const [again, setAgain] = useState(0)
  const action = useAction()

  useEffect(() => {
    Promise.all([isMember(db, offer.gid, person.uid), loadRequest(db, offer.gid, person.uid)]).then(
      // A suggestion says nothing until the admin has agreed to it.
      ([member, found]) => setState({ member, request: found?.byId && !found.approved ? null : found }),
      (e: unknown) => setError(errorMessage(e)),
    )
  }, [offer.gid, person.uid, again])

  if (error) return <ErrorText>{error}</ErrorText>
  if (!state) return <p role="status">Loading…</p>
  if (state.member) return <Link className="btn btn-big" to={`/g/${offer.gid}`}>Open the group</Link>
  if (profile.groupIds.length >= LIMITS.groupsPerPerson) return <p>{full}</p>
  const { request } = state
  return (
    <div className="stack">
      {request?.approved ? (
        <button type="button" className="btn btn-big" disabled={action.busy}
          onClick={() => void action.run(async () => {
            await joinApproved(db, person, offer.gid)
            await navigate(`/g/${offer.gid}`, { replace: true })
          }, couldNotJoin)}>
          Join group
        </button>
      ) : request ? (
        <p>You’ve asked. The admin decides. Come back here, or look under Friends.</p>
      ) : (
        <button type="button" className="btn btn-big" disabled={action.busy}
          onClick={() => void action.run(async () => {
            await askToJoin(db, person, offer, code)
            setAgain((n) => n + 1)
          })}>
          Ask to join
        </button>
      )}
      <ErrorText>{action.error}</ErrorText>
    </div>
  )
}

export function WindowPage() {
  const { code = '' } = useParams()
  const { user, profile, error: sessionError } = useSession()
  const [shown, setShown] = useState<ShopWindow | null>()
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    loadWindow(db, code).then(setShown, (e: unknown) => setError(errorMessage(e)))
  }, [code])

  if (error) return <main className="screen pad"><ErrorText>{error}</ErrorText></main>
  if (shown === undefined || user === undefined) return <Loading />
  if (shown === null)
    return (
      <main className="screen pad">
        <h1 className="display">This link no longer works.</h1>
        <Link className="btn" to="/">Open OnRecord</Link>
      </main>
    )
  if (user && profile === null) return <NameStep />
  if (profile?.deleting) return <Deleting />

  return (
    <main className="screen pad sage">
      <p className="wordmark">OnRecord</p>
      <h1 className="display">{shown.groupName}</h1>
      <p className="lede">{shown.size === 1 ? '1 person' : `${shown.size} people`}</p>
      <p className="big">{shown.line}</p>
      {!user ? <SignInForm /> : profile ? <Ask offer={shown} code={code} /> : <ErrorText>{sessionError}</ErrorText>}
    </main>
  )
}

export function GoalPage() {
  const { code = '' } = useParams()
  const { person, profile } = useMe()
  const navigate = useNavigate()
  const [goal, setGoal] = useState<Goal | null>()
  const [mine, setMine] = useState<Group[]>()
  const [error, setError] = useState<string | null>(null)
  const action = useAction()
  const ids = profile.groupIds.join()

  useEffect(() => {
    Promise.all([loadGoal(db, code), loadMyGroups(db, person.uid, ids ? ids.split(',') : [])]).then(
      ([found, groups]) => {
        setGoal(found)
        setMine(groups)
      },
      (e: unknown) => setError(errorMessage(e)),
    )
  }, [code, ids, person.uid])

  if (error) return <main className="screen pad"><ErrorText>{error}</ErrorText></main>
  if (goal === undefined || !mine) return <Loading />
  const run = mine.filter((g) => g.adminId === person.uid && g.id !== goal?.gidA)

  return (
    <main className="screen pad sage">
      <Link className="link back" to="/">Your 2027</Link>
      {goal === null || goal.gidB !== null ? (
        <h1 className="display">This link no longer works.</h1>
      ) : (
        <>
          <p>{goal.nameA} asks your group to share a goal</p>
          <h1 className="display">{goal.title}</h1>
          <p className="big">By {goalDate(goal.by)}</p>
          <div className="stack">
            {run.length === 0 && <p>Only a group’s admin can agree. Send this link to yours.</p>}
            {run.map((group) => (
              <button key={group.id} type="button" className="btn" disabled={action.busy}
                onClick={() => void action.run(async () => {
                  await agreeGoal(db, code, group)
                  await navigate(`/g/${group.id}`, { replace: true })
                })}>
                Agree for {group.name}
              </button>
            ))}
            <ErrorText>{action.error}</ErrorText>
          </div>
        </>
      )}
    </main>
  )
}

/** Under Friends: groups you asked to join, or were let into but haven't joined. */
export function MyRequests() {
  const { person, profile } = useMe()
  const navigate = useNavigate()
  const [requests, setRequests] = useState<Request[]>([])
  const [error, setError] = useState<string | null>(null)
  const action = useAction()
  const ids = profile.groupIds.join()

  useEffect(() => {
    loadMyRequests(db, person.uid).then(setRequests, (e: unknown) => setError(errorMessage(e)))
  }, [person.uid, ids])

  // A suggestion says nothing until the admin has agreed to it.
  const shown = requests.filter((r) => (r.approved || !r.byId) && !profile.groupIds.includes(r.gid))
  return (
    <>
      <ErrorText>{error}</ErrorText>
      {shown.map((request) => (
        <div key={request.gid} className="row">
          <span className="row-title">{request.groupName}</span>
          <span className="row-meta">
            {!request.approved ? 'You’ve asked to join. The admin decides.'
              : request.byName ? `${request.byName} suggested you, and the admin said yes.`
              : 'The admin said yes.'}
          </span>
          {request.approved && (profile.groupIds.length >= LIMITS.groupsPerPerson ? <span>{full}</span> : (
            <button type="button" className="link" disabled={action.busy}
              onClick={() => void action.run(async () => {
                await joinApproved(db, person, request.gid)
                await navigate(`/g/${request.gid}`)
              }, couldNotJoin)}>
              Join {request.groupName}
            </button>
          ))}
          <button type="button" className="link" disabled={action.busy}
            onClick={() => void action.run(async () => {
              await removeRequest(db, request.gid, person.uid)
              setRequests((before) => before.filter((r) => r.gid !== request.gid))
            })}>
            {request.approved ? 'No thanks' : 'Stop asking'}
          </button>
        </div>
      ))}
      <ErrorText>{action.error}</ErrorText>
    </>
  )
}
