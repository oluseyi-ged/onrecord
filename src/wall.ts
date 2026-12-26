import { progressText, type Plan } from './plan'

export interface WallEntry {
  title: string
  status: string
  struck: boolean
  /** The title this one replaced. */
  was?: string
}

const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long' })

/** What goes on your year's picture. It is made to be shared, so private plans and reasons stay off it. */
export function wallEntries(plans: Plan[], now: number): WallEntry[] {
  const open = plans.filter((p) => !p.private)
  return open
    .filter((p) => p.status !== 'changed')
    .map((plan) => ({
      title: plan.title,
      status:
        plan.status === 'dropped' ? `Dropped ${day.format(plan.statusChangedAt.toDate())}`
        : plan.status === 'done' ? `Done ${day.format(plan.statusChangedAt.toDate())}`
        : progressText(plan, now),
      struck: plan.status === 'dropped',
      was: open.find((p) => p.id === plan.replaces)?.title,
    }))
}
