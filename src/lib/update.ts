/** Shared update helpers for MarkEdit auto-update. */

export const APP_VERSION =
  typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '0.1.0'

export const GITHUB_URL = 'https://github.com/jauxgit/editor-app'

export const GITHUB_API =
  'https://api.github.com/repos/jauxgit/editor-app/releases/latest'

export const GITHUB_RELEASES =
  'https://github.com/jauxgit/editor-app/releases/latest'

export interface ReleaseAsset {
  version: string
  url: string
  name: string
}

export interface LatestRelease {
  version: string
  assets: ReleaseAsset[]
  hasUpdate: boolean
}

/** Simple semver-ish compare: true if latest > current */
export function isNewerVersion(latest: string, current: string): boolean {
  const la = latest.replace(/^v/, '').split('.').map(Number)
  const ca = current.replace(/^v/, '').split('.').map(Number)
  for (let i = 0; i < Math.max(la.length, ca.length); i++) {
    const l = la[i] || 0
    const c = ca[i] || 0
    if (l !== c) return l > c
  }
  return false
}

function detectPlatform(): string | undefined {
  if (typeof window !== 'undefined' && window.electronAPI?.platform) {
    return window.electronAPI.platform
  }
  return undefined
}

function detectArch(): string | undefined {
  try {
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent : ''
    if (/arm64|aarch64/i.test(ua)) return 'arm64'
    if (/x64|x86_64|win64|intel/i.test(ua)) return 'x64'
  } catch {
    /* ignore */
  }
  return undefined
}

const UNIVERSAL_TOKENS = ['universal', 'all']
const ALL_ARCH_TOKENS = [
  'arm64',
  'aarch64',
  'x64',
  'x86_64',
  'amd64',
  'ia32',
  'x86',
  'armv7l',
  'armhf',
  'arm',
  'ppc64le',
  's390x',
  'riscv64',
  ...UNIVERSAL_TOKENS,
]

function archTokens(arch: string): string[] {
  const normalized = arch.toLowerCase()
  if (normalized === 'arm64' || normalized === 'aarch64') return ['arm64', 'aarch64']
  if (normalized === 'x64' || normalized === 'x86_64' || normalized === 'amd64') {
    return ['x64', 'x86_64', 'amd64']
  }
  return [normalized]
}

function hasArchToken(name: string, tokens: string[]): boolean {
  const lower = name.toLowerCase()
  return tokens.some((token) => {
    const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return new RegExp(`(^|[^a-z0-9])${escaped}($|[^a-z0-9])`).test(lower)
  })
}

function pickByArch(assets: ReleaseAsset[], arch?: string): ReleaseAsset | null {
  if (assets.length === 0) return null
  if (arch) {
    const archMatch = assets.find((a) => hasArchToken(a.name, archTokens(arch)))
    if (archMatch) return archMatch
    const universal = assets.find((a) => hasArchToken(a.name, UNIVERSAL_TOKENS))
    if (universal) return universal
    const unmarked = assets.find((a) => !hasArchToken(a.name, ALL_ARCH_TOKENS))
    if (unmarked) return unmarked
    return null
  }
  const universal = assets.find((a) => hasArchToken(a.name, UNIVERSAL_TOKENS))
  if (universal) return universal
  return assets[0] ?? null
}

/** Pick the installer asset matching the current platform/arch; never falls back to unrelated files. */
export function pickInstallerAsset(
  assets: ReleaseAsset[],
  platform: string | undefined = detectPlatform(),
  arch: string | undefined = detectArch(),
): ReleaseAsset | null {
  if (assets.length === 0 || !platform) return null
  if (platform === 'win32') {
    const exes = assets.filter((a) => /\.exe$/i.test(a.name))
    return exes.find((a) => /setup/i.test(a.name)) ?? exes[0] ?? null
  }
  if (platform === 'darwin') {
    const dmgs = assets.filter((a) => /\.dmg$/i.test(a.name))
    const dmg = pickByArch(dmgs, arch)
    if (dmg) return dmg
    const pkgs = assets.filter((a) => /\.pkg$/i.test(a.name))
    return pickByArch(pkgs, arch)
  }
  if (platform === 'linux') {
    const appImages = assets.filter((a) => /\.appimage$/i.test(a.name))
    return pickByArch(appImages, arch)
  }
  return null
}

export async function fetchLatestRelease(): Promise<LatestRelease> {
  const res = await fetch(GITHUB_API)
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const data = await res.json()
  const tag: string = data.tag_name || ''
  const version = tag.replace(/^v/, '')
  const assets: ReleaseAsset[] = (data.assets || []).map(
    (asset: { browser_download_url: string; name: string }) => ({
      version,
      url: asset.browser_download_url,
      name: asset.name,
    }),
  )
  return {
    version,
    assets,
    hasUpdate: isNewerVersion(version, APP_VERSION),
  }
}
