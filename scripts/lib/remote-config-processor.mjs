import fs from 'node:fs/promises'
import fsSync from 'node:fs'
import path from 'node:path'

const BUILTIN_REMOTE_CONFIGS = JSON.parse(
  fsSync.readFileSync(new URL('../../src/config/builtin-remote-configs.json', import.meta.url), 'utf8')
)

export const DEFAULT_ISSUE_GROUP = 'Extra'
export const ALLOWED_GROUPS = ['Customized', 'Extra', 'Community']
export const ALLOWED_EXTERNAL_HOSTS = new Set([
  'raw.githubusercontent.com',
  'gist.githubusercontent.com'
])
export const MAX_CONFIG_BYTES = 1024 * 1024
export const MAX_CONFIG_LINES = 20000

const CONFIG_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{1,39}$/
const WINDOWS_RESERVED_RE = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i
const CONTROL_CHAR_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/
const LABEL_FORBIDDEN_RE = /[\u0000-\u001F\u007F<>`]/
const SCRIPT_TAG_RE = /<\/?\s*script\b/i
const RULESET_PREFIX_RE = /^(?:clash-domain|clash-ipcidr|clash-classic|surge|quanx|loon):/i
const RULESET_INTERVAL_RE = /,\d+$/
const IPV4_LITERAL_RE = /^\d{1,3}(?:\.\d{1,3}){3}$/
const NUMERIC_HOST_RE = /^(?:0x[0-9a-f]+|\d+)$/i
const DISALLOWED_HOST_SUFFIXES = [
  '.localhost',
  '.local',
  '.internal',
  '.arpa',
  '.nip.io',
  '.sslip.io',
  '.xip.io'
]

const BOOLEAN_KEYS = new Set([
  'enable_rule_generator',
  'overwrite_original_rules',
  'add_emoji',
  'remove_old_emoji'
])

const RULE_BASE_KEYS = new Set([
  'clash_rule_base',
  'surge_rule_base',
  'surfboard_rule_base',
  'mellow_rule_base',
  'quan_rule_base',
  'quanx_rule_base',
  'loon_rule_base',
  'sssub_rule_base',
  'singbox_rule_base'
])

const ALLOWED_CUSTOM_KEYS = new Set([
  'ruleset',
  'custom_proxy_group',
  'emoji',
  'rename_node',
  'include_remarks',
  'exclude_remarks',
  ...BOOLEAN_KEYS,
  ...RULE_BASE_KEYS
])

const ALLOWED_GROUP_TYPES = new Set([
  'select',
  'url-test',
  'fallback',
  'load-balance',
  'relay',
  'smart'
])

const FORM_HEADINGS = new Map([
  ['配置编号', 'configId'],
  ['配置标识 (ID)', 'configId'],
  ['显示名称', 'label'],
  ['下拉菜单显示名称', 'label'],
  ['配置内容或链接', 'configPayload'],
  ['配置内容（直接粘贴，与下方链接二选一）', 'configContent'],
  ['配置内容（仅 inline 模式填写）', 'configContent'],
  ['配置链接（与上方内容二选一）', 'configUrl'],
  ['外部配置链接（仅 url 模式填写）', 'configUrl'],
  ['确认操作', 'confirm']
])

function getBuiltinReserved() {
  const labels = new Set()
  const ids = new Set()
  for (const group of BUILTIN_REMOTE_CONFIGS) {
    for (const option of group.options) {
      if (option.label) {
        labels.add(option.label.toLowerCase())
        ids.add(option.label.toLowerCase())
      }
      if (option.value) {
        try {
          const fileName = new URL(option.value).pathname.split('/').at(-1) || ''
          const stem = fileName.replace(/\.(ini|txt|conf)$/i, '')
          if (stem) ids.add(stem.toLowerCase())
        } catch {
          // 忽略异常 URL
        }
      }
    }
  }
  return { labels, ids }
}

function unwrapSingleCodeFence(raw) {
  const normalized = raw.replace(/\r\n?/g, '\n').trim()
  const lines = normalized.split('\n')
  if (lines.length < 2) return normalized
  const openMatch = lines[0].match(/^(`{3,}|~{3,})([A-Za-z0-9_-]*)\s*$/)
  if (!openMatch) return normalized
  const fenceChar = openMatch[1][0]
  const fenceLen = openMatch[1].length
  const closeLine = lines[lines.length - 1].trim()
  if (closeLine.length >= fenceLen && [...closeLine].every(ch => ch === fenceChar)) {
    return lines.slice(1, -1).join('\n')
  }
  return normalized
}

