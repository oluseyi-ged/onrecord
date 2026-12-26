import type { ReactNode } from 'react'
import { NavLink } from 'react-router'

/** The same three places on every top-level screen, with that screen's main button if it has one. */
export function Nav({ children }: { children?: ReactNode }) {
  return (
    <div className="bar">
      {children}
      <nav>
        <NavLink to="/" end>Your 2027</NavLink>
        <NavLink to="/friends">Friends</NavLink>
        <NavLink to="/settings">Settings</NavLink>
      </nav>
    </div>
  )
}
