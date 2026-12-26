import { PLAN_LIMITS, type PlanInput } from './plan'

/** One source for every form's limits. firestore.rules enforces the same numbers. */
export const LIMITS = {
  displayName: 40,
  groupName: 40,
  groupSize: 20,
  groupsPerPerson: 5,
  inviteDays: 14,
  password: 6,
} as const

const name = (value: string, max: number, label: string): string | null => {
  const trimmed = value.trim()
  if (!/[\p{L}\p{N}\p{P}\p{S}]/u.test(trimmed)) return `Enter ${label}.`
  if (trimmed.length > max) return `Keep it to ${max} characters or fewer.`
  return null
}

export const displayNameError = (v: string) => name(v, LIMITS.displayName, 'your name')
export const groupNameError = (v: string) => name(v, LIMITS.groupName, 'a group name')
/** The only photos the rules accept: the ones Google hosts. */
export const googlePhoto = (url: string | null) =>
  url && /^https:\/\/lh[0-9]+\.googleusercontent\.com\/.{1,900}$/.test(url) ? url : null

export const emailError = (v: string) =>
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim()) ? null : 'Enter an email address.'
export const passwordError = (v: string) =>
  v.length >= LIMITS.password ? null : `Use at least ${LIMITS.password} characters.`

export function planErrors(p: PlanInput): Partial<Record<'title' | 'target' | 'current' | 'finishBy', string>> {
  const errors: ReturnType<typeof planErrors> = {}
  const title = p.title.trim()
  const titleError = name(title, PLAN_LIMITS.title, 'your plan')
  if (titleError) errors.title = titleError
  else if (title.length < PLAN_LIMITS.titleMin) errors.title = 'Use at least 2 characters.'
  if (p.type === 'number') {
    const ok = (n: number) => Number.isFinite(n) && n >= 0 && n <= PLAN_LIMITS.number
    if (!ok(p.target ?? NaN) || !p.target) errors.target = 'Enter a number above 0.'
    if (!ok(p.current)) errors.current = 'Enter a number, or 0.'
  }
  if (!/^20\d{2}-\d{2}-\d{2}$/.test(p.finishBy)) errors.finishBy = 'Pick a date.'
  return errors
}