/**
 * 解析 GitHub Issue Form 生成的 Markdown 正文。
 * 识别代码围栏，避免配置内容内的 `###` 注释破坏字段切分。
 */
export function parseIssueForm(body) {
  if (typeof body !== 'string' || !body.trim()) {
    return {
      configId: '',
      label: '',
      group: '',
      sourceType: '',
      configUrl: '',
      configContent: ''
    }
  }

  const sections = {}
  const lines = body.replace(/\r\n?/g, '\n').split('\n')
  let currentKey = null
  let activeFence = null

  for (const line of lines) {
    const trimmed = line.trim()
    if (activeFence) {
      if (
        trimmed.length >= activeFence.length &&
        [...trimmed].every(ch => ch === activeFence.char)
      ) {
        activeFence = null
      }
      if (currentKey) sections[currentKey].push(line)
      continue
    }

    const fenceMatch = line.match(/^(`{3,}|~{3,})/)
    if (fenceMatch) {
      activeFence = { char: fenceMatch[1][0], length: fenceMatch[1].length }
      if (currentKey) sections[currentKey].push(line)
      continue
    }

    const headingMatch = line.match(/^###\s+(.+?)\s*$/)
    if (headingMatch && FORM_HEADINGS.has(headingMatch[1])) {
      currentKey = FORM_HEADINGS.get(headingMatch[1])
      sections[currentKey] = []
      continue
    }

    if (currentKey) {
      sections[currentKey].push(line)
    }
  }

  const readField = (key, { unwrapFence = false } = {}) => {
    const raw = (sections[key] || []).join('\n').trim()
    if (!raw || raw === '_No response_') return ''
    return unwrapFence ? unwrapSingleCodeFence(raw) : raw
  }

  const configPayload = readField('configPayload', { unwrapFence: true })
  let configUrl = readField('configUrl')
  let configContent = readField('configContent', { unwrapFence: true })

  if (configPayload && !configUrl && !configContent) {
    const trimmedPayload = configPayload.trim()
    if (!trimmedPayload.includes('\n') && /^https?:\/\/\S+$/i.test(trimmedPayload)) {
      configUrl = trimmedPayload
    } else {
      configContent = configPayload
    }
  }

  let sourceType = ''
  if (configContent && !configUrl) sourceType = 'inline'
  else if (configUrl && !configContent) sourceType = 'url'

  const confirmText = readField('confirm')
  const confirmed = /-\s*\[[xX]\]/.test(confirmText)

  return {
    configId: readField('configId'),
    label: readField('label'),
    group: DEFAULT_ISSUE_GROUP,
    sourceType,
    configUrl,
    configContent,
    confirmed
  }
}

/** 校验公开 HTTP(S) URL，拦截内网地址、裸 IP、本地路径、凭据和自定义端口。 */
export function validatePublicHttpUrl(rawUrl, { requireHttps = true, allowedHosts = null } = {}) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return { valid: false, message: 'URL 不能为空' }
  }
  const trimmed = rawUrl.trim()
  if (CONTROL_CHAR_RE.test(trimmed) || /\s/.test(trimmed)) {
    return { valid: false, message: 'URL 包含非法空白或控制字符' }
  }

  let parsed
  try {
    parsed = new URL(trimmed)
  } catch {
    return { valid: false, message: `URL 格式无效：${trimmed}` }
  }

  const allowedProtocols = requireHttps ? ['https:'] : ['https:', 'http:']
  if (!allowedProtocols.includes(parsed.protocol)) {
    return {
      valid: false,
      message: requireHttps
        ? `仅允许 HTTPS 链接：${trimmed}`
        : `仅允许 HTTP(S) 链接：${trimmed}`
    }
  }

  if (parsed.username || parsed.password) {
    return { valid: false, message: 'URL 不允许包含用户名或密码' }
  }

  if (parsed.port) {
    return { valid: false, message: 'URL 不允许指定非标准端口' }
  }

  const host = parsed.hostname.toLowerCase()
  if (
    !host ||
    host === 'localhost' ||
    host.includes(':') ||
    host.startsWith('[') ||
    IPV4_LITERAL_RE.test(host) ||
    NUMERIC_HOST_RE.test(host) ||
    !host.includes('.') ||
    !/\.[a-z]{2,}$/.test(host) ||
    DISALLOWED_HOST_SUFFIXES.some(suffix => host.endsWith(suffix))
  ) {
    return { valid: false, message: `禁止使用本地、内网或裸 IP 地址：${host}` }
  }

  if (allowedHosts && !allowedHosts.has(host)) {
    return {
      valid: false,
      message: `外部配置链接域名不在白名单内（仅允许 ${[...allowedHosts].join(', ')}）`
    }
  }

  return { valid: true, url: parsed }
}

/** 校验外部 .ini 配置链接（用于 url 模式）。 */
export function validateExternalConfigUrl(rawUrl) {
  const check = validatePublicHttpUrl(rawUrl, {
    requireHttps: true,
    allowedHosts: ALLOWED_EXTERNAL_HOSTS
  })
  if (!check.valid) return check

  const rawTrimmed = rawUrl.trim()
  let decodedRaw = rawTrimmed
  try {
    decodedRaw = decodeURIComponent(rawTrimmed)
  } catch {
    return { valid: false, message: '外部配置链接包含无效的 URL 编码' }
  }
  if (/(?:^|\/)\.\.(?:\/|$)/.test(rawTrimmed) || /(?:^|\/)\.\.(?:\/|$)/.test(decodedRaw)) {
    return { valid: false, message: '外部配置链接路径不允许包含 ..' }
  }

  const pathname = check.url.pathname
  const segments = pathname.split('/').filter(Boolean)
  if (!/\.(ini|txt|conf)$/i.test(pathname) || segments.length < 4) {
    return { valid: false, message: '外部配置链接必须指向完整的 GitHub Raw / Gist 配置文件路径（支持 .ini / .txt / .conf）' }
  }

  return { valid: true, url: check.url.toString() }
}

/** 校验 subconverter 外部 .ini 配置内容，防范 LFI / SSRF / 脚本指令注入。 */
export function validateIniContent(rawContent) {
  if (typeof rawContent !== 'string' || !rawContent.trim()) {
    return { valid: false, message: '配置内容不能为空' }
  }

  const normalized = rawContent.replace(/\r\n?/g, '\n').trim() + '\n'
  const byteLength = Buffer.byteLength(normalized, 'utf8')
  if (byteLength > MAX_CONFIG_BYTES) {
    return { valid: false, message: `配置大小超出限制（${byteLength} > ${MAX_CONFIG_BYTES} 字节）` }
  }

  if (CONTROL_CHAR_RE.test(normalized)) {
    return { valid: false, message: '配置内容包含非法控制字符或二进制数据' }
  }

  if (SCRIPT_TAG_RE.test(normalized)) {
    return { valid: false, message: '配置内容包含被禁止的脚本标签' }
  }

  const lines = normalized.split('\n')
  if (lines.length > MAX_CONFIG_LINES) {
    return { valid: false, message: `配置行数超出限制（最多 ${MAX_CONFIG_LINES} 行）` }
  }

  let hasCustomSection = false
  let inCustomSection = false
  let rulesetCount = 0
  let proxyGroupCount = 0

  for (let i = 0; i < lines.length; i++) {
    const lineNo = i + 1
    const line = lines[i].trim()
    if (!line || line.startsWith(';') || line.startsWith('#')) continue

    if (line.startsWith('[') && line.endsWith(']')) {
      if (line !== '[custom]') {
        return { valid: false, message: `第 ${lineNo} 行包含不被允许的配置段 ${line}（仅允许 [custom]）` }
      }
      hasCustomSection = true
      inCustomSection = true
      continue
    }

    if (!inCustomSection) {
      return { valid: false, message: `第 ${lineNo} 行出现在 [custom] 段之前` }
    }

    const eqIndex = line.indexOf('=')
    if (eqIndex <= 0) {
      return { valid: false, message: `第 ${lineNo} 行格式无效，缺少 key=value 结构` }
    }

    const key = line.slice(0, eqIndex).trim()
    const value = line.slice(eqIndex + 1).trim()

    if (!ALLOWED_CUSTOM_KEYS.has(key)) {
      return { valid: false, message: `第 ${lineNo} 行包含不被允许的配置项：${key}` }
    }

    if (!value) {
      return { valid: false, message: `第 ${lineNo} 行的 ${key} 不能为空` }
    }

    if (BOOLEAN_KEYS.has(key)) {
      if (value !== 'true' && value !== 'false') {
        return { valid: false, message: `第 ${lineNo} 行的 ${key} 必须为 true 或 false` }
      }
      continue
    }

    if (RULE_BASE_KEYS.has(key)) {
      const urlCheck = validatePublicHttpUrl(value, { requireHttps: true })
      if (!urlCheck.valid) {
        return { valid: false, message: `第 ${lineNo} 行的 ${key} 无效：${urlCheck.message}` }
      }
      continue
    }

    if (key === 'ruleset') {
      const commaIndex = value.indexOf(',')
      if (commaIndex <= 0) {
        return { valid: false, message: `第 ${lineNo} 行的 ruleset 缺少目标分组与规则源分隔符` }
      }
      const targetGroup = value.slice(0, commaIndex).trim()
      const spec = value.slice(commaIndex + 1).trim()
      if (!targetGroup || !spec) {
        return { valid: false, message: `第 ${lineNo} 行的 ruleset 分组或规则源为空` }
      }
      if (spec.startsWith('[]')) {
        if (spec.length <= 2) {
          return { valid: false, message: `第 ${lineNo} 行的内联 ruleset 规则为空` }
        }
      } else {
        const cleaned = spec.replace(RULESET_PREFIX_RE, '').replace(RULESET_INTERVAL_RE, '').trim()
        const urlCheck = validatePublicHttpUrl(cleaned, { requireHttps: true })
        if (!urlCheck.valid) {
          return {
            valid: false,
            message: `第 ${lineNo} 行的 ruleset 规则源无效（禁止本地路径或非公开 HTTPS 链接）：${urlCheck.message}`
          }
        }
      }
      rulesetCount += 1
      continue
    }

    if (key === 'custom_proxy_group') {
      const parts = value.split('`')
      if (parts.length < 2 || !parts[0].trim() || !ALLOWED_GROUP_TYPES.has(parts[1].trim())) {
        return {
          valid: false,
          message: `第 ${lineNo} 行的 custom_proxy_group 格式或分组类型无效`
        }
      }
      for (const part of parts.slice(2)) {
        const trimmedPart = part.trim()
        if (/^https?:\/\//i.test(trimmedPart)) {
          const urlCheck = validatePublicHttpUrl(trimmedPart, { requireHttps: false })
          if (!urlCheck.valid) {
            return { valid: false, message: `第 ${lineNo} 行的测速链接无效：${urlCheck.message}` }
          }
        }
      }
      proxyGroupCount += 1
    }
  }

  if (!hasCustomSection) {
    return { valid: false, message: '缺少必需的 [custom] 配置段' }
  }

  if (rulesetCount === 0 && proxyGroupCount === 0) {
    return { valid: false, message: '配置必须至少包含一条 ruleset 或 custom_proxy_group 规则' }
  }

  return {
    valid: true,
    normalized,
    stats: { bytes: byteLength, rulesets: rulesetCount, proxyGroups: proxyGroupCount }
  }
}

async function readBodyWithLimit(response, maxBytes) {
  if (response.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader()
    const chunks = []
    let total = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > maxBytes) {
        await reader.cancel().catch(() => {})
        throw new Error(`远端配置文件超过大小限制（最大 ${maxBytes} 字节）`)
      }
      chunks.push(value)
    }
    return Buffer.concat(chunks.map(chunk => Buffer.from(chunk))).toString('utf8')
  }
  const text = await response.text()
  if (Buffer.byteLength(text, 'utf8') > maxBytes) {
    throw new Error(`远端配置文件超过大小限制（最大 ${maxBytes} 字节）`)
  }
  return text
}

