import { Timestamp } from 'firebase/firestore'
import { expect, test } from 'vitest'
import type { EventType, Plan, PlanEvent } from './plan'
import { yearStory } from './review'

const at = (day: string) => Timestamp.fromDate(new Date(`${day}T12:00:00Z`))
const plan = (id: string, title: string, over: Partial<Plan> = {}) =>
  ({ id, title, why: '', replaces: null, replacedBy: null, ...over }) as Plan
const event = (planId: string, type: EventType, day: string, over: Partial<PlanEvent> = {}): PlanEvent =>
  ({ id: `${type}-${day}`, ownerId: 'u', planId, type, at: at(day), ...over })

test('tells the year in order, by month, in the person’s own words', () => {
  const story = yearStory(
    [plan('a', 'Run 10k', { why: 'Stairs', replacedBy: 'b' }), plan('b', 'Run 5k', { why: 'Knees', replaces: 'a' })],
    [
      event('b', 'done', '2027-03-02'),
      event('a', 'created', '2027-01-05'),
      event('b', 'created', '2027-02-01'),
      event('a', 'changed', '2027-02-01'),
      event('b', 'dropped', '2027-02-10', { reason: 'Rain' }),
      event('b', 'revived', '2027-02-20'),
      event('b', 'progress', '2027-02-25', { note: 'Slow but out' }),
      event('b', 'progress', '2027-02-26'),
      event('b', 'note', '2028-01-02', { note: 'Next year' }),
    ],
  )
  expect(story.map((m) => [m.name, m.lines.map((l) => [l.text, l.words])])).toEqual([
    ['January 2027', [['Planned: Run 10k', 'Stairs']]],
    ['February 2027', [
      ['Changed: Run 10k to Run 5k', 'Knees'],
      ['Dropped: Run 5k', 'Rain'],
      ['Brought back: Run 5k', undefined],
      ['Run 5k', 'Slow but out'],
    ]],
    ['March 2027', [['Finished: Run 5k', undefined]]],
  ])
})
