import { BrowserRouter, Navigate, Outlet, Route, Routes } from 'react-router'
import { GroupScreen } from './screens/GroupScreen'
import { GroupSettings } from './screens/GroupSettings'
import { Home } from './screens/Home'
import { Join } from './screens/Join'
import { NameStep } from './screens/NameStep'
import { NewGroup } from './screens/NewGroup'
import { Settings } from './screens/Settings'
import { SignIn } from './screens/SignIn'
import { useSession } from './session'
import { ErrorText, Loading } from './ui'

/** Keeps the address while signing in, so people land where they were going. */
function SignedIn() {
  const { user, profile, error } = useSession()
  if (user === null) return <SignIn />
  if (error && !profile) return <main className="screen pad"><ErrorText>{error}</ErrorText></main>
  if (user === undefined || profile === undefined) return <Loading />
  if (profile === null) return <NameStep />
  return <Outlet />
}

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/join/:code" element={<Join />} />
        <Route element={<SignedIn />}>
          <Route path="/" element={<Home />} />
          <Route path="/groups/new" element={<NewGroup />} />
          <Route path="/g/:gid" element={<GroupScreen />} />
          <Route path="/g/:gid/settings" element={<GroupSettings />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}