/** 安全抓取外部配置链接：逐跳校验重定向目标，限制大小与超时。 */
export async function fetchExternalConfig(url, fetchImpl = fetch) {
  let currentUrl = url
  for (let hop = 0; hop <= 5; hop++) {
    const check = validateExternalConfigUrl(currentUrl)
    if (!check.valid) throw new Error(check.message)

    const response = await fetchImpl(check.url, {
      method: 'GET',
      redirect: 'manual',
      headers: { 'User-Agent': 'sub-web-config-validator' },
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout
        ? AbortSignal.timeout(15000)
        : undefined
    })

    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers?.get?.('location')
      if (!location) throw new Error('外部配置链接返回了无效的重定向响应')
      currentUrl = new URL(location, check.url).toString()
      continue
    }

    if (!response.ok) {
      throw new Error(`外部配置链接无法访问（HTTP ${response.status}）`)
    }

    return await readBodyWithLimit(response, MAX_CONFIG_BYTES)
  }

  throw new Error('外部配置链接重定向次数过多')
}

function parseExtraTrustedLogins(raw) {
  if (!raw) return []
  if (Array.isArray(raw)) {
    return raw.map(v => String(v).trim().toLowerCase()).filter(Boolean)
  }
  return String(raw)
    .split(/[\s,]+/)
    .map(v => v.trim().toLowerCase())
    .filter(Boolean)
}

