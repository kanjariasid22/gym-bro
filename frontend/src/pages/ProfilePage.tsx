import { useEffect, useState } from 'react'
import { api, type Unit } from '../api'
import { useAuth } from '../AuthContext'
import { AppNav } from '../components/AppNav'

export function ProfilePage() {
  const { user, setUser, logout } = useAuth()
  const [unit, setUnit] = useState<Unit>(user?.unit_preference ?? 'kg')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    if (user?.unit_preference) setUnit(user.unit_preference)
  }, [user?.unit_preference])

  async function onUnitChange(next: Unit) {
    setUnit(next)
    setBusy(true)
    setError(null)
    setSaved(false)
    try {
      const updated = await api.patchMe({ unit_preference: next })
      setUser(updated)
      setSaved(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update unit')
      setUnit(user?.unit_preference ?? 'kg')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="shell">
      <AppNav />
      <main className="history plan-page">
        <div className="plan-header">
          <h1>Profile</h1>
        </div>
        {error && <p className="error">{error}</p>}
        {!user ? (
          <p className="muted">Loading…</p>
        ) : (
          <div className="profile-card">
            <label>
              Email
              <input type="email" value={user.email} disabled readOnly />
            </label>
            <label>
              Unit preference
              <select
                value={unit}
                disabled={busy}
                onChange={(e) => void onUnitChange(e.target.value as Unit)}
              >
                <option value="kg">kg</option>
                <option value="lbs">lbs</option>
              </select>
            </label>
            {saved && <p className="muted">Unit saved.</p>}
            <button type="button" className="secondary" onClick={() => void logout()}>
              Log out
            </button>
          </div>
        )}
      </main>
    </div>
  )
}
