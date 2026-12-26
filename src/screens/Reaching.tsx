// What reaches past one group: shop window, suggestions, requests to join and goals shared with another group.
import { useEffect, useState, type FormEvent } from 'react'
import { loadMembers, loadMyGroups, type Group, type Member } from '../data/groups'
import {
  approve, closeWindow, endGoal, GOAL_DAYS, GOAL_LIMIT, LINE_LIMIT, loadWindow, openWindow, proposeGoal,
  refreshWindow, removeRequest, suggest, type Goal, type Request,
} from '../data/reach'
import { db } from '../firebase'
import { lagosDay } from '../data/extras'
import { useMe } from '../session'
import { Confirm, ErrorText, errorMessage, Field, useAction } from '../ui'
import { day } from './PlanRow'
import { ShareLink } from './ShareLink'
import { useReach } from './useReach'

const goalUrl = (code: string) => `${location.origin}/goal/${code}`
export const goalDate = (by: string) => {
  const date = new Date(`${by}T12:00:00Z`)
  return Number.isNaN(date.getTime()) ? by : day.format(date)
}
const waiting = (goal: Goal) => goal.gidB === null
const expired = (goal: Goal, now: number) => waiting(goal) && now - goal.at.toMillis() > GOAL_DAYS * 86_400_000

function RequestRow({ request }: { request: Request }) {
  const action = useAction()
  return (
    <div className="row">
      <span className="row-meta">
        {request.byName ? `${request.byName} suggests` : 'Asked through your shop window'}
      </span>
      <span className="entry-title">{request.name}</span>
      {request.approved ? (
        <span>You said yes. They haven’t joined yet.</span>
      ) : (
        <button type="button" className="link" disabled={action.busy}
          onClick={() => void action.run(() => approve(db, request.gid, request.uid))}>
          Let {request.name} join
        </button>
      )}
      <button type="button" className="link" disabled={action.busy}
        onClick={() => void action.run(() => removeRequest(db, request.gid, request.uid))}>
        {request.approved ? 'Take back the yes' : 'No'}
      </button>
      <ErrorText>{action.error}</ErrorText>
    </div>
  )
}

/** At the top of a group: who is waiting, and the goals shared with other groups. */
export function GroupReach({ group, now }: { group: Group; now: number }) {
  const { person } = useMe()
  const { goals, requests, error } = useReach(group.id, group.adminId === person.uid)

  useEffect(() => {
    // Only the window goes stale if this fails.
    refreshWindow(db, group).catch(() => {})
  }, [group])

  return (
    <>
      <ErrorText>{error}</ErrorText>
      {requests.map((request) => <RequestRow key={request.uid} request={request} />)}
      {goals.filter((goal) => !waiting(goal)).map((goal) => (
        <div key={goal.code} className="row">
          <span className="row-meta">A goal with {goal.gidA === group.id ? goal.nameB : goal.nameA}</span>
          <span className="entry-title">{goal.title}</span>
          <span className="row-meta">
            By {goalDate(goal.by)}{goal.by < lagosDay(now) && ', now past'}
          </span>
        </div>
      ))}
    </>
  )
}

function WindowSettings({ group }: { group: Group }) {
  const [line, setLine] = useState('')
  const action = useAction()
  const code = group.window

  useEffect(() => {
    if (code) loadWindow(db, code).then((shown) => shown && setLine(shown.line), () => {})
  }, [code])

  function submit(e: FormEvent) {
    e.preventDefault()
    void action.run(() => openWindow(db, group, line))
  }
  return (
    <div className="row stack">
      <h2>Shop window</h2>
      <p>A link that shows only the group’s name, how many are in it and one line. People ask to join; you decide.</p>
      <form className="stack" onSubmit={submit}>
        <Field id="window-line" label="One line about your group" maxLength={LINE_LIMIT} required value={line}
          onChange={(e) => setLine(e.target.value)} />
        <ErrorText>{action.error}</ErrorText>
        <button className={code ? 'link' : 'btn'} disabled={action.busy || !line.trim()}>
          {code ? 'Save the line' : 'Open a shop window'}
        </button>
      </form>
      {code && (
        <>
          <ShareLink url={`${location.origin}/w/${code}`} text={`${group.name} on OnRecord`}
            note="Anyone with this link can see those three things." />
          <Confirm label="Close the window" action="Close it" question="The link will stop working."
            onConfirm={() => closeWindow(db, group.id, code)} />
        </>
      )}
    </div>
  )
}

