import { ReactNode } from 'react'

type BadgeVariant = 'default' | 'blue' | 'red' | 'green' | 'yellow' | 'mute'

interface BadgeProps {
  children: ReactNode
  variant?: BadgeVariant
  className?: string
}

const variantClasses: Record<BadgeVariant, string> = {
  default: 'bg-surface-elevated text-mute',
  blue: 'bg-accent-blue-soft text-accent-blue',
  red: 'bg-accent-red-soft text-accent-red',
  green: 'bg-accent-green-soft text-accent-green',
  yellow: 'bg-accent-yellow-soft text-accent-yellow',
  mute: 'bg-surface-strong text-mute',
}

export default function Badge({ children, variant = 'default', className = '' }: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium tracking-wide ${variantClasses[variant]} ${className}`}
    >
      {children}
    </span>
  )
}
