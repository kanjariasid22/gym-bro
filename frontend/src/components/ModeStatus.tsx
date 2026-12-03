import { useTrainingMode } from '../TrainingMode'

export function ModeStatus({ className = '' }: { className?: string }) {
  const { live } = useTrainingMode()
  return (
    <div
      className={`mode-status ${className}`.trim()}
      role="status"
      aria-label={live ? 'Trainer mode' : 'Guide mode'}
    >
      <span className={live ? 'mode-read is-guide' : 'mode-read is-guide is-live'}>Guide</span>
      <span className={live ? 'mode-read is-trainer is-live' : 'mode-read is-trainer'}>
        Trainer
      </span>
    </div>
  )
}
