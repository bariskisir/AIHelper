import { useAppSelector } from '@renderer/state/useAppStore'
import styles from './Workspace.module.css'
import { ScanWorkspace } from './ScanWorkspace'
import { SessionsSidebar } from './SessionsSidebar'

export const WorkspacePage = (): React.JSX.Element => {
  const sidebarOpen = useAppSelector((state) => state.sessionsSidebarOpen)

  return (
    <main className={styles.page}>
      {sidebarOpen && <SessionsSidebar />}
      <div className={styles.main}>
        <ScanWorkspace />
      </div>
    </main>
  )
}
