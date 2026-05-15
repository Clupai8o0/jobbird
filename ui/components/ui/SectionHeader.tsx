import { ReactNode } from 'react'

interface SectionHeaderProps {
  children: ReactNode
  className?: string
}

export default function SectionHeader({ children, className = '' }: SectionHeaderProps) {
  return (
    <h2 className={`text-xs text-mute uppercase tracking-widest font-semibold mb-3 ${className}`}>
      {children}
    </h2>
  )
}
