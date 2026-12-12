/**
 * Renders the reusable settings shell and delegates each category to an isolated section.
 */

import { useSettingsActions } from '@renderer/hooks/useSettingsActions'
import { useAppDispatch, useAppSelector } from '@renderer/store'
import { type SettingsSection, setSettingsSection } from '@renderer/store/appSlice'
import { Tooltip } from 'antd'
import {
  Cpu,
  Activity,
  Info,
  Inbox,
  Monitor,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  ScrollText,
  Settings2,
  Sliders,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import styles from './SettingsPage.module.scss'
import AboutSettingsSection from './sections/AboutSettingsSection'
import GeneralSettingsSection from './sections/GeneralSettingsSection'
import DisplaySettingsSection from './sections/DisplaySettingsSection'
import LoggingSettingsSection from './sections/LoggingSettingsSection'
import ProviderSettingsSection from './sections/ProviderSettingsSection'
import SystemPromptsSettingsSection from './sections/SystemPromptsSettingsSection'
import TelemetrySettingsSection from './sections/TelemetrySettingsSection'
import TraySettingsSection from './sections/TraySettingsSection'
import UpdatesSettingsSection from './sections/UpdatesSettingsSection'

/** Renders category navigation and the selected settings section. */
const SettingsPage = (): React.JSX.Element => {
  const dispatch = useAppDispatch()
  const section = useAppSelector((state) => state.app.settingsSection)
  const settings = useAppSelector((state) => state.app.settings)
  const { saveSettings } = useSettingsActions()
  const { t } = useTranslation()
  const menuCollapsed = settings.settingsMenuCollapsed
  const menuToggleLabel = t(menuCollapsed ? 'settings.expandMenu' : 'settings.collapseMenu')
  const menu: Array<{
    key: SettingsSection
    label: string
    icon: React.JSX.Element
  }> = [
    {
      key: 'general',
      label: t('settings.general'),
      icon: <Settings2 size={17} />,
    },
    { key: 'display', label: t('settings.display'), icon: <Monitor size={17} /> },
    { key: 'tray', label: t('settings.tray'), icon: <Inbox size={17} /> },
    { key: 'provider', label: t('settings.provider'), icon: <Cpu size={17} /> },
    {
      key: 'prompts',
      label: t('settings.prompts'),
      icon: <Sliders size={17} />,
    },
    {
      key: 'updates',
      label: t('settings.updates'),
      icon: <RefreshCw size={17} />,
    },
    {
      key: 'telemetry',
      label: t('settings.telemetry'),
      icon: <Activity size={17} />,
    },
    {
      key: 'logging',
      label: t('settings.logging'),
      icon: <ScrollText size={17} />,
    },
    { key: 'about', label: t('settings.about'), icon: <Info size={17} /> },
  ]

  /** Resolves the active category component without keeping inactive forms mounted. */
  const renderSection = (): React.JSX.Element => {
    if (section === 'display') return <DisplaySettingsSection />
    if (section === 'tray') return <TraySettingsSection />
    if (section === 'provider') return <ProviderSettingsSection />
    if (section === 'prompts') return <SystemPromptsSettingsSection />
    if (section === 'updates') return <UpdatesSettingsSection />
    if (section === 'telemetry') return <TelemetrySettingsSection />
    if (section === 'logging') return <LoggingSettingsSection />
    if (section === 'about') return <AboutSettingsSection />
    return <GeneralSettingsSection />
  }

  /** Persists the collapsed state of the settings category menu. */
  const toggleMenu = (): void => {
    void saveSettings({ settingsMenuCollapsed: !menuCollapsed })
  }

  return (
    <main className={styles.shell}>
      <aside className={`${styles.menu} ${menuCollapsed ? styles.menuCollapsed : ''}`}>
        <div className={styles.menuHeader}>
          {!menuCollapsed && <div className={styles.menuTitle}>{t('settings.title')}</div>}
          <Tooltip title={menuToggleLabel} placement="right">
            <button
              type="button"
              className={styles.menuToggle}
              aria-label={menuToggleLabel}
              onClick={toggleMenu}
            >
              {menuCollapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
            </button>
          </Tooltip>
        </div>
        {menu.map((item) => (
          <Tooltip key={item.key} title={menuCollapsed ? item.label : undefined} placement="right">
            <button
              type="button"
              className={`${styles.menuItem} ${section === item.key ? styles.active : ''}`}
              aria-label={item.label}
              onClick={() => dispatch(setSettingsSection(item.key))}
            >
              <span className={styles.menuIcon}>{item.icon}</span>
              <span className={styles.menuLabel}>{item.label}</span>
            </button>
          </Tooltip>
        ))}
      </aside>
      {renderSection()}
    </main>
  )
}

export default SettingsPage
