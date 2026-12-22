import { motion } from 'framer-motion'
type IconType = React.ComponentType<{ className?: string; strokeWidth?: number }>

interface EmptyStateProps {
  icon: IconType
  title: string
  description: string
  action?: { label: string; onClick: () => void; icon?: IconType }
  secondaryAction?: { label: string; onClick: () => void }
  compact?: boolean
}

export function EmptyState({ icon: Icon, title, description, action, secondaryAction, compact }: EmptyStateProps): React.JSX.Element {
  return (
    <div className={`flex flex-col items-center justify-center text-center ${compact ? 'py-8' : 'py-16'}`}>
      <motion.div
        initial={{ opacity: 0, scale: 0.8, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ type: 'spring', damping: 18, stiffness: 200 }}
        className="relative mb-5"
      >
        <div className="absolute inset-0 rounded-3xl bg-[radial-gradient(circle,var(--accent-glow),transparent_70%)] blur-xl opacity-60" />
        <motion.div
          animate={{ y: [0, -6, 0] }}
          transition={{ duration: 3.6, repeat: Infinity, ease: 'easeInOut' }}
          className="relative flex h-20 w-20 items-center justify-center rounded-3xl border border-white/10 bg-gradient-to-br from-white/10 to-white/[0.02]"
        >
          <Icon className="h-8 w-8 text-white/80" strokeWidth={1.5} />
        </motion.div>
      </motion.div>
      <motion.h3
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.08 }}
        className="font-display text-lg font-semibold text-white"
      >
        {title}
      </motion.h3>
      <motion.p
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.14 }}
        className="mt-1.5 max-w-md text-sm leading-relaxed text-white/50"
      >
        {description}
      </motion.p>
      {(action || secondaryAction) && (
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 }} className="mt-5 flex items-center gap-3">
          {action && (
            <button className="btn-primary" onClick={action.onClick}>
              {action.icon && <action.icon className="h-4 w-4" />}
              {action.label}
            </button>
          )}
          {secondaryAction && (
            <button className="btn-ghost" onClick={secondaryAction.onClick}>
              {secondaryAction.label}
            </button>
          )}
        </motion.div>
      )}
    </div>
  )
}
