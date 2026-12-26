import { LETTER_OPENS, type Plan, type PlanEvent } from './plan'

export interface StoryLine {
  key: string
  at: Date
  text: string
  /** The person's own words, if they wrote any. */
  words?: string
  dropped?: boolean
}

/** The year opens with the letter. */
export const REVIEW_OPENS = LETTER_OPENS
/** The end of 31 December 2027 in Lagos. */
const YEAR_ENDS = Date.parse('2027-12-31T23:00:00Z')

const month = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'Africa/Lagos' })

function line(event: PlanEvent, plan: Plan, plans: Plan[]): Omit<StoryLine, 'key' | 'at'> | null {
  switch (event.type) {
    case 'created':
      // A replacement is told by the "changed" line of the plan it replaced.
      return plan.replaces ? null : { text: `Planned: ${plan.title}`, words: plan.why }
    case 'changed': {
      const next = plans.find((p) => p.id === plan.replacedBy)
      return next ? { text: `Changed: ${plan.title} to ${next.title}`, words: next.why } : null
    }
    case 'dropped':
      return { text: `Dropped: ${plan.title}`, words: event.reason, dropped: true }
    case 'revived':
      return { text: `Brought back: ${plan.title}` }
    case 'done':
      return { text: `Finished: ${plan.title}` }
    default:
      return event.note ? { text: plan.title, words: event.note } : null
  }
}

/** One person's year in order, by month. Only ever shown to them. */
export function yearStory(plans: Plan[], events: PlanEvent[]) {
  const months: { name: string; lines: StoryLine[] }[] = []
  for (const event of [...events].sort((a, b) => a.at.toMillis() - b.at.toMillis())) {
    const plan = plans.find((p) => p.id === event.planId)
    if (!plan || event.at.toMillis() >= YEAR_ENDS) continue
    const told = line(event, plan, plans)
    if (!told) continue
    const at = event.at.toDate()
    const name = month.format(at)
    if (months.at(-1)?.name !== name) months.push({ name, lines: [] })
    months.at(-1)!.lines.push({ ...told, key: `${plan.id}/${event.id}`, at })
  }
  return months
}
