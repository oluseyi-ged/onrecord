import { Fragment, useEffect, useState, type ReactNode } from 'react'
import { Link, useParams } from 'react-router'
import { cheer, focusedPlan, lagosDay, shareFocus, type Cheer } from '../data/extras'
import type { Member } from '../data/groups'
import { showSealed } from '../data/letter'
import { db } from '../firebase'
import { progressText, type Plan, type PlanEvent } from '../plan'
import { useMe } from '../session'
import { ErrorText, Loading, useAction } from '../ui'
import { AskBox, GuessBox, Incoming } from './Between'
import { InvitePanel } from './InvitePanel'
import { NotInGroup } from './NotInGroup'
import { day, PlanRow } from './PlanRow'
import { isQuiet, KnockButton, useKnocks } from './Knocking'
import { GroupReach } from './Reaching'
import { RollCall } from './RollCall'
import { TogetherRow, useTogether } from './Together'
import { useFeed } from './useFeed'
import { useGroup } from './useGroup'
import { useWide } from './useMedia'
import { useNow } from './useNow'
import { Nav } from './Nav'
import { useWitnesses, waitingFor, WitnessRow } from './Witnessing'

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

/** "I saw this": names, never a number. */
function Saw({ gid, event, cheers, names }: {
  gid: string; event: PlanEvent; cheers: Cheer[]; names: Map<string, string>
}) {
  const { person } = useMe()
  const action = useAction()
  const saw = cheers.filter((c) => c.eventId === event.id)
  const mine = saw.some((c) => c.ownerId === person.uid)
  const who = saw.map((c) => (c.ownerId === person.uid ? 'You' : (names.get(c.ownerId) ?? 'Someone')))
  return (
    <>
      {who.length > 0 && (
        <span className="row-meta">{new Intl.ListFormat('en-GB').format(who)} saw this</span>
      )}
      {!mine && event.ownerId !== person.uid && (
        <button type="button" className="link" disabled={action.busy}
          onClick={() => void action.run(() => cheer(db, gid, person.uid, event))}>
          Saw it
        </button>
      )}
      <ErrorText>{action.error}</ErrorText>
    </>
  )
}

function Entry({ event, plan, next, name, now, children }: {
  event: PlanEvent; plan?: Plan; next?: Plan; name: string; now: number; children: ReactNode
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
      {children}
    </li>
  )
}

