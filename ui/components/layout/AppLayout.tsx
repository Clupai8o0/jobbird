import Sidebar from './Sidebar'
import { SIDEBAR_WIDTH } from '@/lib/constants'

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen bg-canvas">
      <Sidebar />
      <main
        style={{ marginLeft: SIDEBAR_WIDTH }}
        className="flex-1 min-h-screen overflow-y-auto"
      >
        {children}
      </main>
    </div>
  )
}
