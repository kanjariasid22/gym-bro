import { NavLink } from 'react-router-dom'
import { useAuth } from '../AuthContext'
import { useTrainingMode } from '../TrainingMode'

function linkClass({ isActive }: { isActive: boolean }) {
  return isActive ? 'nav-link active' : 'nav-link'
}

export function AppNav() {
  const { logout } = useAuth()
  const { live } = useTrainingMode()
  return (
    <header className="rail">
      <div className="brand-lockup">
        <span className="brand-mark" aria-hidden="true">
          GB
        </span>
        <span className="brand">GymBro</span>
      </div>
      <nav className="rail-nav">
        <NavLink to="/" end className={linkClass}>
          Chat
        </NavLink>
        <NavLink to="/plan" className={linkClass}>
          Plan
        </NavLink>
        <NavLink to="/history" className={linkClass}>
          History
        </NavLink>
      </nav>
      <div className="rail-foot">
        <div
          className="mode-toggle"
          role="status"
          aria-label={live ? 'Trainer mode' : 'Guide mode'}
        >
          <span aria-hidden="true" className={live ? undefined : 'is-on'}>
            Guide
          </span>
          <span aria-hidden="true" className={live ? 'is-on' : undefined}>
            Trainer
          </span>
        </div>
        <button type="button" className="linkish rail-logout" onClick={() => void logout()}>
          Log out
        </button>
      </div>
    </header>
  )
}
