import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { api, type ChatMessage, type SetLog, type WorkoutSession } from '../api'
import { useAuth } from '../AuthContext'
import { AppNav } from '../components/AppNav'
import { ModeStatus } from '../components/ModeStatus'
import { useTrainingMode } from '../TrainingMode'
import { localDateIso } from '../planCalendar'

const SWIPE_THRESHOLD_PX = 60 // phone pane switch threshold
const CHAT_PAGE_SIZE = 30

function ArrowUp() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path
        d="M8 12.5V3.5M8 3.5L3.5 8M8 3.5L12.5 8"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function ArrowDown() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path
        d="M8 3.5V12.5M8 12.5L3.5 8M8 12.5L12.5 8"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function isAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === 'AbortError') ||
    (err instanceof Error && err.name === 'AbortError')
  )
}

export function ChatPage() {
  const { user } = useAuth()
  const { setLive } = useTrainingMode()
  const [session, setSession] = useState<WorkoutSession | null>(null)
  const [sets, setSets] = useState<SetLog[]>([])
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [draft, setDraft] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [chatPending, setChatPending] = useState(false)
  const [loadingEarlier, setLoadingEarlier] = useState(false)
  const [canLoadEarlier, setCanLoadEarlier] = useState(false)
  // Phone-only: chat vs workout-tracking panes (desktop shows both)
  const [mobilePane, setMobilePane] = useState<'chat' | 'tracking'>('chat')
  const bottomRef = useRef<HTMLDivElement | null>(null)
  const logRef = useRef<HTMLDivElement | null>(null)
  const [awayFromLatest, setAwayFromLatest] = useState(false)
  const [atTop, setAtTop] = useState(true)
  // 'bottom' sticks to the newest message. 'earlier' keeps the viewport and
  // steps it upward. Cleared to 'idle' inside the layout effect so a second
  // pass cannot fall through and jump to the latest message.
  const scrollIntent = useRef<'idle' | 'bottom' | 'earlier'>('bottom')
  const earlierAnchor = useRef<{ height: number; top: number } | null>(null)
  const loadingEarlierRef = useRef(false)
  const chatAbortRef = useRef<AbortController | null>(null)
  const swipeStartX = useRef<number | null>(null)

  const [rawName, setRawName] = useState('')
  const [weight, setWeight] = useState('')
  const [reps, setReps] = useState('')
  const [notes, setNotes] = useState('')

  const mode = session?.status === 'active' ? 'trainer' : 'guide'

  function isPhoneViewport() {
    return window.matchMedia('(max-width: 900px)').matches
  }

  function onSwipePointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (!isPhoneViewport()) return
    swipeStartX.current = e.clientX
  }

  function onSwipePointerUp(e: ReactPointerEvent<HTMLDivElement>) {
    if (!isPhoneViewport() || swipeStartX.current == null) return
    const dx = e.clientX - swipeStartX.current
    swipeStartX.current = null
    if (dx <= -SWIPE_THRESHOLD_PX) setMobilePane('tracking')
    else if (dx >= SWIPE_THRESHOLD_PX) setMobilePane('chat')
  }

  useEffect(() => {
    setLive(mode === 'trainer')
  }, [mode, setLive])

  const refreshSession = useCallback(async () => {
    const active = await api.getActiveSession()
    setSession(active)
    if (active) {
      const detail = await api.getSession(active.id)
      setSets(detail.set_logs)
    } else {
      setSets([])
    }
  }, [])

  const loadMessages = useCallback(async () => {
    const rows = await api.getChatMessages(undefined, CHAT_PAGE_SIZE)
    scrollIntent.current = 'bottom'
    setCanLoadEarlier(rows.length >= CHAT_PAGE_SIZE)
    setMessages(rows)
  }, [])

  useEffect(() => {
    void (async () => {
      try {
        await Promise.all([refreshSession(), loadMessages()])
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load')
      }
    })()
  }, [refreshSession, loadMessages])

  function noteLogPosition(el: HTMLDivElement, top: number) {
    const distance = el.scrollHeight - top - el.clientHeight
    const away = distance > 160
    const topLocked = top < 8
    setAwayFromLatest((prev) => (prev === away ? prev : away))
    setAtTop((prev) => (prev === topLocked ? prev : topLocked))
  }

  useLayoutEffect(() => {
    const el = logRef.current
    if (!el) return
    const intent = scrollIntent.current
    if (intent === 'earlier' && earlierAnchor.current) {
      const { height, top } = earlierAnchor.current
      const delta = el.scrollHeight - height
      const next = Math.max(0, top + delta - el.clientHeight * 0.85)
      earlierAnchor.current = null
      scrollIntent.current = 'idle'
      // Assign scrollTop directly. A smooth scrollTo after this is ignored
      // on later clicks, which left the view parked on the previous messages.
      el.scrollTop = next
      noteLogPosition(el, next)
      return
    }
    if (intent === 'bottom') {
      scrollIntent.current = 'idle'
      el.scrollTop = el.scrollHeight
      noteLogPosition(el, el.scrollTop)
    }
  }, [messages])

  function onLogScroll() {
    const el = logRef.current
    if (!el) return
    noteLogPosition(el, el.scrollTop)
  }

  function jumpToLatest() {
    const el = logRef.current
    if (!el) return
    el.scrollTop = el.scrollHeight
    noteLogPosition(el, el.scrollTop)
  }

  function stepLogUp() {
    const el = logRef.current
    if (!el) return
    const next = Math.max(0, el.scrollTop - el.clientHeight * 0.85)
    el.scrollTop = next
    noteLogPosition(el, next)
  }

  async function loadEarlier() {
    const el = logRef.current
    if (!el || !messages.length || loadingEarlierRef.current) return
    if (!canLoadEarlier) {
      stepLogUp()
      return
    }
    loadingEarlierRef.current = true
    setLoadingEarlier(true)
    setError(null)
    try {
      const earlier = await api.getChatMessages(messages[0].id, CHAT_PAGE_SIZE)
      if (earlier.length < CHAT_PAGE_SIZE) setCanLoadEarlier(false)
      const seen = new Set(messages.map((m) => m.id))
      const fresh = earlier.filter((m) => !seen.has(m.id))
      if (fresh.length === 0) {
        setCanLoadEarlier(false)
        stepLogUp()
        return
      }
      earlierAnchor.current = { height: el.scrollHeight, top: el.scrollTop }
      scrollIntent.current = 'earlier'
      setMessages((prev) => [...fresh, ...prev])
    } catch (err) {
      scrollIntent.current = 'idle'
      earlierAnchor.current = null
      setError(err instanceof Error ? err.message : 'Load earlier failed')
    } finally {
      loadingEarlierRef.current = false
      setLoadingEarlier(false)
    }
  }

  function applyHints(hints: {
    active_session?: { id: number; status: string; started_at?: string } | null
    sets?: Array<{
      id: number
      canonical_name: string
      set_index: number
      weight: number
      unit: string
      reps: number
    }>
  }) {
    if (hints.active_session) {
      setSession({
        id: hints.active_session.id,
        status: hints.active_session.status as WorkoutSession['status'],
        started_at: hints.active_session.started_at ?? new Date().toISOString(),
        ended_at: null,
        summary: null,
      })
    } else {
      setSession(null)
    }
    if (hints.sets) {
      setSets(
        hints.sets.map((s) => ({
          id: s.id,
          session_id: hints.active_session?.id ?? 0,
          raw_name: s.canonical_name,
          canonical_name: s.canonical_name,
          normalized_key: s.canonical_name.toLowerCase(),
          set_index: s.set_index,
          weight: s.weight,
          unit: s.unit as SetLog['unit'],
          reps: s.reps,
          notes: null,
          created_at: '',
          updated_at: '',
        })),
      )
    }
  }

  function stopChat() {
    chatAbortRef.current?.abort()
  }

  function onComposeKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    // Enter sends; Ctrl/Cmd+Enter inserts a newline.
    if (e.key !== 'Enter') return
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault()
      const el = e.currentTarget
      const start = el.selectionStart
      const end = el.selectionEnd
      const next = `${draft.slice(0, start)}\n${draft.slice(end)}`
      setDraft(next)
      requestAnimationFrame(() => {
        el.selectionStart = el.selectionEnd = start + 1
      })
      return
    }
    if (e.shiftKey) return
    e.preventDefault()
    if (!chatPending && draft.trim()) {
      void sendChat()
    }
  }

  async function sendChat(e?: FormEvent) {
    e?.preventDefault()
    const text = draft.trim()
    if (!text || chatPending) return

    const ac = new AbortController()
    chatAbortRef.current = ac
    setChatPending(true)
    setBusy(true)
    setError(null)
    setDraft('')
    const optimistic: ChatMessage = {
      id: -Date.now(),
      role: 'user',
      content: text,
      mode: null,
      created_at: new Date().toISOString(),
    }
    scrollIntent.current = 'bottom'
    setMessages((prev) => [...prev, optimistic])
    try {
      const res = await api.postChat(text, { signal: ac.signal })
      applyHints(res.ui_hints || {})
      await loadMessages()
      await refreshSession()
    } catch (err) {
      scrollIntent.current = 'bottom'
      setMessages((prev) => prev.filter((m) => m.id !== optimistic.id))
      setDraft(text)
      if (!isAbortError(err)) {
        setError(err instanceof Error ? err.message : 'Chat failed')
      }
    } finally {
      if (chatAbortRef.current === ac) chatAbortRef.current = null
      setChatPending(false)
      setBusy(false)
    }
  }

  async function startWorkout() {
    setBusy(true)
    setError(null)
    try {
      const s = await api.startSession()
      setSession(s)
      setSets([])
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Start failed')
    } finally {
      setBusy(false)
    }
  }

  async function endWorkout() {
    if (!session) return
    setBusy(true)
    setError(null)
    try {
      const res = await api.completeSession(session.id)
      setSession(null)
      setSets([])
      await loadMessages()
      if (res.handoff?.reply) {
        // messages already persisted server-side
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'End failed')
    } finally {
      setBusy(false)
    }
  }

  async function cancelWorkout() {
    if (!session) return
    setBusy(true)
    setError(null)
    try {
      await api.cancelSession(session.id)
      setSession(null)
      setSets([])
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cancel failed')
    } finally {
      setBusy(false)
    }
  }

  async function addSet(e: FormEvent) {
    e.preventDefault()
    if (!session) return
    setBusy(true)
    setError(null)
    try {
      const row = await api.createSet(session.id, {
        raw_name: rawName,
        weight: Number(weight),
        unit: user?.unit_preference ?? 'kg',
        reps: Number(reps),
        notes: notes || undefined,
      })
      setSets((prev) => [...prev, row])
      setRawName('')
      setWeight('')
      setReps('')
      setNotes('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Log set failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="shell">
      <AppNav />

      <div className="stage">
        {error && <p className="error banner">{error}</p>}

        <div
          className={`main-grid mobile-pane-${mobilePane}`}
          onPointerDown={onSwipePointerDown}
          onPointerUp={onSwipePointerUp}
        >
          <section className="chat-panel">
            <p className="muted swipe-hint">Swipe left for workout tracking</p>
            <div className="chat-log-wrap">
            <ModeStatus className="mode-status-desktop" />
            <button
              type="button"
              className="chat-jump chat-jump-earlier"
              disabled={loadingEarlier || messages.length === 0 || (atTop && !canLoadEarlier)}
              aria-label={loadingEarlier ? 'Loading earlier messages' : 'Load earlier'}
              onClick={() => void loadEarlier()}
            >
              <ArrowUp />
            </button>
            {awayFromLatest && (
              <button
                type="button"
                className="chat-jump chat-jump-latest"
                aria-label="Latest message"
                onClick={jumpToLatest}
              >
                <ArrowDown />
              </button>
            )}
            <div className="chat-log" ref={logRef} onScroll={onLogScroll}>
              <div className="chat-spacer" />
              {messages.length === 0 && (
                <p className="muted chat-empty">
                  Say hi to Guide — share goals and a plan end date, or paste an existing plan.
                </p>
              )}
              {messages.map((m) => (
                <div key={m.id} className={`bubble ${m.role}`}>
                  {m.role === 'assistant' && m.mode && (
                    <span className={`mode-badge ${m.mode}`}>{m.mode}</span>
                  )}
                  <p>{m.content}</p>
                </div>
              ))}
              <div ref={bottomRef} />
            </div>
            </div>
            <form className="chat-compose" onSubmit={(e) => void sendChat(e)}>
              <textarea
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={onComposeKeyDown}
                rows={1}
                placeholder={
                  mode === 'trainer'
                    ? 'e.g. lat pd 3x10 @ 50kg'
                    : 'Talk to Guide about your plan…'
                }
                disabled={chatPending}
                aria-label="Message"
              />
              {chatPending ? (
                <button type="button" className="secondary" onClick={stopChat}>
                  Stop
                </button>
              ) : (
                <button type="submit" disabled={busy || !draft.trim()}>
                  Send
                </button>
              )}
            </form>
          </section>

          <aside className="workout-tracking">
            <p className="muted swipe-hint">Swipe right for chat</p>
            <div className="strip-head">
              <h2>Workout tracking</h2>
              <div className="session-controls">
                {session?.status === 'active' ? (
                  <>
                    <button type="button" disabled={busy} onClick={() => void endWorkout()}>
                      End workout
                    </button>
                    <button
                      type="button"
                      className="secondary"
                      disabled={busy}
                      onClick={() => void cancelWorkout()}
                    >
                      Cancel session
                    </button>
                  </>
                ) : (
                  <button type="button" disabled={busy} onClick={() => void startWorkout()}>
                    Start workout
                  </button>
                )}
              </div>
            </div>
            {session?.status === 'active' ? (
              <>
                <p className="muted">
                  {localDateIso(new Date(session.started_at))}
                  {session.started_at
                    ? ` · ${new Date(session.started_at).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}`
                    : ''}
                </p>
                <ul className="set-list">
                  {sets.length === 0 && <li className="muted">No sets yet</li>}
                  {sets.map((s) => (
                    <li key={s.id}>
                      <strong>{s.canonical_name}</strong> · set {s.set_index}: {s.weight}
                      {s.unit} × {s.reps}
                      {s.notes ? ` — ${s.notes}` : ''}
                    </li>
                  ))}
                </ul>
                <form className="set-form" onSubmit={addSet}>
                  <h3>Log a set (manual)</h3>
                  <input
                    placeholder="Exercise (e.g. lat pd)"
                    value={rawName}
                    onChange={(e) => setRawName(e.target.value)}
                    required
                  />
                  <div className="row">
                    <input
                      type="number"
                      step="any"
                      placeholder="Weight"
                      value={weight}
                      onChange={(e) => setWeight(e.target.value)}
                      required
                    />
                    <input
                      type="number"
                      placeholder="Reps"
                      value={reps}
                      onChange={(e) => setReps(e.target.value)}
                      required
                    />
                  </div>
                  <input
                    placeholder="Notes (optional)"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                  />
                  <button type="submit" disabled={busy}>
                    Add set
                  </button>
                </form>
              </>
            ) : (
              <p className="muted">Start a workout to see live sets here.</p>
            )}
          </aside>
        </div>
      </div>
    </div>
  )
}
