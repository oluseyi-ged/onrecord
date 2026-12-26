import { Link } from 'react-router'
import { fill, lastSeenText, liveliness, progressText, saidThen, type Plan } from '../plan'

const month = new Intl.DateTimeFormat('en-GB', { month: 'long' })
export const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long' })

/** A plan as it appears in a list, yours or a friend's. */
export function PlanRow({ plan, now, to, was, focus, knocked, waiting }: {
  plan: Plan; now: number; to?: string; was?: string; focus?: boolean; knocked?: string; waiting?: string
}) {
  // A friend's private plan arrives with nothing but its status.
  const hidden = plan.private && plan.title === undefined
  const active = plan.status === 'active'
  const updated = hidden ? 0 : plan.lastUpdateAt.toMillis()
  const tier = active && !hidden ? liveliness(updated, now) : 0
  const title = hidden ? 'A private plan' : plan.title
  const changedOn = plan.statusChangedAt.toDate()
  // `to` is only set on your own list.
  const said = to && !hidden ? saidThen(plan, now) : null

  const body = (
    <>
      {!hidden && plan.status !== 'dropped' && (
        <span className="fill" style={{ width: `${fill(plan, now)}%` }} aria-hidden="true" />
      )}
      {focus && <span className="focus-label">This month’s focus</span>}
      {was && <s className="was">{was}</s>}
      {plan.status === 'dropped' ? (
        <>
          <s className="plan-title dropped">{title}</s>
          <span className="quote">
            {hidden ? 'Reason kept private.' : `“${plan.reason}”`}
            <strong>Dropped {day.format(changedOn)}. Still on record.</strong>
          </span>
        </>
      ) : (
        <>
          <span className="plan-title">{title}</span>
          {said && <span className="quote">{said}</span>}
          <span className="plan-meta">
            {knocked ? (
              <>
                <span>{lastSeenText(updated, now)}</span>
                <span>{knocked}</span>
              </>
            ) : (
              <>
                <span>
                  {waiting ? `Done, waiting for ${waiting}` : plan.status === 'done' ? 'Done' : hidden ? 'Active' : progressText(plan, now)}
                  {!hidden && plan.private && ', private'}
                  {plan.needsHelp && active && ', asked for help'}
                </span>
                <span>
                  {!active ? day.format(changedOn)
                    : hidden ? `Since ${day.format(changedOn)}`
                    : was ? `Changed in ${month.format(plan.createdAt.toDate())}`
                    : lastSeenText(updated, now)}
                </span>
              </>
            )}
          </span>
        </>
      )}
    </>
  )
  const className = `plan-row tier-${tier}`
  return to ? (
    <Link className={className} to={to}>{body}</Link>
  ) : (
    <div className={className}>{body}</div>
  )
}
