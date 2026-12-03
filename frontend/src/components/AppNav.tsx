import { NavLink } from 'react-router-dom'
import { useAuth } from '../AuthContext'
import { ModeStatus } from './ModeStatus'

function linkClass({ isActive }: { isActive: boolean }) {
  return isActive ? 'nav-link active' : 'nav-link'
}

function PrimaryLinks() {
  return (
    <>
      <NavLink to="/" end className={linkClass}>
        Chat
      </NavLink>
      <NavLink to="/plan" className={linkClass}>
        Plan
      </NavLink>
      <NavLink to="/profile" className={linkClass}>
        Profile
      </NavLink>
    </>
  )
}

export function AppNav() {
  const { logout } = useAuth()
  return (
    <>
      <header className="rail">
        <div className="brand-lockup">
          <span className="brand-mark" aria-hidden="true">
            GB
          </span>
          <span className="brand">GymBro</span>
          <ModeStatus className="mode-status-phone" />
        </div>
        <nav className="rail-nav" aria-label="Primary">
          <PrimaryLinks />
        </nav>
        <div className="rail-foot">
          <button type="button" className="linkish rail-logout" onClick={() => void logout()}>
            Log out
          </button>
        </div>
      </header>
      {/* Phone-only primary nav; desktop uses .rail-nav */}
      <nav className="bottom-nav" aria-label="Primary">
        <PrimaryLinks />
      </nav>
    </>
  )
}
