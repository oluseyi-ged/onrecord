import { Timestamp } from 'firebase/firestore'
import { expect, test } from 'vitest'
import { saidThen, type Plan } from './plan'
import { wallEntries } from './wall'

const at = Timestamp.fromDate(new Date('2027-01-10T12:00:00Z'))
const plan = (over: Partial<Plan>): Plan => ({
  id: 'a', ownerId: 'u', title: 'Run', why: 'Stairs', type: 'simple', target: null, unit: null, current: 0,
  finishBy: '2027-12-31', status: 'active', private: false, groupIds: [], shared: false, replaces: null,
  replacedBy: null, needsHelp: false, reason: null, createdAt: at, lastUpdateAt: at, statusChangedAt: at,
  lastEventId: 'created', ...over,
})

test('private plans and their old titles never reach the picture', () => {
  const entries = wallEntries(
    [
      plan({ id: 'a', title: 'Secret', private: true, status: 'changed', replacedBy: 'b' }),
      plan({ id: 'b', title: 'Open', replaces: 'a' }),
      plan({ id: 'c', title: 'Hidden', private: true }),
      plan({ id: 'd', title: 'Stopped', status: 'dropped', reason: 'My own reason' }),
    ],
    at.toMillis(),
  )
  expect(entries.map((e) => [e.title, e.was, e.struck])).toEqual([['Open', undefined, false], ['Stopped', undefined, true]])
  expect(JSON.stringify(entries)).not.toMatch(/Secret|Hidden|reason/)
})

test('your own why comes back only once a plan has gone quiet', () => {
  const after = (days: number, over: Partial<Plan> = {}) => saidThen(plan(over), at.toMillis() + days * 86_400_000)
  expect(after(20)).toBeNull()
  expect(after(21)).toBe('In January you said: “Stairs”')
  expect(after(30, { why: '' })).toBeNull()
  expect(after(30, { status: 'done' })).toBeNull()
})
