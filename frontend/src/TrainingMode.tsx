import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { api } from './api'
import { useAuth } from './AuthContext'

interface TrainingModeValue {
  live: boolean
  setLive: (live: boolean) => void
}

const TrainingModeContext = createContext<TrainingModeValue | null>(null)

export function TrainingModeProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const [live, setLiveState] = useState(false)
  const seq = useRef(0)

  const setLive = useCallback((next: boolean) => {
    seq.current += 1
    setLiveState(next)
  }, [])

  useEffect(() => {
    if (!user) {
      seq.current += 1
      setLiveState(false)
      return
    }
    const id = ++seq.current
    void api
      .getActiveSession()
      .then((active) => {
        if (seq.current === id) setLiveState(active?.status === 'active')
      })
      .catch(() => {
        if (seq.current === id) setLiveState(false)
      })
  }, [user])

  const value = useMemo(() => ({ live, setLive }), [live, setLive])
  return <TrainingModeContext.Provider value={value}>{children}</TrainingModeContext.Provider>
}

export function useTrainingMode() {
  const ctx = useContext(TrainingModeContext)
  if (!ctx) throw new Error('useTrainingMode must be used within TrainingModeProvider')
  return ctx
}