function GoalSettings({ group }: { group: Group }) {
  const { goals, error } = useReach(group.id, false)
  const [title, setTitle] = useState('')
  const [by, setBy] = useState('')
  const [now] = useState(Date.now)
  const action = useAction()

  function submit(e: FormEvent) {
    e.preventDefault()
    void action.run(async () => {
      await proposeGoal(db, group, title, by)
      setTitle('')
    })
  }
  return (
    <div className="row stack">
      <h2>A goal with another group</h2>
      <p>Send the link to the other group’s admin. Each group sees only the goal and the other group’s name.</p>
      <ErrorText>{error}</ErrorText>
      {goals.filter((goal) => !expired(goal, now)).map((goal) => (
        <div key={goal.code} className="stack notice">
          <p className="entry-title">{goal.title}</p>
          {waiting(goal) ? (
            <ShareLink url={goalUrl(goal.code)} text={`${group.name} has a goal to share with your group`}
              note={`Waiting for the other group. This link works for ${GOAL_DAYS} days.`} />
          ) : (
            <p>With {goal.gidA === group.id ? goal.nameB : goal.nameA}, by {goalDate(goal.by)}.</p>
          )}
          <Confirm label="End this goal" action="End it" question="It will be gone for both groups."
            onConfirm={() => endGoal(db, goal.code)} />
        </div>
      ))}
      <form className="stack" onSubmit={submit}>
        <Field id="goal-title" label="The goal" maxLength={GOAL_LIMIT} required value={title}
          onChange={(e) => setTitle(e.target.value)} />
        <Field id="goal-by" label="By" type="date" required min={lagosDay(now)} value={by}
          onChange={(e) => setBy(e.target.value)} />
        <ErrorText>{action.error}</ErrorText>
        <button className="btn" disabled={action.busy || !title.trim() || !by}>Make the link</button>
      </form>
    </div>
  )
}

/** Friends from your other groups, any of whom you can put forward to this one. */
function Suggest({ group, members }: { group: Group; members: Member[] }) {
  const { person, profile } = useMe()
  const [open, setOpen] = useState(false)
  const [others, setOthers] = useState<{ uid: string; name: string; from: string }[]>()
  const [sent, setSent] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const action = useAction()
  const ids = profile.groupIds.join()
  const here = members.map((m) => m.uid).join()

  useEffect(() => {
    if (!open) return
    async function load() {
      const mine = await loadMyGroups(db, person.uid, ids.split(','))
      const found = new Map<string, { uid: string; name: string; from: string }>()
      for (const other of mine.filter((g) => g.id !== group.id))
        for (const m of await loadMembers(db, other.id))
          if (!here.split(',').includes(m.uid)) found.set(m.uid, { uid: m.uid, name: m.name, from: other.id })
      setOthers([...found.values()])
    }
    load().catch((e: unknown) => setError(errorMessage(e)))
  }, [open, ids, here, group.id, person.uid])

  return (
    <div className="row stack">
      <h2>Suggest someone</h2>
      {!open ? (
        <button type="button" className="link" onClick={() => setOpen(true)}>
          Choose from your other groups
        </button>
      ) : (
        <>
          <ErrorText>{error ?? action.error}</ErrorText>
          {!others && !error && <p role="status">Loading…</p>}
          {others?.length === 0 && <p>Nobody from your other groups is missing from this one.</p>}
          {others?.map((them) =>
            sent.includes(them.uid) ? (
              <p key={them.uid}>{them.name} is with the admin.</p>
            ) : (
              <button key={them.uid} type="button" className="link" disabled={action.busy}
                onClick={() => void action.run(async () => {
                  await suggest(db, person, group, them, them.from)
                  setSent((before) => [...before, them.uid])
                }, () => 'Couldn’t suggest them. Someone may have already.')}>
                Suggest {them.name}
              </button>
            ),
          )}
        </>
      )}
    </div>
  )
}

export function ReachSettings({ group, members }: { group: Group; members: Member[] }) {
  const { person } = useMe()
  return (
    <>
      <Suggest group={group} members={members} />
      {group.adminId === person.uid && (
        <>
          <WindowSettings group={group} />
          <GoalSettings group={group} />
        </>
      )}
    </>
  )
}
