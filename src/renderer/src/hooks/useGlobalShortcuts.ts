import { useEffect, useRef } from 'react'
import { useScanCommands } from './useScanCommands'

export const useGlobalShortcuts = (): void => {
  const commands = useScanCommands()
  const commandsRef = useRef(commands)

  useEffect(() => {
    commandsRef.current = commands
  }, [commands])

  useEffect(
    () =>
      window.app.onShortcut((action) => {
        const current = commandsRef.current
        if (action === 'scan-text') void current.scanText()
        if (action === 'scan-image') void current.scanImage()
        if (action === 'repeat-text') void current.scanText(true)
        if (action === 'repeat-image') void current.scanImage(true)
      }),
    [],
  )
}
