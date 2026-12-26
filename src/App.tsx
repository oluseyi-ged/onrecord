import { BrowserRouter, Navigate, Outlet, Route, Routes } from 'react-router'
import { GroupScreen } from './screens/GroupScreen'
import { GroupSettings } from './screens/GroupSettings'
import { Friends } from './screens/Friends'
import { Home } from './screens/Home'
import { Join } from './screens/Join'
import { NameStep } from './screens/NameStep'
import { DropScreen } from './screens/DropScreen'
import { Letter } from './screens/Letter'
import { LockIn } from './screens/LockIn'
import { NewGroup } from './screens/NewGroup'
import { PlanForm } from './screens/PlanForm'
import { PlanScreen } from './screens/PlanScreen'
import { GoalPage, WindowPage } from './screens/Reached'
import { NewTogether, TogetherScreen } from './screens/Together'
import { Review } from './screens/Review'
import { Settings } from './screens/Settings'
import { SignIn } from './screens/SignIn'
import { UpdateScreen } from './screens/UpdateScreen'
import { useSession } from './session'
import { Deleting } from './screens/Deleting'
import { useOnline } from './screens/useMedia'
import { Wall } from './screens/Wall'
import { ErrorText, Loading } from './ui'

/** Keeps the address while signing in, so people land where they were going. */
function SignedIn() {
  const { user, profile, error } = useSession()
  if (user === null) return <SignIn />
  if (error && !profile) return <main className="screen pad"><ErrorText>{error}</ErrorText></main>
  if (user === undefined || profile === undefined) return <Loading />
  if (profile === null) return <NameStep />
  if (profile.deleting) return <Deleting />
  return <Outlet />
}

export function App() {
  const online = useOnline()
  return (
    <BrowserRouter>
      {!online && <p className="offline" role="status">You’re offline. Showing what was last loaded.</p>}
      <Routes>
        <Route path="/join/:code" element={<Join />} />
        <Route path="/w/:code" element={<WindowPage />} />
        <Route element={<SignedIn />}>
          <Route path="/" element={<Home />} />
          <Route path="/plans/new" element={<PlanForm />} />
          <Route path="/plans/:planId" element={<PlanScreen />} />
          <Route path="/plans/:planId/edit" element={<PlanForm />} />
          <Route path="/plans/:planId/change" element={<PlanForm change />} />
          <Route path="/plans/:planId/update" element={<UpdateScreen />} />
          <Route path="/plans/:planId/drop" element={<DropScreen />} />
          <Route path="/wall" element={<Wall />} />
          <Route path="/review" element={<Review />} />
          <Route path="/letter" element={<Letter />} />
          <Route path="/lock-in" element={<LockIn />} />
          <Route path="/friends" element={<Friends />} />
          <Route path="/goal/:code" element={<GoalPage />} />
          <Route path="/groups/new" element={<NewGroup />} />
          <Route path="/g/:gid" element={<GroupScreen />} />
          <Route path="/g/:gid/settings" element={<GroupSettings />} />
          <Route path="/g/:gid/together/new" element={<NewTogether />} />
          <Route path="/g/:gid/together/:tid" element={<TogetherScreen />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}
