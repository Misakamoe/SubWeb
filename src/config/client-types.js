import { parseBackendBoolean } from '@/utils/formatters'

export const CLIENT_TYPES = {
  'Clash / Mihomo': 'clash',
  'sing-box': 'singbox',
  Surge: 'surge&ver=4',
  'Quantumult X': 'quanx',
  Loon: 'loon',
  Surfboard: 'surfboard'
}

// Route using the generated long URL, even when its matching short URL is imported.
export function getClientImport(longUrl, preferredUrl = longUrl) {
  const result = { label: '导入客户端', href: '', hint: '' }
  if (!longUrl) return result

  let generated
  try {
    generated = new URL(longUrl)
  } catch {
    result.hint = '生成链接无效，请重新生成。'
    return result
  }
  if (!['http:', 'https:'].includes(generated.protocol)) {
    result.hint = '仅支持 HTTP(S) 订阅链接。'
    return result
  }

  const targets = generated.searchParams.getAll('target')
  const lists = generated.searchParams.getAll('list')
  if (targets.length !== 1 || lists.length > 1) {
    result.hint = '无法确定输出类型，请重新生成后导入。'
    return result
  }
  const target = targets[0]
  const names = {
    clash: 'Clash',
    singbox: 'sing-box',
    surge: 'Surge',
    quanx: 'QuanX',
    loon: 'Loon',
    surfboard: 'Surfboard'
  }
  if (!Object.hasOwn(names, target)) {
    result.hint = '此输出类型暂无一键导入，请复制链接手动导入。'
    return result
  }
  const name = names[target]
  result.label = `导入 ${name}`

  const nodeList = parseBackendBoolean(lists[0])
  if (lists.length && nodeList === null) {
    result.hint = '请将 Node List 明确设为 true 或 false 后重新生成。'
    return result
  }
  if (target === 'quanx' && !nodeList) {
    result.hint = 'QuanX 一键导入仅添加节点订阅；请勾选 Node List 后重新生成，或手动导入完整配置。'
    return result
  }
  if (nodeList && target !== 'quanx' && target !== 'loon') {
    result.hint = '此客户端的一键导入需要完整配置；请取消 Node List 后重新生成，或手动使用节点列表。'
    return result
  }

  let subscriptionUrl = longUrl
  try {
    if (['http:', 'https:'].includes(new URL(preferredUrl).protocol)) subscriptionUrl = preferredUrl
  } catch {
    // Keep the valid long URL if a short-link service returns an invalid URL.
  }
  const encodedUrl = encodeURIComponent(subscriptionUrl)
  if (target === 'clash') result.href = `clash://install-config?url=${encodedUrl}`
  if (target === 'surge') result.href = `surge:///install-config?url=${encodedUrl}`
  if (target === 'surfboard') result.href = `surfboard:///install-config?url=${encodedUrl}`
  if (target === 'singbox') {
    const filename = generated.searchParams.get('filename') || 'Subscription'
    result.href = `sing-box://import-remote-profile?url=${encodedUrl}#${encodeURIComponent(filename)}`
  }
  if (target === 'loon') {
    result.href = `loon://import?${nodeList ? 'nodelist' : 'sub'}=${encodedUrl}`
  }
  if (target === 'quanx') {
    const resource = JSON.stringify({ server_remote: [subscriptionUrl] })
    result.href = `quantumult-x:///add-resource?remote-resource=${encodeURIComponent(resource)}`
  }
  if (nodeList) result.label = `添加到 ${name}`
  return result
}
