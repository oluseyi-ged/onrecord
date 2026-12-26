import { onSnapshot } from 'firebase/firestore'
import { useEffect, useState } from 'react'
import { loadMembers, loadMyGroups, type Group, type Member } from '../data/groups'
import {
  answerWitness, askWitness, confirmDone, dismissWitness, talkFirst, witnessQuery, WITNESS_DAYS, type Witness,
} from '../data/witness'
import { db } from '../firebase'
import type { Plan } from '../plan'
import { useMe } from '../session'
import { ErrorText, errorMessage, useAction } from '../ui'

export type PlanWitness = Witness & { planId: string; talk: boolean }

/** Witness records for your plans, the ones you witness, or one group's. Undefined until loaded. */
export function useWitnesses(field: 'ownerId' | 'witnessId' | 'gid', value: string) {
  const [docs, setDocs] = useState<{ id: string; planId: string; data: Witness }[]>()
  const [error, setError] = useState<string | null>(null)
  useEffect(
    () =>
      onSnapshot(
        witnessQuery(db, field, value),
        (snap) =>
          setDocs(snap.docs.map((d) => ({
            id: d.id, planId: d.ref.parent.parent!.id, data: d.data({ serverTimestamps: 'estimate' }) as Witness,
          }))),
        (e) => setError(errorMessage(e)),
      ),
    [field, value],
  )
  // "Let's talk first" is kept beside the record, where only the two of them can read it.
  const witnesses = docs?.filter((d) => d.id === 'one').map((d): PlanWitness => ({
    ...d.data,
    planId: d.planId,
    talk: docs.some((t) => t.id === 'talk' && t.planId === d.planId),
  }))
  return { witnesses, error }
}

/** Your own plan's witness. One asked through a group the plan has since left doesn't count. */
export const witnessFor = (witnesses: PlanWitness[] | undefined, plan: Plan) =>
  witnesses?.find((w) => w.planId === plan.id && plan.groupIds.includes(w.gid))

/** What a finished plan says until its witness confirms. After a week it simply shows as done. */
export function waitingFor(witness: PlanWitness | undefined, plan: Plan, now: number) {
  if (!witness || plan.status !== 'done' || witness.answer !== 'yes' || witness.confirmed === 'yes') return
  if (now - plan.statusChangedAt.toMillis() >= WITNESS_DAYS * 86_400_000) return
  return witness.talk ? `${witness.witnessName} wants to talk first` : `Done, waiting for ${witness.witnessName}`
}

/** On your own plan: who is your witness, or asking someone to be. */
export function MyWitness({ plan, witness }: { plan: Plan; witness?: PlanWitness }) {
  const { person, profile } = useMe()
  const [choices, setChoices] = useState<{ group: Group; member: Member }[]>()
  const [error, setError] = useState<string | null>(null)
  const action = useAction()
  const active = plan.status === 'active'

  async function choose() {
    try {
      const groups = await loadMyGroups(db, person.uid, profile.groupIds)
      const found = await Promise.all(
        groups.filter((g) => plan.groupIds.includes(g.id)).map(async (group) =>
          (await loadMembers(db, group.id)).filter((m) => m.uid !== person.uid).map((member) => ({ group, member }))),
      )
      // Someone in two of the groups is listed once.
      setChoices([...new Map(found.flat().map((c) => [c.member.uid, c])).values()])
    } catch (e: unknown) {
      setError(errorMessage(e))
    }
  }

  if (plan.private || !plan.groupIds.length) return null
  if (witness) {
    // Once it's done, only an answer worth reading is shown.
    if (!active && !witness.confirmed && !witness.talk) return null
    const name = witness.witnessName
    return (
      <div className="stack notice">
        <p>
          {witness.answer === 'no' ? `${name} can’t be your witness this time.`
            : witness.answer === null ? `You asked ${name} to be your witness.`
            : witness.confirmed ? <strong>{name} confirmed it.</strong>
            : witness.talk ? `${name} wants to talk first.`
            : <><strong>{name} is your witness.</strong> They confirm it when it’s done.</>}
        </p>
        {active && (
          <button type="button" className="link" disabled={action.busy}
            onClick={() => void action.run(() => dismissWitness(db, person.uid, plan.id))}>
            {witness.answer === 'no' ? 'Ask someone else' : 'Change witness'}
          </button>
        )}
        <ErrorText>{action.error}</ErrorText>
      </div>
    )
  }
  if (!active) return null
  return (
    <div className="stack">
      <ErrorText>{error ?? action.error}</ErrorText>
      {!choices ? (
        <button type="button" className="link" onClick={() => void choose()}>Ask someone to be your witness</button>
      ) : choices.length === 0 ? (
        <p className="hint">There’s nobody else in this plan’s groups yet.</p>
      ) : (
        choices.map(({ group, member }) => (
          <button key={member.uid} type="button" className="link" disabled={action.busy}
            onClick={() => void action.run(async () => {
              // A record left from a group this plan has since left would block the new one.
              await dismissWitness(db, person.uid, plan.id)
              await askWitness(db, person.uid, plan.id, member, group.id)
              setChoices(undefined)
            })}>
            Ask {member.name}
          </button>
        ))
      )}
    </div>
  )
}

/** In a group: what a friend needs from you as their witness. */
export function WitnessRow({ witness, plan, name, now }: {
  witness: PlanWitness; plan: Plan; name: string; now: number
}) {
  const { person } = useMe()
  const action = useAction()
  const asked = witness.answer === null && plan.status === 'active'
  const finished = !!waitingFor(witness, plan, now)
  if (!asked && !finished) return null
  const { ownerId, planId } = witness
  return (
    <div className="row">
      <span className="row-meta">{asked ? `${name} asks you to be their witness` : `${name} says it’s done`}</span>
      <span className="entry-title">{plan.title}</span>
      <div className="head-actions">
        {asked ? (
          (['yes', 'no'] as const).map((answer) => (
            <button key={answer} type="button" className="link" disabled={action.busy}
              onClick={() => void action.run(() => answerWitness(db, ownerId, planId, answer))}>
              {answer === 'yes' ? 'I’ll do it' : 'Not this time'}
            </button>
          ))
        ) : (
          <>
            <button type="button" className="link" disabled={action.busy}
              onClick={() => void action.run(() => confirmDone(db, ownerId, planId))}>
              Confirm
            </button>
            {!witness.talk && (
              <button type="button" className="link" disabled={action.busy}
                onClick={() => void action.run(() => talkFirst(db, ownerId, planId, person.uid))}>
                Let’s talk first
              </button>
            )}
          </>
        )}
      </div>
      {finished && witness.talk && <span className="hint">You told {name} you’d like to talk first.</span>}
      <ErrorText>{action.error}</ErrorText>
    </div>
  )
}
