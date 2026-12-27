import { CONSTANTS } from '@/config/constants'
import BUILTIN_REMOTE_CONFIGS from '@/config/builtin-remote-configs.json'
import registry from '../../remote-configs/registry.json'

export const DEFAULT_REMOTE_CONFIG = BUILTIN_REMOTE_CONFIGS[0].options[0].value
export { BUILTIN_REMOTE_CONFIGS }

function normalizeBaseUrl(url) {
  if (!url || typeof url !== 'string') return ''
  return url.endsWith('/') ? url : `${url}/`
}

export function resolveManagedConfigUrl(item, rawBaseUrl = '') {
  if (item.sourceType === 'url') return item.url
  const baseUrl = normalizeBaseUrl(rawBaseUrl || registry.rawBaseUrl)
  if (!baseUrl || !item.file) return ''
  return new URL(item.file, baseUrl).toString()
}

export function buildRemoteConfigs(builtins = BUILTIN_REMOTE_CONFIGS, registryData = registry, rawBaseUrlOverride = '') {
  const groups = builtins.map(group => ({
    label: group.label,
    options: group.options.map(option => ({ ...option }))
  }))
  const groupMap = new Map(groups.map(group => [group.label, group]))
  const rawBaseUrl = rawBaseUrlOverride || registryData?.rawBaseUrl || ''

  for (const item of registryData?.items || []) {
    const value = resolveManagedConfigUrl(item, rawBaseUrl)
    if (!item.label || !item.group || !value) continue
    let group = groupMap.get(item.group)
    if (!group) {
      group = { label: item.group, options: [] }
      groupMap.set(item.group, group)
      groups.push(group)
    }
    group.options.push({ label: item.label, value })
  }

  return groups
}

export const REMOTE_CONFIGS = buildRemoteConfigs(
  BUILTIN_REMOTE_CONFIGS,
  registry,
  CONSTANTS.REMOTE_CONFIG_BASE_URL
)