/** 校验提交者是否为仓库管理员或位于受信任账号白名单中。 */
export function isTrustedSubmitter(submitter, repoOwner, trustedUsers = [], extraTrustedLogins = []) {
  if (!submitter || typeof submitter.login !== 'string' || !submitter.login.trim()) {
    return false
  }
  const loginLower = submitter.login.trim().toLowerCase()
  if (repoOwner && loginLower === repoOwner.toLowerCase()) {
    return true
  }

  const extraSet = new Set(parseExtraTrustedLogins(extraTrustedLogins))
  if (extraSet.has(loginLower)) {
    return true
  }

  for (const entry of trustedUsers || []) {
    if (typeof entry === 'string') {
      if (entry.trim().toLowerCase() === loginLower) return true
      continue
    }
    if (entry && typeof entry === 'object') {
      if (Number.isInteger(entry.id) && entry.id > 0) {
        if (Number.isInteger(submitter.id) && submitter.id === entry.id) return true
        continue
      }
      if (typeof entry.login === 'string' && entry.login.trim().toLowerCase() === loginLower) {
        return true
      }
    }
  }

  return false
}

function isAuthorizedOwner(existing, submitter, repoOwner) {
  const isRepoOwner = Boolean(
    repoOwner &&
    submitter.login &&
    submitter.login.toLowerCase() === repoOwner.toLowerCase()
  )
  if (isRepoOwner) return { allowed: true, isRepoOwner: true, unbound: false }

  if (Number.isInteger(existing.ownerId) && existing.ownerId > 0) {
    return {
      allowed: Number.isInteger(submitter.id) && submitter.id === existing.ownerId,
      isRepoOwner: false,
      unbound: false
    }
  }

  if (typeof existing.owner === 'string' && existing.owner.trim()) {
    return {
      allowed: Boolean(
        submitter.login &&
        existing.owner.toLowerCase() === submitter.login.toLowerCase()
      ),
      isRepoOwner: false,
      unbound: false
    }
  }

  return { allowed: false, isRepoOwner: false, unbound: true }
}

