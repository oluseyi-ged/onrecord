import { useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { leaveGroup, removeMember, renameGroup, turnOffLinks, type Group } from '../data/groups'
import { db } from '../firebase'
import { useMe } from '../session'
import { ErrorText, Field, Loading, useAction } from '../ui'
import { groupNameError, LIMITS } from '../validate'
import { NotInGroup } from './NotInGroup'
import { useGroup } from './useGroup'

/** A second tap before anything that can't be taken back with one. */
function Confirm({ label, question, action, onConfirm }: {
  label: ReactNode
  question: string
  action: string
  onConfirm: () => Promise<unknown>
}) {
  const [asking, setAsking] = useState(false)
  const { busy, error, run } = useAction()
  if (!asking)
    return (
      <button type="button" className="link" onClick={() => setAsking(true)}>
        {label}
      </button>
    )
  return (
    <div className="stack confirm">
      <p>{question}</p>
      <ErrorText>{error}</ErrorText>
      <button type="button" className="btn" disabled={busy}
        onClick={() => void run(async () => { await onConfirm(); setAsking(false) })}>
        {action}
      </button>
      <button type="button" className="link" onClick={() => setAsking(false)}>
        Cancel
      </button>
    </div>
  )
}

function Rename({ group }: { group: Group }) {
  const [name, setName] = useState(group.name)
  const [saved, setSaved] = useState(false)
  const { busy, error, run } = useAction()
  function submit(event: FormEvent) {
    event.preventDefault()
    if (groupNameError(name)) return
    void run(async () => {
      await renameGroup(db, group.id, name.trim())
      setSaved(true)
    })
  }
  return (
    <form className="row stack" onSubmit={submit} noValidate>
      <Field id="group-name" label="Group name" maxLength={LIMITS.groupName} value={name}
        onChange={(e) => { setName(e.target.value); setSaved(false) }} error={groupNameError(name)} />
      <ErrorText>{error}</ErrorText>
      <button className="btn" disabled={busy}>{saved ? 'Saved' : 'Save name'}</button>
    </form>
  )
}

export function GroupSettings() {
  const { gid = '' } = useParams()
  const { person } = useMe()
  const navigate = useNavigate()
  const { group, members, error } = useGroup(gid)
  const [leaving, setLeaving] = useState(false)

  if (leaving) return <Loading />
  if (group === null) return <NotInGroup />
  if (error) return <main className="screen pad"><ErrorText>{error}</ErrorText></main>
  if (!group || !members) return <Loading />
  const admin = group.adminId === person.uid

  async function leave() {
    await leaveGroup(db, person.uid, gid)
    setLeaving(true)
    await navigate('/', { replace: true })
  }

  return (
    <main className="screen">
      <header className="head">
        <h1>Group settings</h1>
        <Link className="link" to={`/g/${gid}`}>
          Back
        </Link>
      </header>
      <div className="rows">
        {admin && <Rename group={group} />}
        {admin && (
          <div className="row">
            <Confirm label="Turn off invite links" action="Turn them off"
              question="Every link shared so far will stop working. You can make new ones."
              onConfirm={() => turnOffLinks(db, gid)} />
          </div>
        )}
        {admin &&
          members.filter((m) => m.uid !== person.uid).map((member) => (
            <div key={member.uid} className="row">
              <Confirm label={`Remove ${member.name}`} action={`Remove ${member.name}`}
                question={`${member.name} will lose access, and every invite link will stop working.`}
                onConfirm={() => removeMember(db, gid, member.uid)} />
            </div>
          ))}
        <div className="row">
          <Confirm label="Leave group" action="Leave group"
            question={members.length === 1
              ? 'You’re the only one here, so the group will be deleted.'
              : 'You’ll need a new invite link to come back.'}
            onConfirm={leave} />
        </div>
      </div>
    </main>
  )
}
