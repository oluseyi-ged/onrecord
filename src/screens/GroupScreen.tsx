import { Fragment, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import type { Member } from '../data/groups'
import { showSealed } from '../data/letter'
import { db } from '../firebase'
import { progressText, type Plan, type PlanEvent } from '../plan'
import { useMe } from '../session'
import { ErrorText, Loading } from '../ui'
import { InvitePanel } from './InvitePanel'
import { NotInGroup } from './NotInGroup'
import { day, PlanRow } from './PlanRow'
import { useFeed } from './useFeed'
import { useGroup } from './useGroup'
import { useWide } from './useMedia'
import { useNow } from './useNow'

const weekday = new Intl.DateTimeFormat('en-GB', { weekday: 'long' })

function when(at: Date, now: number): string {
  const midnight = (d: Date | number) => new Date(d).setHours(0, 0, 0, 0)
  const days = Math.round((midnight(now) - midnight(at)) / 86_400_000)
  return days <= 0 ? 'today' : days === 1 ? 'yesterday' : days < 7 ? weekday.format(at) : day.format(at)
}

const VERBS: Partial<Record<PlanEvent['type'], string>> = {
  created: 'added', progress: 'moved', note: 'wrote about', help: 'asked for help with',
  changed: 'changed', dropped: 'dropped', revived: 'brought back', done: 'finished',
}

function Entry({ event, plan, next, name, now }: {
  event: PlanEvent; plan?: Plan; next?: Plan; name: string; now: number
}) {
  const at = when(event.at.toDate(), now)
  if (event.type === 'joined' || event.type === 'left')
    return (
      <li className="row">
        <span className="row-meta">{at}</span>
        <span className="entry-title">{event.name} {event.type} the group</span>
      </li>
    )
  // A replacement is announced once, by the entry for the plan it changed.
  if (!plan || (event.type === 'created' && plan.replaces)) return null
  const hidden = plan.private
  return (
    <li className="row">
      <span className="row-meta">
        {name} {VERBS[event.type]} {hidden ? 'a private plan' : 'a plan'}, {at}
      </span>
      {!hidden &&
        (event.type === 'changed' && next ? (
          <>
            <s className="was">{plan.title}</s>
            <span className="entry-title">{next.title}</span>
          </>
        ) : event.type === 'dropped' ? (
          <s className="entry-title dropped">{plan.title}</s>
        ) : (
          <span className="entry-title">
            <span className={event.type === 'revived' ? 'lift' : undefined}>{plan.title}</span>
          </span>
        ))}
      {!hidden && event.type === 'progress' && <span className="row-meta">{progressText(plan, now)}</span>}
      {event.note && <span>{event.note}</span>}
      {event.reason && <span>“{event.reason}”</span>}
    </li>
  )
}

export function GroupScreen() {
  const { gid = '' } = useParams()
  const { person, profile } = useMe()
  const { group, members, error } = useGroup(gid)
  const feed = useFeed(gid)
  const now = useNow()
  const [inviting, setInviting] = useState(false)
  const wide = useWide()
  const [picked, setView] = useState<'latest' | 'plans'>()
  // A laptop has room for everyone side by side, so it opens there.
  const view = picked ?? (wide ? 'plans' : 'latest')

  // A letter sealed before joining shows here too, unless it's been hidden.
  const mine = members?.find((m) => m.uid === person.uid)
  const unmarked = !!mine && !mine.letterSealed && !!profile.sealedAt && !profile.hideSeal
  useEffect(() => {
    if (unmarked) showSealed(db, person.uid, [gid], true).catch(() => {})
  }, [unmarked, person.uid, gid])

  if (group === null) return <NotInGroup />
  const problem = error ?? feed.error
  if (problem) return <main className="screen pad"><ErrorText>{problem}</ErrorText></main>
  if (!group || !members || !feed.plans || !feed.events) return <Loading />
  const alone = members.length === 1
  const names = new Map(members.map((m) => [m.uid, m.name]))
  const plans = [...feed.plans.values()].sort((a, b) => a.createdAt.toMillis() - b.createdAt.toMillis())

  const roleOf = (m: Member) =>
    [m.uid === person.uid && 'You', m.uid === group.adminId && 'admin', m.letterSealed && 'letter sealed',
      `joined ${day.format(m.joinedAt.toDate())}`].filter(Boolean).join(', ')

  return (
    <main className="screen wide">
      <header className="head">
        <h1>{group.name}</h1>
        <div className="head-actions">
          {!alone && (
            <button type="button" className="link" aria-expanded={inviting} onClick={() => setInviting(!inviting)}>
              Invite
            </button>
          )}
          {wide && <Link className="btn" to="/plans/new">Add a plan</Link>}
        </div>
      </header>
      <div className="tabs">
        {(['latest', 'plans'] as const).map((tab) => (
          <button key={tab} type="button" aria-pressed={view === tab} onClick={() => setView(tab)}>
            {tab === 'latest' ? 'Latest' : 'Everyone’s plans'}
          </button>
        ))}
      </div>
      <div className="rows">
        {(alone || inviting) && <InvitePanel group={group} />}
        {view === 'latest' ? (
          <ul className="feed">
            {feed.events.length === 0 && <li className="row">Nothing yet.</li>}
            {feed.events.map((event) => {
              const plan = event.planId ? feed.plans?.get(`${event.ownerId}_${event.planId}`) : undefined
              return (
                <Entry key={event.id} event={event} now={now} name={names.get(event.ownerId) ?? 'Someone'}
                  plan={plan} next={feed.plans?.get(`${event.ownerId}_${plan?.replacedBy}`)} />
              )
            })}
          </ul>
        ) : (
          <ul className="everyone">
            {members.map((member) => {
              const theirs = plans.filter((p) => p.ownerId === member.uid && p.status !== 'changed')
              return (
                <li key={member.uid} className="member">
                  <div className="member-head">
                    <h2>{member.name}</h2>
                    <span className="row-meta">{roleOf(member)}</span>
                  </div>
                  {theirs.length === 0 && <p className="row">No plans here yet.</p>}
                  {theirs.map((plan) => (
                    <Fragment key={plan.id}>
                      <PlanRow plan={plan} now={now}
                        was={plans.find((p) => p.id === `${plan.ownerId}_${plan.replaces}`)?.title} />
                      {member.uid !== person.uid && !plan.private && plan.status === 'active' && (
                        // Their goal, your own reason: the why is left for you to write.
                        <Link className="link me-too" to="/plans/new" aria-label={`Me too: ${plan.title}`}
                          state={{ title: plan.title, type: plan.type, target: plan.target, unit: plan.unit }}>
                          Me too
                        </Link>
                      )}
                    </Fragment>
                  ))}
                </li>
              )
            })}
          </ul>
        )}
      </div>
      <nav className="bar">
        <Link className="link" to="/friends">
          Friends
        </Link>
        <Link className="link" to={`/g/${gid}/settings`}>
          Group settings
        </Link>
      </nav>
    </main>
  )
}