/**
 * 端到端校验并应用 Issue 配置变更到 remote-configs 目录。
 */
export async function processConfigSubmission({
  repoRoot,
  issueBody,
  issueNumber,
  submitter,
  repoOwner,
  extraTrustedLogins = [],
  fetchImpl = fetch,
  now = new Date().toISOString()
}) {
  if (!submitter || typeof submitter.login !== 'string' || !submitter.login.trim()) {
    return { ok: false, errors: ['无法识别 Issue 提交者身份'] }
  }

  const remoteConfigsDir = path.resolve(repoRoot, 'remote-configs')
  const filesDir = path.resolve(remoteConfigsDir, 'files')
  const registryPath = path.resolve(remoteConfigsDir, 'registry.json')
  const trustedPath = path.resolve(remoteConfigsDir, 'trusted-users.json')

  let trustedUsers = []
  try {
    const trustedDoc = JSON.parse(await fs.readFile(trustedPath, 'utf8'))
    if (Array.isArray(trustedDoc.users)) trustedUsers = trustedDoc.users
  } catch (error) {
    if (error?.code !== 'ENOENT') {
      return { ok: false, errors: ['trusted-users.json 格式损坏，无法校验信任名单'] }
    }
  }

  if (!isTrustedSubmitter(submitter, repoOwner, trustedUsers, extraTrustedLogins)) {
    return {
      ok: false,
      errors: [
        '当前仓库仅允许受信任的 GitHub 账号通过 Issue 自动提交或更新远程配置。如需开通权限，请联系仓库管理员将你的账号加入信任列表。'
      ]
    }
  }

  const parsed = parseIssueForm(issueBody)
  const errors = []

  if (!parsed.configId) {
    errors.push('请填写「配置编号」')
  } else if (!CONFIG_ID_RE.test(parsed.configId) || WINDOWS_RESERVED_RE.test(parsed.configId)) {
    errors.push('「配置编号」请使用 2-40 位英文字母、数字、- 或 _（以字母或数字开头）')
  }

  if (!parsed.label) {
    errors.push('请填写「显示名称」')
  } else if (parsed.label.length > 32 || LABEL_FORBIDDEN_RE.test(parsed.label)) {
    errors.push('「显示名称」长度需为 1-32 个字符，且不能包含换行或特殊符号 < > `')
  }

  if (parsed.configContent && parsed.configUrl) {
    errors.push('「配置内容」和「配置链接」二选一填写即可，请删掉不需要的那一项')
  } else if (!parsed.configContent && !parsed.configUrl) {
    errors.push('请填写「配置内容或链接」')
  }

  if (errors.length > 0) return { ok: false, errors }

  const reserved = getBuiltinReserved()
  if (reserved.ids.has(parsed.configId.toLowerCase())) {
    return { ok: false, errors: [`配置标识「${parsed.configId}」为内置保留预设，不允许新增或覆盖`] }
  }
  if (reserved.labels.has(parsed.label.toLowerCase())) {
    return { ok: false, errors: [`显示名称「${parsed.label}」与内置保留预设重名，请更换名称`] }
  }

  const registry = JSON.parse(await fs.readFile(registryPath, 'utf8'))
  if (!Array.isArray(registry.items)) {
    return { ok: false, errors: ['registry.json 格式损坏：缺少 items 数组'] }
  }

  const existingIndex = registry.items.findIndex(
    item => item.id.toLowerCase() === parsed.configId.toLowerCase()
  )
  const existing = existingIndex >= 0 ? registry.items[existingIndex] : null
  const isRepoOwner = Boolean(
    repoOwner && submitter.login.toLowerCase() === repoOwner.toLowerCase()
  )

  if (existing) {
    const auth = isAuthorizedOwner(existing, submitter, repoOwner)
    if (!auth.allowed) {
      return {
        ok: false,
        errors: [
          auth.unbound
            ? `配置标识「${existing.id}」尚未绑定作者账号，暂仅仓库管理员可修改；请联系管理员绑定归属或使用新的配置标识 (ID)。`
            : `配置标识「${existing.id}」已由 @${existing.owner} 注册，他人无权覆盖；如需提交自己的配置，请更换一个新的配置标识 (ID)。`
        ]
      }
    }
  }

  const labelConflict = registry.items.find(
    (item, idx) => idx !== existingIndex && item.label.toLowerCase() === parsed.label.toLowerCase()
  )
  if (labelConflict) {
    return {
      ok: false,
      errors: [`显示名称「${parsed.label}」已被配置「${labelConflict.id}」占用，请更换名称`]
    }
  }

  let validatedUrl = ''
  let normalizedIni = ''
  let stats = null

  if (parsed.sourceType === 'url') {
    const urlCheck = validateExternalConfigUrl(parsed.configUrl)
    if (!urlCheck.valid) return { ok: false, errors: [urlCheck.message] }
    validatedUrl = urlCheck.url

    const urlConflict = registry.items.find(
      (item, idx) => idx !== existingIndex && item.sourceType === 'url' && item.url === validatedUrl
    )
    if (urlConflict) {
      return {
        ok: false,
        errors: [`该外部配置链接已被配置「${urlConflict.id}」收录，请勿重复提交`]
      }
    }

    let remoteText
    try {
      remoteText = await fetchExternalConfig(validatedUrl, fetchImpl)
    } catch (error) {
      return { ok: false, errors: [`校验外部配置链接失败：${error.message}`] }
    }

    const iniCheck = validateIniContent(remoteText)
    if (!iniCheck.valid) {
      return { ok: false, errors: [`外部配置文件内容校验未通过：${iniCheck.message}`] }
    }
    stats = iniCheck.stats
  } else {
    const iniCheck = validateIniContent(parsed.configContent)
    if (!iniCheck.valid) {
      return { ok: false, errors: [`配置内容校验未通过：${iniCheck.message}`] }
    }
    normalizedIni = iniCheck.normalized
    stats = iniCheck.stats
  }

  // 更新时沿用既有 ID 的大小写，避免既有链接因文件名大小写改变失效
  const canonicalId = existing ? existing.id : parsed.configId
  const fileName = `${canonicalId}.ini`
  const targetFilePath = path.resolve(filesDir, fileName)
  if (!targetFilePath.startsWith(filesDir + path.sep)) {
    return { ok: false, errors: ['目标文件路径校验失败'] }
  }

  const isDirectAuthor = existing ? isAuthorizedOwner(existing, submitter, '').allowed : true
  const owner = existing && isRepoOwner && !isDirectAuthor
    ? existing.owner
    : submitter.login
  const ownerId = existing && isRepoOwner && !isDirectAuthor
    ? existing.ownerId
    : (Number.isInteger(submitter.id) ? submitter.id : existing?.ownerId ?? null)

  const nextGroup = existing ? existing.group : DEFAULT_ISSUE_GROUP

  const nextItem = {
    id: canonicalId,
    label: parsed.label,
    group: nextGroup,
    sourceType: parsed.sourceType,
    ...(parsed.sourceType === 'inline' ? { file: fileName } : { url: validatedUrl }),
    owner,
    ownerId,
    updatedAt: now,
    issueNumber: issueNumber ?? null
  }

  let unchanged = false
  if (existing) {
    const sameMeta =
      existing.label === nextItem.label &&
      existing.group === nextItem.group &&
      existing.sourceType === nextItem.sourceType &&
      existing.url === nextItem.url &&
      existing.file === nextItem.file

    if (sameMeta) {
      if (parsed.sourceType === 'url') {
        unchanged = true
      } else {
        try {
          const prevContent = await fs.readFile(targetFilePath, 'utf8')
          if (prevContent === normalizedIni) unchanged = true
        } catch {
          unchanged = false
        }
      }
    }
  }

  if (unchanged) {
    return {
      ok: true,
      action: 'unchanged',
      item: existing,
      stats
    }
  }

  await fs.mkdir(filesDir, { recursive: true })

  if (parsed.sourceType === 'inline') {
    await fs.writeFile(targetFilePath, normalizedIni, 'utf8')
  } else if (existing?.sourceType === 'inline' && existing.file) {
    const oldFilePath = path.resolve(filesDir, existing.file)
    if (oldFilePath.startsWith(filesDir + path.sep)) {
      await fs.rm(oldFilePath, { force: true })
    }
  }

  if (existingIndex >= 0) {
    registry.items[existingIndex] = nextItem
  } else {
    registry.items.push(nextItem)
  }

  await fs.writeFile(registryPath, JSON.stringify(registry, null, 2) + '\n', 'utf8')

  return {
    ok: true,
    action: existing ? 'updated' : 'added',
    item: nextItem,
    stats
  }
}

