import { Navigate } from 'react-router-dom'

/** Legacy route — plan history lives under Plan → Plan history tab. */
export function PlanHistoryPage() {
  return <Navigate to="/plan?tab=history" replace />
}