export function GroupScreen() {
  const { gid = '' } = useParams()
  const { person, profile } = useMe()
  const { group, members, error } = useGroup(gid)
  const feed = useFeed(gid, person.uid)
  const now = useNow()
  const mineKnocks = useKnocks('knockerId', person.uid)
  const witnessed = useWitnesses('gid', gid)
  const talked = useWitnesses('witnessId', person.uid)
  const together = useTogether(gid)
  const [inviting, setInviting] = useState(false)
  const [who, setWho] = useState<string>()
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

  const stale = !!mine && (mine.focus ?? null) !== (profile.focus ?? null)
  useEffect(() => {
    if (stale) shareFocus(db, person.uid, profile.focus ?? null, [gid]).catch(() => {})
  }, [stale, profile.focus, person.uid, gid])

  if (group === null) return <NotInGroup />
  const problem = error ?? feed.error
  if (problem) return <main className="screen pad"><ErrorText>{problem}</ErrorText></main>
  if (!group || !members || !feed.plans || !feed.events) return <Loading />
  const alone = members.length === 1
  const names = new Map(members.map((m) => [m.uid, m.name]))
  const plans = [...feed.plans.values()].sort((a, b) => a.createdAt.toMillis() - b.createdAt.toMillis())
  const witnessOf = (plan: Plan) =>
    witnessed.witnesses?.find((w) => `${w.ownerId}_${w.planId}` === plan.id)

  // A phone shows one person at a time: you first, then in the order people joined.
  const phoneOrder = [...members].sort((a, b) => Number(b.uid === person.uid) - Number(a.uid === person.uid))
  const shown = phoneOrder.find((m) => m.uid === who) ?? phoneOrder[0]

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
          <Link className="link" to={`/g/${gid}/settings`} aria-label="Manage group">
            Manage
          </Link>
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
        <ErrorText>{mineKnocks.error ?? witnessed.error ?? talked.error ?? together.error}</ErrorText>
        {together.plans?.map((plan) => <TogetherRow key={plan.id} gid={gid} plan={plan} members={members} />)}
        <RollCall gid={gid} now={now} />
        {witnessed.witnesses?.filter((w) => w.witnessId === person.uid).map((witness) => {
          const plan = feed.plans?.get(`${witness.ownerId}_${witness.planId}`)
          const talk = !!talked.witnesses?.some((t) => t.planId === witness.planId && t.talk)
          return plan && (
            <WitnessRow key={plan.id} witness={{ ...witness, talk }} plan={plan} now={now}
              name={names.get(witness.ownerId) ?? 'Someone'} />
          )
        })}
        <GroupReach group={group} now={now} />
        <Incoming gid={gid} asks={feed.received.filter((a) =>
          // Gone once its plan is closed or out of the group, its date has passed, or you said no.
          feed.plans?.get(a.id)?.status === 'active' && a.by >= lagosDay(now) && a.answer !== 'no')} names={names} />
        {view === 'latest' ? (
          <ul className="feed">
            {members.filter((m) => m.uid !== person.uid).map((member) => {
              // One each, the longest quiet: never a tally of someone's quiet plans.
              const quiet = plans
                .filter((p) => p.ownerId === member.uid && !p.private && isQuiet(p, now))
                .sort((a, b) => a.lastUpdateAt.toMillis() - b.lastUpdateAt.toMillis())[0]
              return quiet && (
                <li key={member.uid} className="row quiet-row">
                  <span>
                    <span className="row-meta">{member.name} has gone quiet</span>
                    <span className="quiet-title">{quiet.title}</span>
                  </span>
                  {mineKnocks.knocks && <KnockButton gid={gid} plan={quiet} mine={mineKnocks.knocks} now={now} />}
                </li>
              )
            })}
            {feed.events.length === 0 && <li className="row">Nothing yet.</li>}
            {feed.events.map((event) => {
              const plan = event.planId ? feed.plans?.get(`${event.ownerId}_${event.planId}`) : undefined
              return (
                <Entry key={event.id} event={event} now={now} name={names.get(event.ownerId) ?? 'Someone'}
                  plan={plan} next={feed.plans?.get(`${event.ownerId}_${plan?.replacedBy}`)}>
                  <Saw gid={gid} event={event} cheers={feed.cheers} names={names} />
                </Entry>
              )
            })}
          </ul>
        ) : (
          <>
          {!wide && !alone && (
            <div className="who" role="group" aria-label="Whose plans">
              {phoneOrder.map((m) => (
                <button key={m.uid} type="button" aria-pressed={m === shown} onClick={() => setWho(m.uid)}>
                  {m.uid === person.uid ? 'You' : m.name}
                </button>
              ))}
            </div>
          )}
          <ul className="everyone">
            {(wide ? members : [shown]).map((member) => {
              const focus = focusedPlan(member.focus, now)
              const focused = (p: Plan) => p.id === `${member.uid}_${focus}` && p.status === 'active' && !p.private
              const theirs = plans
                .filter((p) => p.ownerId === member.uid && p.status !== 'changed')
                .sort((a, b) => Number(focused(b)) - Number(focused(a)))
              return (
                <li key={member.uid} className="member">
                  <div className="member-head">
                    <h2>{member.name}</h2>
                    <span className="row-meta">{roleOf(member)}</span>
                    {member.uid !== person.uid && <GuessBox gid={gid} subject={member} />}
                  </div>
                  {theirs.length === 0 && <p className="row">No plans here yet.</p>}
                  {theirs.map((plan) => (
                    <Fragment key={plan.id}>
                      <PlanRow plan={plan} now={now} focus={focused(plan)}
                        waiting={waitingFor(witnessOf(plan), plan, now)}
                        was={plans.find((p) => p.id === `${plan.ownerId}_${plan.replaces}`)?.title} />
                      {member.uid !== person.uid && !plan.private && plan.status === 'active' && (
                        // Their goal, your own reason: the why is left for you to write.
                        <Link className="link me-too" to="/plans/new" aria-label={`Me too: ${plan.title}`}
                          state={{ title: plan.title, type: plan.type, target: plan.target, unit: plan.unit }}>
                          Me too
                        </Link>
                      )}
                      {member.uid !== person.uid && !plan.private && isQuiet(plan, now) && mineKnocks.knocks && (
                        <div className="between">
                          <KnockButton gid={gid} plan={plan} mine={mineKnocks.knocks} now={now} />
                        </div>
                      )}
                      {member.uid === person.uid && !plan.private && plan.status === 'active' && !alone && (
                        <AskBox gid={gid} planId={plan.id.slice(person.uid.length + 1)} members={members}
                          ask={feed.sent.find((a) => a.id === plan.id)} />
                      )}
                    </Fragment>
                  ))}
                </li>
              )
            })}
          </ul>
          </>
        )}
      </div>
      {view === 'plans' && !alone && (
        <p className="row">
          <Link className="link" to={`/g/${gid}/together/new`}>Propose a plan for everyone</Link>
        </p>
      )}
      <Nav />
    </main>
  )
}