/**
 * 校验并执行删除远程配置（仅原作者或仓库管理员可删除，内置预设不可删除）。
 */
export async function processConfigDeletion({
  repoRoot,
  issueBody,
  submitter,
  repoOwner,
  extraTrustedLogins = []
}) {
  if (!submitter || typeof submitter.login !== 'string' || !submitter.login.trim()) {
    return { ok: false, errors: ['无法识别 Issue 提交者身份'] }
  }

  const remoteConfigsDir = path.resolve(repoRoot, 'remote-configs')
  const filesDir = path.resolve(remoteConfigsDir, 'files')
  const registryPath = path.resolve(remoteConfigsDir, 'registry.json')
  const trustedPath = path.resolve(remoteConfigsDir, 'trusted-users.json')

  let trustedUsers = []
  try {
    const trustedDoc = JSON.parse(await fs.readFile(trustedPath, 'utf8'))
    if (Array.isArray(trustedDoc.users)) trustedUsers = trustedDoc.users
  } catch (error) {
    if (error?.code !== 'ENOENT') {
      return { ok: false, errors: ['trusted-users.json 格式损坏，无法校验信任名单'] }
    }
  }

  if (!isTrustedSubmitter(submitter, repoOwner, trustedUsers, extraTrustedLogins)) {
    return {
      ok: false,
      errors: [
        '当前仓库仅允许受信任的 GitHub 账号通过 Issue 管理远程配置。如需开通权限，请联系仓库管理员。'
      ]
    }
  }

  const parsed = parseIssueForm(issueBody)
  const errors = []
  if (!parsed.configId) {
    errors.push('请填写要删除的「配置编号」')
  } else if (!CONFIG_ID_RE.test(parsed.configId) || WINDOWS_RESERVED_RE.test(parsed.configId)) {
    errors.push('「配置编号」格式无效')
  }
  if (!parsed.confirmed) {
    errors.push('请勾选「确认删除这份配置」复选框')
  }
  if (errors.length > 0) return { ok: false, errors }

  const reserved = getBuiltinReserved()
  if (reserved.ids.has(parsed.configId.toLowerCase())) {
    return { ok: false, errors: [`「${parsed.configId}」为内置预设，不允许删除`] }
  }

  const registry = JSON.parse(await fs.readFile(registryPath, 'utf8'))
  if (!Array.isArray(registry.items)) {
    return { ok: false, errors: ['registry.json 格式损坏：缺少 items 数组'] }
  }

  const existingIndex = registry.items.findIndex(
    item => item.id.toLowerCase() === parsed.configId.toLowerCase()
  )
  if (existingIndex < 0) {
    return { ok: false, errors: [`未找到编号为「${parsed.configId}」的配置`] }
  }

  const existing = registry.items[existingIndex]
  const auth = isAuthorizedOwner(existing, submitter, repoOwner)
  if (!auth.allowed) {
    return {
      ok: false,
      errors: [
        auth.unbound
          ? `配置「${existing.id}」尚未绑定作者账号，暂仅仓库管理员可删除`
          : `配置「${existing.id}」属于 @${existing.owner}，他人无权删除`
      ]
    }
  }

  if (existing.sourceType === 'inline' && existing.file) {
    const filePath = path.resolve(filesDir, existing.file)
    if (filePath.startsWith(filesDir + path.sep)) {
      await fs.rm(filePath, { force: true })
    }
  }

  registry.items.splice(existingIndex, 1)
  await fs.writeFile(registryPath, JSON.stringify(registry, null, 2) + '\n', 'utf8')

  return {
    ok: true,
    action: 'deleted',
    item: existing
  }
}
