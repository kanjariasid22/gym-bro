import { Navigate } from 'react-router-dom'

/** Legacy route — workout history list is gone; land on Plan. */
export function HistoryPage() {
  return <Navigate to="/plan" replace />
}
