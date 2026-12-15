import type { ScanBox, ScanMode, ScreenSelection } from '@shared/types'
import { BrowserWindow, desktopCapturer, ipcMain, screen } from 'electron'
import type { AppLogger } from '../logging/Logger'
import type { SettingsStore } from '../settings/SettingsStore'

const OVERLAY_HIDE_DELAY_MS = 150
const CAPTURE_DELAY_MS = 100
const MIN_SELECTION_SIZE = 10

export class ScreenCaptureService {
  private lastSelection: ScreenSelection | null = null

  public constructor(
    private readonly window: BrowserWindow,
    private readonly settingsStore: SettingsStore,
    private readonly logger: AppLogger,
  ) {}

  public async capture(box: ScanBox): Promise<string> {
    if (
      !box ||
      typeof box.left !== 'number' ||
      typeof box.top !== 'number' ||
      typeof box.width !== 'number' ||
      typeof box.height !== 'number'
    ) {
      throw new Error('Invalid capture box.')
    }
    const primaryDisplay = screen.getPrimaryDisplay()
    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: {
        width: Math.max(1920, primaryDisplay.bounds.width * 2),
        height: Math.max(1080, primaryDisplay.bounds.height * 2),
      },
    })
    const image = sources[0]?.thumbnail
    if (!image) throw new Error('No screen source is available.')
    const scaleX = image.getSize().width / primaryDisplay.bounds.width
    const scaleY = image.getSize().height / primaryDisplay.bounds.height
    const cropped = image.crop({
      x: Math.round(box.left * scaleX),
      y: Math.round(box.top * scaleY),
      width: Math.max(1, Math.round(box.width * scaleX)),
      height: Math.max(1, Math.round(box.height * scaleY)),
    })
    return cropped.toDataURL()
  }

  public async select(mode: ScanMode, repeat = false): Promise<string | null> {
    const settings = await this.settingsStore.loadSettings()
    if (repeat && this.lastSelection) {
      const dataUrl = await this.captureRegion(this.lastSelection)
      if (dataUrl) return dataUrl
    }

    const displays = screen.getAllDisplays()
    const targetWindow = this.window
    targetWindow.hide()
    await delay(OVERLAY_HIDE_DELAY_MS)

    return new Promise<string | null>((resolve) => {
      const overlays: BrowserWindow[] = []
      let settled = false

      const restoreWindow = (): void => {
        if (targetWindow.isDestroyed()) return
        targetWindow.show()
        targetWindow.focus()
      }

      const teardown = (): void => {
        ipcMain.removeListener('screen:selection', handleResult)
        for (const overlay of overlays) {
          if (!overlay.isDestroyed()) overlay.close()
        }
        overlays.length = 0
      }

      const finish = (value: string | null): void => {
        if (settled) return
        settled = true
        teardown()
        restoreWindow()
        resolve(value)
      }

      const completeSelection = async (payload: ScreenSelection): Promise<void> => {
        if (settled) return
        this.lastSelection = payload
        settled = true
        teardown()
        await delay(CAPTURE_DELAY_MS)
        const dataUrl = await this.captureRegion(payload)
        restoreWindow()
        resolve(dataUrl)
      }

      const handleResult = (_event: Electron.IpcMainEvent, result: unknown): void => {
        if (settled) return
        const payload = result as ScreenSelection | null
        if (
          !payload ||
          typeof payload.left !== 'number' ||
          typeof payload.top !== 'number' ||
          typeof payload.width !== 'number' ||
          typeof payload.height !== 'number'
        ) {
          finish(null)
          return
        }
        void completeSelection(payload)
      }

      ipcMain.on('screen:selection', handleResult)

      const previousSelection = this.lastSelection ? JSON.stringify(this.lastSelection) : 'null'
      const borderColor = mode === 'image' ? '#d6a84f' : '#16a085'
      const fillColor = mode === 'image' ? 'rgba(214,168,79,0.15)' : 'rgba(22,160,133,0.12)'
      const contentProtection = settings.contentProtection

      for (let index = 0; index < displays.length; index++) {
        const display = displays[index] ?? screen.getPrimaryDisplay()
        const overlay = new BrowserWindow({
          x: display.bounds.x,
          y: display.bounds.y,
          width: display.bounds.width,
          height: display.bounds.height,
          frame: false,
          transparent: true,
          alwaysOnTop: true,
          skipTaskbar: true,
          resizable: false,
          movable: false,
          focusable: true,
          acceptFirstMouse: true,
          webPreferences: {
            sandbox: false,
            nodeIntegration: true,
            contextIsolation: false,
          },
        })
        overlays.push(overlay)
        if (contentProtection) overlay.setContentProtection(true)

        overlay.webContents.on('before-input-event', (_event, input) => {
          if (settled || input.type !== 'keyDown') return
          const isEscape = input.key === 'Escape'
          const isEnter =
            input.key === 'Enter' ||
            input.key === 'Return' ||
            input.code === 'Enter' ||
            input.code === 'NumpadEnter'
          if (isEscape) {
            finish(null)
            return
          }
          if (isEnter && this.lastSelection) {
            void completeSelection(this.lastSelection)
          }
        })

        const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
        *{margin:0;padding:0;box-sizing:border-box}
        html,body{width:100vw;height:100vh;user-select:none;overflow:hidden;cursor:none;background:transparent}
        #sel{position:fixed;border:2px dashed ${borderColor};background:${fillColor};display:none;pointer-events:none;border-radius:4px}
        #lbl{position:fixed;top:18px;left:50%;transform:translateX(-50%);padding:8px 14px;border-radius:8px;background:rgba(15,23,42,0.9);color:#fff;font:14px/1.3 system-ui;pointer-events:none;white-space:nowrap}
        #dim{position:fixed;inset:0;background:rgba(15,23,42,0.18);pointer-events:none}
        #cur{position:fixed;width:18px;height:18px;margin:-9px 0 0 -9px;border:2px solid #fff;border-radius:50%;box-shadow:0 0 0 2px rgba(0,0,0,.65),0 0 8px rgba(0,0,0,.5);pointer-events:none;z-index:9999;display:none}
        #cur::after{content:'';position:absolute;left:50%;top:50%;width:3px;height:3px;margin:-1.5px 0 0 -1.5px;border-radius:50%;background:#fff;box-shadow:0 0 0 1.5px rgba(0,0,0,.65)}
      </style></head><body>
        <div id="dim"></div><div id="lbl">Drag to select — Esc cancels</div><div id="sel"></div><div id="cur"></div>
        <script>
          const { ipcRenderer } = require('electron')
          const sel = document.getElementById('sel')
          const lbl = document.getElementById('lbl')
          const cur = document.getElementById('cur')
          var prevSel = ${previousSelection}
          var displayIndex = ${index}
          var sx=0, sy=0, selecting=false

          if (prevSel && prevSel.displayIndex === displayIndex) {
            sel.style.left = prevSel.left + 'px'
            sel.style.top = prevSel.top + 'px'
            sel.style.width = prevSel.width + 'px'
            sel.style.height = prevSel.height + 'px'
            sel.style.display = 'block'
            lbl.textContent = 'Enter to confirm — drag to re-select — Esc cancels'
          }

          document.addEventListener('keydown', function(e) {
            if (e.key === 'Escape' || e.keyCode === 27) {
              e.preventDefault()
              ipcRenderer.send('screen:selection', null)
              return
            }
            var isEnter = e.key === 'Enter' || e.key === 'Return' || e.code === 'Enter' || e.code === 'NumpadEnter' || e.keyCode === 13
            if (isEnter && prevSel) {
              e.preventDefault()
              ipcRenderer.send('screen:selection', prevSel)
            }
          })

          document.addEventListener('mousedown', function(e) {
            sx=e.clientX; sy=e.clientY; selecting=true
            sel.style.borderStyle = 'solid'
            sel.style.display='block'
            lbl.textContent = 'Drag to select — Esc cancels'
          })
          document.addEventListener('mousemove', function(e) {
            cur.style.display='block';cur.style.left=e.clientX+'px';cur.style.top=e.clientY+'px'
            if (!selecting) return
            var l=Math.min(sx,e.clientX), t=Math.min(sy,e.clientY)
            sel.style.left=l+'px'; sel.style.top=t+'px'
            sel.style.width=Math.abs(e.clientX-sx)+'px'; sel.style.height=Math.abs(e.clientY-sy)+'px'
          })
          document.addEventListener('mouseup', function(e) {
            if (!selecting) return; selecting=false
            var l=Math.min(sx,e.clientX), t=Math.min(sy,e.clientY)
            var w=Math.abs(e.clientX-sx), h=Math.abs(e.clientY-sy)
            if (w<${MIN_SELECTION_SIZE} || h<${MIN_SELECTION_SIZE}) return
            ipcRenderer.send('screen:selection', { displayIndex: displayIndex, left:l, top:t, width:w, height:h })
          })
          document.body.setAttribute('tabindex', '0')
          document.body.focus()
        </script>
      </body></html>`

        void overlay.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`)
        overlay.once('ready-to-show', () => {
          overlay.show()
          overlay.focus()
          overlay.webContents.focus()
        })
        overlay.webContents.once('did-finish-load', () => {
          if (!overlay.isDestroyed()) {
            overlay.focus()
            overlay.webContents.focus()
          }
        })
        overlay.on('closed', () => {
          if (!settled) finish(null)
        })
      }

      if (overlays.length === 0) {
        this.logger.warn('ScreenCapture', 'No displays were available for screen selection.')
        finish(null)
      }
    })
  }

  private async captureRegion(payload: ScreenSelection): Promise<string | null> {
    try {
      const displays = screen.getAllDisplays()
      const primary = screen.getPrimaryDisplay()
      const targetDisplay = displays[payload.displayIndex] ?? primary
      const sources = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: {
          width: Math.max(1920, targetDisplay.bounds.width * 2),
          height: Math.max(1080, targetDisplay.bounds.height * 2),
        },
      })
      const source =
        sources.find((candidate) => candidate.display_id === String(targetDisplay.id)) ??
        sources[payload.displayIndex] ??
        sources[0]
      if (!source?.thumbnail) return null
      const image = source.thumbnail
      const scaleX = image.getSize().width / targetDisplay.bounds.width
      const scaleY = image.getSize().height / targetDisplay.bounds.height
      const cropped = image.crop({
        x: Math.round(payload.left * scaleX),
        y: Math.round(payload.top * scaleY),
        width: Math.max(1, Math.round(payload.width * scaleX)),
        height: Math.max(1, Math.round(payload.height * scaleY)),
      })
      return cropped.toDataURL()
    } catch (error) {
      this.logger.warn('ScreenCapture', 'Screen region could not be captured.', error)
      return null
    }
  }
}

const delay = (milliseconds: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, milliseconds))
