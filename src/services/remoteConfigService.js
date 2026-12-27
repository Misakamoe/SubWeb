import { CONSTANTS } from '@/config/constants'
import { BUILTIN_REMOTE_CONFIGS, buildRemoteConfigs } from '@/config/remote-configs'

const SAFE_INLINE_FILE_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{1,39}\.ini$/

function isHttpsUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return false
  try {
    return new URL(value).protocol === 'https:'
  } catch {
    return false
  }
}

function sanitizeRegistry(payload) {
  const data = typeof payload === 'string' ? JSON.parse(payload) : payload
  if (!data || !Array.isArray(data.items)) return null

  const rawBaseUrl = isHttpsUrl(data.rawBaseUrl) ? data.rawBaseUrl : ''
  const items = data.items.filter(item => {
    if (!item || typeof item !== 'object') return false
    if (typeof item.label !== 'string' || !item.label.trim()) return false
    if (typeof item.group !== 'string' || !item.group.trim()) return false
    if (item.sourceType === 'url') return isHttpsUrl(item.url)
    if (item.sourceType === 'inline') {
      return typeof item.file === 'string' && SAFE_INLINE_FILE_RE.test(item.file)
    }
    return false
  })

  return { rawBaseUrl, items }
}

/**
 * 远程配置清单加载服务：运行时拉取最新 registry.json，失败时静默保留内置清单。
 */
export class RemoteConfigService {
  static async fetchRemoteConfigs(
    $axios,
    registryUrl = CONSTANTS.REMOTE_CONFIG_REGISTRY_URL,
    rawBaseUrlOverride = CONSTANTS.REMOTE_CONFIG_BASE_URL
  ) {
    if (!registryUrl || !isHttpsUrl(registryUrl)) return null

    try {
      const requestUrl = new URL(registryUrl)
      requestUrl.searchParams.set('_t', String(Date.now()))
      const response = await $axios.get(requestUrl.toString(), { timeout: 5000 })
      const sanitized = sanitizeRegistry(response?.data)
      if (!sanitized) return null
      return buildRemoteConfigs(BUILTIN_REMOTE_CONFIGS, sanitized, rawBaseUrlOverride)
    } catch {
      // 网络受限或拉取失败时静默回退到打包内置配置，不干扰用户操作
      return null
    }
  }
}
