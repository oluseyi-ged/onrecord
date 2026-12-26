import { Link } from 'react-router'

export const NotInGroup = () => (
  <main className="screen pad">
    <h1 className="display">You’re not in this group.</h1>
    <Link className="btn" to="/friends">
      Friends
    </Link>
  </main>
)
