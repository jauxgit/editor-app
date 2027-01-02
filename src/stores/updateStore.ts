import { create } from 'zustand'
import {
  APP_VERSION,
  fetchLatestRelease,
  pickInstallerAsset,
  type ReleaseAsset,
} from '../lib/update'

export type UpdateStatus =
  | 'idle'
  | 'checking'
  | 'latest'
  | 'available'
  | 'downloading'
  | 'ready'
  | 'error'

interface UpdateState {
  status: UpdateStatus
  currentVersion: string
  latestVersion: string
  progress: number
  assets: ReleaseAsset[]
  releaseName: string
  releaseNotes: string
  publishedAt: string | null
  releaseUrl: string
  filePath: string | null
  error: string | null
  /** When true, bottom-right update toast is visible */
  showPrompt: boolean
  /** When true, the release notes modal is visible */
  showNotesModal: boolean
  /** Version whose release notes modal was dismissed in this session */
  dismissedModalVersion: string | null
  /** Whether a download progress listener is already attached */
  _listening: boolean

  checkForUpdates: (opts?: { silent?: boolean }) => Promise<void>
  startDownload: () => Promise<void>
  installAndRestart: () => Promise<void>
  dismissPrompt: () => void
  openNotesModal: () => void
  closeNotesModal: () => void
  reset: () => void
}

let progressUnsubscribe: (() => void) | null = null

function ensureProgressListener(
  set: (partial: Partial<UpdateState> | ((s: UpdateState) => Partial<UpdateState>)) => void,
  get: () => UpdateState,
) {
  if (get()._listening) return
  const api = window.electronAPI
  if (!api?.onDownloadProgress) return

  progressUnsubscribe?.()
  progressUnsubscribe = api.onDownloadProgress((data) => {
    set({ progress: data.percent ?? 0 })
    if (data.done) {
      set({
        status: 'ready',
        progress: 100,
        filePath: data.filePath || get().filePath,
        showPrompt: true,
      })
    }
  }) ?? null
  set({ _listening: true })
}

export const useUpdateStore = create<UpdateState>((set, get) => ({
  status: 'idle',
  currentVersion: APP_VERSION,
  latestVersion: '',
  progress: 0,
  assets: [],
  releaseName: '',
  releaseNotes: '',
  publishedAt: null,
  releaseUrl: '',
  filePath: null,
  error: null,
  showPrompt: false,
  showNotesModal: false,
  dismissedModalVersion: null,
  _listening: false,

  checkForUpdates: async (opts = {}) => {
    const silent = opts.silent ?? false
    const { status } = get()
    // Avoid overlapping checks / downloads
    if (status === 'checking' || status === 'downloading') return

    set({
      status: 'checking',
      error: null,
      ...(silent ? {} : { showPrompt: false }),
    })

    try {
      const release = await fetchLatestRelease()
      const releaseMeta = {
        releaseName: release.releaseName,
        releaseNotes: release.releaseNotes,
        publishedAt: release.publishedAt,
        releaseUrl: release.releaseUrl,
      }
      if (release.hasUpdate) {
        const dismissed = get().dismissedModalVersion === release.version
        const autoShowModal = !dismissed || !silent
        set({
          status: 'available',
          latestVersion: release.version,
          assets: release.assets,
          ...releaseMeta,
          // 首次发现新版本自动弹出更新详情；静默复查已关闭的版本则回到右下角提示
          showNotesModal: autoShowModal,
          showPrompt: !autoShowModal,
        })
      } else {
        set({
          status: 'latest',
          latestVersion: release.version || APP_VERSION,
          assets: release.assets,
          ...releaseMeta,
          showNotesModal: false,
          showPrompt: false,
        })
      }
    } catch (err) {
      set({
        status: 'error',
        error: err instanceof Error ? err.message : String(err),
        // Silent auto-check shouldn't spam the user on network failure
        showPrompt: silent ? false : true,
      })
    }
  },

  startDownload: async () => {
    const api = window.electronAPI
    if (!api?.startDownload) {
      set({
        status: 'error',
        error: 'no_electron_api',
        showPrompt: true,
        showNotesModal: false,
      })
      return
    }

    const asset = pickInstallerAsset(get().assets, api.platform)
    if (!asset) {
      set({
        status: 'error',
        error: 'no_matching_asset',
        showPrompt: true,
        showNotesModal: false,
      })
      return
    }

    ensureProgressListener(set, get)
    set({
      status: 'downloading',
      progress: 0,
      filePath: null,
      error: null,
      showPrompt: true,
      showNotesModal: false,
    })

    try {
      const result = await api.startDownload(asset.url, asset.name)
      if (!result.success) {
        if (result.reason === 'canceled') {
          set({ status: 'available', progress: 0 })
          return
        }
        set({
          status: 'error',
          error: result.reason || 'download_failed',
          showPrompt: true,
        })
        return
      }
      // Progress listener usually flips to ready; this is a fallback
      if (get().status === 'downloading') {
        set({
          status: 'ready',
          progress: 100,
          filePath: result.filePath || null,
          showPrompt: true,
        })
      } else if (result.filePath) {
        set({ filePath: result.filePath })
      }
    } catch (err) {
      set({
        status: 'error',
        error: err instanceof Error ? err.message : String(err),
        showPrompt: true,
      })
    }
  },

  installAndRestart: async () => {
    const api = window.electronAPI
    const filePath = get().filePath
    if (!api?.installAndRestart || !filePath) {
      set({ status: 'error', error: 'no_installer', showPrompt: true })
      return
    }
    try {
      const result = await api.installAndRestart(filePath)
      if (!result.success) {
        // 主进程驱动的未保存确认被取消：保持 ready 状态，不报错误态
        if (result.reason === 'canceled') return
        set({
          status: 'error',
          error: result.reason || 'install_failed',
          showPrompt: true,
        })
      }
      // On success the app will quit shortly
    } catch (err) {
      set({
        status: 'error',
        error: err instanceof Error ? err.message : String(err),
        showPrompt: true,
      })
    }
  },

  dismissPrompt: () => set({ showPrompt: false }),

  openNotesModal: () => {
    const { status, latestVersion } = get()
    if (!latestVersion) return
    if (
      status !== 'available' &&
      status !== 'downloading' &&
      status !== 'ready' &&
      status !== 'error'
    ) {
      return
    }
    // 保持 showPrompt 状态不变，避免打断正在展示的下载进度
    set({ showNotesModal: true })
  },

  closeNotesModal: () => {
    const { status, latestVersion } = get()
    set({
      showNotesModal: false,
      dismissedModalVersion: latestVersion || null,
      ...(status === 'available' ||
      status === 'downloading' ||
      status === 'ready' ||
      status === 'error'
        ? { showPrompt: true }
        : {}),
    })
  },

  reset: () => {
    progressUnsubscribe?.()
    progressUnsubscribe = null
    set({
      status: 'idle',
      latestVersion: '',
      progress: 0,
      assets: [],
      releaseName: '',
      releaseNotes: '',
      publishedAt: null,
      releaseUrl: '',
      filePath: null,
      error: null,
      showPrompt: false,
      showNotesModal: false,
      dismissedModalVersion: null,
      _listening: false,
    })
  },
}))
