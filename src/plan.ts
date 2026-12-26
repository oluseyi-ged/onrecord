/** The shape of a plan and everything worked out from it. No Firestore writes here. */
import type { Timestamp } from 'firebase/firestore'

export type PlanType = 'number' | 'weekly' | 'simple'
export type Status = 'active' | 'done' | 'changed' | 'dropped'
export type EventType =
  | 'created' | 'progress' | 'note' | 'help' | 'changed' | 'dropped' | 'revived' | 'done' | 'joined' | 'left'
export const STATUS_EVENTS: EventType[] = ['created', 'changed', 'dropped', 'revived', 'done']

/** One line of a plan's history, or of a group's. */
export interface PlanEvent {
  id: string
  type: EventType
  at: Timestamp
  ownerId: string
  planId?: string
  name?: string
  note?: string
  reason?: string
  current?: number
}

/** What the person fills in. */
export interface PlanInput {
  title: string
  why: string
  type: PlanType
  target: number | null
  unit: string | null
  current: number
  finishBy: string
  private: boolean
  groupIds: string[]
}

export interface Plan extends PlanInput {
  id: string
  ownerId: string
  status: Status
  /** True once it has ever been in a group. A shared plan can't become private. */
  shared: boolean
  replaces: string | null
  replacedBy: string | null
  /** Ids of the weeks ticked, carried through changes. */
  weeks?: string[]
  needsHelp: boolean
  reason: string | null
  createdAt: Timestamp
  lastUpdateAt: Timestamp
  statusChangedAt: Timestamp
  lastEventId: string
}

export const PLAN_LIMITS = { titleMin: 2, title: 60, why: 200, note: 280, reasonMin: 3, unit: 20, groups: 3, active: 20, number: 1e9 } as const
export const SIMPLE_STEPS = [
  { value: 0, label: 'Not started' },
  { value: 25, label: 'Started' },
  { value: 50, label: 'Halfway' },
  { value: 80, label: 'Nearly there' },
] as const
export const DEFAULT_FINISH = '2027-12-31'
export const PRIVACY_NOTE =
  'Your friends can’t see this. The person who runs OnRecord technically could, but won’t look.'

/** Midnight in Lagos. firestore.rules holds the same instant and is what enforces it. */
export const YEAR_LOCK = Date.parse('2026-12-31T23:00:00Z')
const DAY = 86_400_000
/** Monday 4 January 2027, 00:00 in Lagos. */
const FIRST_WEEK = Date.parse('2027-01-03T23:00:00Z')

/** For display only. The phone's clock never decides anything. */
export const lockTime = (createdAt: number) => Math.max(YEAR_LOCK, createdAt + DAY)
export const isLocked = (plan: Pick<Plan, 'replaces' | 'createdAt'>, now: number) =>
  plan.replaces !== null || now >= lockTime(plan.createdAt.toMillis())

export const weeksSoFar = (now: number) => (now < FIRST_WEEK ? 0 : Math.floor((now - FIRST_WEEK) / (7 * DAY)) + 1)

/** Weeks that can be ticked now: this one, and last week until the end of Wednesday. */
export function openWeeks(now: number): { id: string; monday: number }[] {
  const weeks = weeksSoFar(now)
  return [weeks - 2, weeks - 1]
    .filter((i) => i >= 0 && now < FIRST_WEEK + i * 7 * DAY + 10 * DAY)
    .map((i) => {
      const monday = FIRST_WEEK + i * 7 * DAY
      // Named for the Monday as Lagos sees it, an hour ahead of UTC.
      return { id: `week-${new Date(monday + 3_600_000).toISOString().slice(0, 10)}`, monday }
    })
}

export const LETTER_LIMIT = 5000
export const SEAL_BY = Date.parse('2027-01-31T23:00:00Z')
export const LETTER_OPENS = Date.parse('2027-12-30T23:00:00Z')

/** How full the bar is, 0 to 100. */
export function fill(plan: Pick<Plan, 'type' | 'status' | 'current' | 'target'>, now: number): number {
  if (plan.status === 'done') return 100
  if (plan.type === 'simple') return plan.current
  const whole = plan.type === 'weekly' ? weeksSoFar(now) : (plan.target ?? 0)
  return whole ? Math.min(100, (plan.current / whole) * 100) : 0
}

export function progressText(plan: Pick<Plan, 'type' | 'current' | 'target' | 'unit'>, now: number): string {
  if (plan.type === 'simple') return SIMPLE_STEPS.find((s) => s.value === plan.current)?.label ?? ''
  if (plan.type === 'weekly') {
    const weeks = weeksSoFar(now)
    return weeks ? `${plan.current} of ${weeks} weeks` : 'Every week'
  }
  return [`${plan.current} of ${plan.target}`, plan.unit].filter(Boolean).join(' ')
}

/** Letters show how alive a plan is (spec section 12). */
export function liveliness(lastUpdate: number, now: number): 0 | 1 | 2 | 3 | 4 {
  const days = Math.floor((now - lastUpdate) / DAY)
  return days <= 3 ? 0 : days <= 7 ? 1 : days <= 14 ? 2 : days <= 20 ? 3 : 4
}

export function lastSeenText(lastUpdate: number, now: number): string {
  const days = Math.max(0, Math.floor((now - lastUpdate) / DAY))
  if (days >= 21) return `Quiet for ${days} days`
  return days === 0 ? 'Today' : days === 1 ? 'Yesterday' : `${days} days ago`
}

/** A roll call opens at 9:00 Lagos on a month's last day and stays open five days. */
export function rollCall(now: number): { month: string; closes: number; open: boolean } | null {
  const date = new Date(now)
  // Day 0 of the next month is the last day of this one.
  const opens = (back: number) => Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1 - back, 0, 8)
  const latest = now >= opens(0) ? opens(0) : opens(1)
  const month = new Date(latest).toISOString().slice(0, 7)
  if (month < '2027-01') return null
  const closes = latest + 5 * DAY
  return { month, closes, open: now < closes }
}

export function countdown(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const two = (n: number) => String(n).padStart(2, '0')
  const days = Math.floor(s / 86_400)
  const clock = [Math.floor(s / 3600) % 24, Math.floor(s / 60) % 60, s % 60].map(two).join(':')
  return days ? `${days}d ${clock}` : clock
}

const monthName = new Intl.DateTimeFormat('en-GB', { month: 'long' })

/** Your own why, handed back when a plan has gone quiet (21 days). Only ever shown to its owner. */
export function saidThen(plan: Plan, now: number): string | null {
  if (plan.status !== 'active' || !plan.why || liveliness(plan.lastUpdateAt.toMillis(), now) < 4) return null
  return `In ${monthName.format(plan.createdAt.toDate())} you said: “${plan.why}”`
}
