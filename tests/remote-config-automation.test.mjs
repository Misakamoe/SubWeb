import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import fsSync from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import {
  MAX_CONFIG_BYTES,
  isTrustedSubmitter,
  parseIssueForm,
  processConfigDeletion,
  processConfigSubmission,
  validateExternalConfigUrl,
  validateIniContent
} from '../scripts/lib/remote-config-processor.mjs'

const BUILTIN_REMOTE_CONFIGS = JSON.parse(
  fsSync.readFileSync(new URL('../src/config/builtin-remote-configs.json', import.meta.url), 'utf8')
)

const repoRoot = path.resolve(new URL('..', import.meta.url).pathname)

const SAMPLE_INI = `[custom]
; 示例配置
custom_proxy_group=Proxy\`select\`[]DIRECT\`.*
ruleset=Proxy,https://raw.githubusercontent.com/ACL4SSR/ACL4SSR/master/Clash/Global.list
ruleset=DIRECT,[]MATCH
enable_rule_generator=true
overwrite_original_rules=true
`

function buildIssueBody({
  configId = 'alice-rules',
  label = 'Alice',
  configPayload,
  configContent = `\`\`\`ini\n${SAMPLE_INI}\`\`\``,
  configUrl = ''
} = {}) {
  const payload = configPayload !== undefined
    ? configPayload
    : (configUrl && (!configContent || configContent === '_No response_')
        ? `\`\`\`ini\n${configUrl}\n\`\`\``
        : configContent)

  return [
    '### 配置编号',
    '',
    configId,
    '',
    '### 显示名称',
    '',
    label,
    '',
    '### 配置内容或链接',
    '',
    payload
  ].join('\n')
}

function buildDeleteIssueBody({ configId = 'alice-rules', confirmed = true } = {}) {
  return [
    '### 配置编号',
    '',
    configId,
    '',
    '### 确认操作',
    '',
    `- [${confirmed ? 'X' : ' '}] 确认删除这份配置（删除后网页下拉框将移除该选项）`
  ].join('\n')
}

async function createTempRepo({
  initialItems = [],
  trustedUsers = [
    { login: 'Misakamoe', id: 104571689 },
    { login: 'alice', id: 1001 },
    'bob',
    'mallory'
  ]
} = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'sub-web-config-test-'))
  await fs.mkdir(path.join(dir, 'remote-configs', 'files'), { recursive: true })
  const registry = {
    version: 1,
    rawBaseUrl: 'https://raw.githubusercontent.com/Misakamoe/SubWeb/master/remote-configs/files/',
    items: initialItems
  }
  await fs.writeFile(
    path.join(dir, 'remote-configs', 'registry.json'),
    JSON.stringify(registry, null, 2) + '\n',
    'utf8'
  )
  await fs.writeFile(
    path.join(dir, 'remote-configs', 'trusted-users.json'),
    JSON.stringify({ version: 1, users: trustedUsers }, null, 2) + '\n',
    'utf8'
  )
  return dir
}

test('all managed entries in registry.json are valid and keep YX configs external', async () => {
  const registry = JSON.parse(
    await fs.readFile(path.join(repoRoot, 'remote-configs', 'registry.json'), 'utf8')
  )
  assert.equal(Array.isArray(registry.items), true)
  const seenIds = new Set()
  const seenLabels = new Set()

  for (const item of registry.items) {
    const idKey = item.id.toLowerCase()
    const labelKey = item.label.toLowerCase()
    assert.equal(seenIds.has(idKey), false, `duplicate id: ${item.id}`)
    assert.equal(seenLabels.has(labelKey), false, `duplicate label: ${item.label}`)
    seenIds.add(idKey)
    seenLabels.add(labelKey)

    if (item.sourceType === 'inline') {
      const content = await fs.readFile(path.join(repoRoot, 'remote-configs', 'files', item.file), 'utf8')
      const check = validateIniContent(content)
      assert.equal(check.valid, true, `${item.file}: ${check.message}`)
    } else if (item.sourceType === 'url') {
      const check = validateExternalConfigUrl(item.url)
      assert.equal(check.valid, true, `${item.url}: ${check.message}`)
    } else {
      assert.fail(`unexpected sourceType: ${item.sourceType}`)
    }
  }

  const builtinLabels = BUILTIN_REMOTE_CONFIGS.flatMap(g => g.options.map(o => o.label))
  assert.equal(builtinLabels.includes('YX-ADFull'), true)
  assert.equal(builtinLabels.includes('YX-ADLite'), true)
  assert.equal(builtinLabels.includes('YND'), false)
  assert.equal(builtinLabels.includes('DDJ'), false)
})

test('only trusted accounts or repo owner can submit issues', async () => {
  assert.equal(isTrustedSubmitter({ login: 'stranger', id: 9999 }, 'Misakamoe', [{ login: 'alice', id: 1001 }]), false)
  assert.equal(isTrustedSubmitter({ login: 'Misakamoe', id: 104571689 }, 'Misakamoe', []), true)
  assert.equal(isTrustedSubmitter({ login: 'alice-renamed', id: 1001 }, 'Misakamoe', [{ login: 'alice', id: 1001 }]), true)
  assert.equal(isTrustedSubmitter({ login: 'carol', id: 3003 }, 'Misakamoe', [], 'dave, carol'), true)

  const dir = await createTempRepo({ trustedUsers: [{ login: 'alice', id: 1001 }] })
  try {
    let fetched = false
    const denied = await processConfigSubmission({
      repoRoot: dir,
      issueBody: buildIssueBody({
        configUrl: 'https://raw.githubusercontent.com/stranger/repo/main/a.ini',
        configContent: '_No response_'
      }),
      issueNumber: 1,
      submitter: { login: 'stranger', id: 9999 },
      repoOwner: 'Misakamoe',
      fetchImpl: async () => {
        fetched = true
        return { status: 200, ok: true, text: async () => SAMPLE_INI }
      }
    })
    assert.equal(denied.ok, false)
    assert.match(denied.errors[0], /受信任/)
    assert.equal(fetched, false)

    // 通过 extraTrustedLogins（仓库变量 TRUSTED_CONFIG_USERS）放行
    const viaEnv = await processConfigSubmission({
      repoRoot: dir,
      issueBody: buildIssueBody({ configId: 'carol-cfg', label: 'Carol' }),
      issueNumber: 2,
      submitter: { login: 'carol', id: 3003 },
      repoOwner: 'Misakamoe',
      extraTrustedLogins: 'carol, dave'
    })
    assert.equal(viaEnv.ok, true)
    assert.equal(viaEnv.action, 'added')
  } finally {
    await fs.rm(dir, { recursive: true, force: true })
  }
})

test('unbound configs reject non-admin edits and stay unbound when edited by repo owner', async () => {
  const dir = await createTempRepo({
    initialItems: [
      {
        id: 'DYNSS',
        label: 'YND',
        group: 'Customized',
        sourceType: 'inline',
        file: 'DYNSS.ini',
        owner: null,
        ownerId: null,
        updatedAt: '2026-12-27T00:00:00Z',
        issueNumber: null
      },
      {
        id: 'legacy-bob',
        label: 'LegacyBob',
        group: 'Extra',
        sourceType: 'inline',
        file: 'legacy-bob.ini',
        owner: 'bob',
        ownerId: null,
        updatedAt: '2026-12-27T00:00:00Z',
        issueNumber: null
      }
    ]
  })
  try {
    const blocked = await processConfigSubmission({
      repoRoot: dir,
      issueBody: buildIssueBody({ configId: 'DYNSS', label: 'YND' }),
      issueNumber: 5,
      submitter: { login: 'alice', id: 1001 },
      repoOwner: 'Misakamoe'
    })
    assert.equal(blocked.ok, false)
    assert.match(blocked.errors[0], /尚未绑定作者账号/)

    // 仓库管理员更新未绑定配置时，保持 owner/ownerId 为 null 且保留原分组
    const adminUpdate = await processConfigSubmission({
      repoRoot: dir,
      issueBody: buildIssueBody({ configId: 'DYNSS', label: 'YND' }),
      issueNumber: 6,
      submitter: { login: 'Misakamoe', id: 104571689 },
      repoOwner: 'Misakamoe'
    })
    assert.equal(adminUpdate.ok, true)
    assert.equal(adminUpdate.item.owner, null)
    assert.equal(adminUpdate.item.ownerId, null)
    assert.equal(adminUpdate.item.group, 'Customized')

    // 仅填写 owner 用户名、未填 ownerId 的配置，原作者首次更新时自动补全不可变 ownerId
    const bobUpdate = await processConfigSubmission({
      repoRoot: dir,
      issueBody: buildIssueBody({ configId: 'legacy-bob', label: 'LegacyBob' }),
      issueNumber: 7,
      submitter: { login: 'bob', id: 2003 },
      repoOwner: 'Misakamoe'
    })
    assert.equal(bobUpdate.ok, true)
    assert.equal(bobUpdate.item.owner, 'bob')
    assert.equal(bobUpdate.item.ownerId, 2003)
  } finally {
    await fs.rm(dir, { recursive: true, force: true })
  }
})

test('parseIssueForm preserves backticks and ### comments inside fenced INI content and defaults group to Extra', () => {
  const trickyIni = `[custom]\n### 显示名称\ncustom_proxy_group=Node\`select\`.*\nruleset=Node,[]MATCH`
  const body = buildIssueBody({
    configContent: `\`\`\`ini\n${trickyIni}\n\`\`\``
  })
  const parsed = parseIssueForm(body)
  assert.equal(parsed.configId, 'alice-rules')
  assert.equal(parsed.label, 'Alice')
  assert.equal(parsed.group, 'Extra')
  assert.equal(parsed.sourceType, 'inline')
  assert.equal(parsed.configUrl, '')
  assert.equal(parsed.configContent, trickyIni)
})

test('inline submission adds file, updates only for same ownerId (even after rename), and blocks others', async () => {
  const dir = await createTempRepo()
  try {
    const added = await processConfigSubmission({
      repoRoot: dir,
      issueBody: buildIssueBody(),
      issueNumber: 10,
      submitter: { login: 'alice', id: 1001 },
      repoOwner: 'Misakamoe',
      now: '2026-12-27T10:00:00Z'
    })
    assert.equal(added.ok, true)
    assert.equal(added.action, 'added')
    assert.equal(added.item.group, 'Extra')
    assert.equal(added.item.ownerId, 1001)
    assert.equal(
      await fs.readFile(path.join(dir, 'remote-configs', 'files', 'alice-rules.ini'), 'utf8'),
      SAMPLE_INI
    )

    // 另一受信任用户（包括修改大小写尝试碰撞）不得覆盖已有配置
    const hijack = await processConfigSubmission({
      repoRoot: dir,
      issueBody: buildIssueBody({ configId: 'ALICE-RULES', label: 'Hijacked' }),
      issueNumber: 11,
      submitter: { login: 'mallory', id: 2002 },
      repoOwner: 'Misakamoe'
    })
    assert.equal(hijack.ok, false)
    assert.match(hijack.errors[0], /无权覆盖/)

    // 另一受信任用户不得抢占同名显示标签（忽略大小写）
    const labelDup = await processConfigSubmission({
      repoRoot: dir,
      issueBody: buildIssueBody({ configId: 'bob-rules', label: 'alice' }),
      issueNumber: 12,
      submitter: { login: 'bob', id: 2003 },
      repoOwner: 'Misakamoe'
    })
    assert.equal(labelDup.ok, false)
    assert.match(labelDup.errors[0], /显示名称/)

    // 原作者改名后凭相同 ownerId 仍可更新自己的配置
    const updatedIni = SAMPLE_INI + '; updated\n'
    const updated = await processConfigSubmission({
      repoRoot: dir,
      issueBody: buildIssueBody({
        configId: 'ALICE-RULES',
        label: 'Alice-v2',
        configContent: `\`\`\`ini\n${updatedIni}\`\`\``
      }),
      issueNumber: 13,
      submitter: { login: 'alice-renamed', id: 1001 },
      repoOwner: 'Misakamoe',
      now: '2026-12-27T11:00:00Z'
    })
    assert.equal(updated.ok, true)
    assert.equal(updated.action, 'updated')
    assert.equal(updated.item.id, 'alice-rules')
    assert.equal(updated.item.group, 'Extra')
    assert.equal(updated.item.owner, 'alice-renamed')
    assert.equal(updated.item.label, 'Alice-v2')

    // 完全相同内容再次提交返回 unchanged
    const same = await processConfigSubmission({
      repoRoot: dir,
      issueBody: buildIssueBody({
        configId: 'alice-rules',
        label: 'Alice-v2',
        configContent: `\`\`\`ini\n${updatedIni}\`\`\``
      }),
      issueNumber: 14,
      submitter: { login: 'alice-renamed', id: 1001 },
      repoOwner: 'Misakamoe'
    })
    assert.equal(same.ok, true)
    assert.equal(same.action, 'unchanged')

    // 仓库管理员可以协助维护他人配置，同时保留原作者归属
    const adminEdit = await processConfigSubmission({
      repoRoot: dir,
      issueBody: buildIssueBody({
        configId: 'alice-rules',
        label: 'Alice-v3',
        configContent: `\`\`\`ini\n${updatedIni}\`\`\``
      }),
      issueNumber: 15,
      submitter: { login: 'Misakamoe', id: 104571689 },
      repoOwner: 'Misakamoe'
    })
    assert.equal(adminEdit.ok, true)
    assert.equal(adminEdit.item.owner, 'alice-renamed')
    assert.equal(adminEdit.item.ownerId, 1001)
  } finally {
    await fs.rm(dir, { recursive: true, force: true })
  }
})

test('url mode validates remote host/redirects and cleans up old inline file on mode switch', async () => {
  const dir = await createTempRepo()
  try {
    const first = await processConfigSubmission({
      repoRoot: dir,
      issueBody: buildIssueBody(),
      issueNumber: 20,
      submitter: { login: 'alice', id: 1001 },
      repoOwner: 'Misakamoe'
    })
    assert.equal(first.ok, true)

    const mockFetch = async url => {
      if (url === 'https://gist.githubusercontent.com/alice/123/raw/my.ini') {
        return {
          status: 302,
          ok: false,
          headers: new Headers({ location: 'https://gist.githubusercontent.com/alice/123/raw/rev1/my.ini' })
        }
      }
      if (url === 'https://gist.githubusercontent.com/alice/123/raw/rev1/my.ini') {
        return { status: 200, ok: true, text: async () => SAMPLE_INI }
      }
      return { status: 404, ok: false, text: async () => 'not found' }
    }

    const switched = await processConfigSubmission({
      repoRoot: dir,
      issueBody: buildIssueBody({
        configUrl: 'https://gist.githubusercontent.com/alice/123/raw/my.ini',
        configContent: '_No response_'
      }),
      issueNumber: 21,
      submitter: { login: 'alice', id: 1001 },
      repoOwner: 'Misakamoe',
      fetchImpl: mockFetch
    })
    assert.equal(switched.ok, true)
    assert.equal(switched.action, 'updated')
    assert.equal(switched.item.sourceType, 'url')
    await assert.rejects(fs.access(path.join(dir, 'remote-configs', 'files', 'alice-rules.ini')))

    // 合并后的单框同时兼容直接贴链接（自动识别为 url）和粘贴配置正文
    const parsedUrlPayload = parseIssueForm(buildIssueBody({
      configPayload: '```ini\nhttps://raw.githubusercontent.com/bob/repo/main/a.txt\n```'
    }))
    assert.equal(parsedUrlPayload.sourceType, 'url')
    assert.equal(parsedUrlPayload.configUrl, 'https://raw.githubusercontent.com/bob/repo/main/a.txt')
    assert.equal(parsedUrlPayload.configContent, '')

    const evilRedirectFetch = async () => ({
      status: 302,
      ok: false,
      headers: new Headers({ location: 'https://evil.example/payload.ini' })
    })
    const blocked = await processConfigSubmission({
      repoRoot: dir,
      issueBody: buildIssueBody({
        configId: 'bob-url',
        label: 'BobUrl',
        configUrl: 'https://raw.githubusercontent.com/bob/repo/main/a.ini',
        configContent: '_No response_'
      }),
      issueNumber: 22,
      submitter: { login: 'bob', id: 2002 },
      repoOwner: 'Misakamoe',
      fetchImpl: evilRedirectFetch
    })
    assert.equal(blocked.ok, false)
    assert.match(blocked.errors[0], /白名单/)
  } finally {
    await fs.rm(dir, { recursive: true, force: true })
  }
})

test('built-in presets cannot be overwritten while trusted users have no count cap', async () => {
  const dir = await createTempRepo()
  try {
    for (const [configId, label] of [
      ['basic', 'Any'],
      ['Custom', 'Any'],
      ['adlite', 'Any'],
      ['safe-id', 'Misaka'],
      ['safe-id', 'YX-ADFull']
    ]) {
      const res = await processConfigSubmission({
        repoRoot: dir,
        issueBody: buildIssueBody({ configId, label }),
        issueNumber: 30,
        submitter: { login: 'alice', id: 1001 },
        repoOwner: 'Misakamoe'
      })
      assert.equal(res.ok, false, `should reject ${configId}/${label}`)
    }

    for (let i = 1; i <= 8; i++) {
      const res = await processConfigSubmission({
        repoRoot: dir,
        issueBody: buildIssueBody({ configId: `cfg-${i}`, label: `Cfg ${i}` }),
        issueNumber: 30 + i,
        submitter: { login: 'alice', id: 1001 },
        repoOwner: 'Misakamoe'
      })
      assert.equal(res.ok, true)
    }
  } finally {
    await fs.rm(dir, { recursive: true, force: true })
  }
})

test('security validators reject SSRF, LFI, script directives, traversal, and oversized configs', () => {
  const badUrls = [
    'http://raw.githubusercontent.com/a/b/main/c.ini',
    'https://evil.example/c.ini',
    'https://127.0.0.1/c.ini',
    'https://user:pass@raw.githubusercontent.com/a/b/main/c.ini',
    'https://raw.githubusercontent.com:8443/a/b/main/c.ini',
    'https://raw.githubusercontent.com/a/b/main/c.html',
    'https://raw.githubusercontent.com/a/b/main/c.js',
    'https://raw.githubusercontent.com/a/../secret.ini'
  ]
  for (const url of badUrls) {
    assert.equal(validateExternalConfigUrl(url).valid, false, url)
  }

  for (const url of [
    'https://raw.githubusercontent.com/user/repo/main/config.ini',
    'https://raw.githubusercontent.com/user/repo/main/config.txt',
    'https://gist.githubusercontent.com/user/abc123/raw/config.conf'
  ]) {
    assert.equal(validateExternalConfigUrl(url).valid, true, url)
  }

  const badInis = [
    '[common]\napi_access_token=abc\n[custom]\nruleset=DIRECT,[]MATCH',
    '[custom]\nclash_rule_base=/etc/passwd\nruleset=DIRECT,[]MATCH',
    '[custom]\nclash_rule_base=file:///etc/passwd\nruleset=DIRECT,[]MATCH',
    '[custom]\nruleset=DIRECT,rules/Local.list',
    '[custom]\nruleset=DIRECT,http://127.0.0.1:25500/version',
    '[custom]\nruleset=DIRECT,https://169.254.169.254/latest/meta-data/',
    '[custom]\nruleset=DIRECT,https://myurls-redis/dump',
    '[custom]\nruleset=DIRECT,https://sub.localhost/a.list',
    '[custom]\nscript_path=/tmp/pwn.js\nruleset=DIRECT,[]MATCH',
    '[custom]\n; <script>alert(1)</script>\nruleset=DIRECT,[]MATCH',
    '[custom]\n; no rules at all',
    '[custom]\n' + 'ruleset=DIRECT,[]MATCH\n'.repeat(Math.ceil(MAX_CONFIG_BYTES / 20))
  ]
  for (const ini of badInis) {
    assert.equal(validateIniContent(ini).valid, false, ini.slice(0, 60))
  }

  // 验证用户实际提交的 .txt 风格（含中文分组与注释掉的 clash_rule_base）可通过校验
  const realTxtConfig = `[custom]
;不要随意改变关键字，否则会导致出错
;acl4SSR规则
ruleset=全球直连,https://raw.githubusercontent.com/ACL4SSR/ACL4SSR/master/Clash/LocalAreaNetwork.list
ruleset=全球直连,[]GEOIP,CN
ruleset=漏网之鱼,[]FINAL
custom_proxy_group=节点选择\`select\`[]自动选择\`[]DIRECT
custom_proxy_group=自动选择\`url-test\`.*\`http://www.gstatic.com/generate_204\`300,,50
enable_rule_generator=true
overwrite_original_rules=true
;clash_rule_base=https://raw.githubusercontent.com/ACL4SSR/ACL4SSR/master/Clash/GeneralClashConfig.yml
;luck
`
  assert.equal(validateIniContent(realTxtConfig).valid, true)
})

test('delete flow enforces trust, ownership, confirmation, built-in protection, and removes inline files', async () => {
  const dir = await createTempRepo({
    initialItems: [
      {
        id: 'DYNSS',
        label: 'YND',
        group: 'Customized',
        sourceType: 'inline',
        file: 'DYNSS.ini',
        owner: null,
        ownerId: null,
        updatedAt: '2026-12-27T00:00:00Z',
        issueNumber: null
      }
    ]
  })
  try {
    // 先创建 alice 的 inline 配置
    const created = await processConfigSubmission({
      repoRoot: dir,
      issueBody: buildIssueBody({ configId: 'alice-del', label: 'AliceDel' }),
      issueNumber: 50,
      submitter: { login: 'alice', id: 1001 },
      repoOwner: 'Misakamoe'
    })
    assert.equal(created.ok, true)

    // 未勾选确认不能删
    const unconfirmed = await processConfigDeletion({
      repoRoot: dir,
      issueBody: buildDeleteIssueBody({ configId: 'alice-del', confirmed: false }),
      submitter: { login: 'alice', id: 1001 },
      repoOwner: 'Misakamoe'
    })
    assert.equal(unconfirmed.ok, false)

    // 他人不能删 alice 的配置
    const otherUser = await processConfigDeletion({
      repoRoot: dir,
      issueBody: buildDeleteIssueBody({ configId: 'alice-del' }),
      submitter: { login: 'bob', id: 2003 },
      repoOwner: 'Misakamoe'
    })
    assert.equal(otherUser.ok, false)
    assert.match(otherUser.errors[0], /无权删除/)

    // 内置预设与未绑定配置不允许普通信任用户删除
    const builtinDel = await processConfigDeletion({
      repoRoot: dir,
      issueBody: buildDeleteIssueBody({ configId: 'basic' }),
      submitter: { login: 'alice', id: 1001 },
      repoOwner: 'Misakamoe'
    })
    assert.equal(builtinDel.ok, false)
    assert.match(builtinDel.errors[0], /内置预设/)

    const unboundDel = await processConfigDeletion({
      repoRoot: dir,
      issueBody: buildDeleteIssueBody({ configId: 'DYNSS' }),
      submitter: { login: 'alice', id: 1001 },
      repoOwner: 'Misakamoe'
    })
    assert.equal(unboundDel.ok, false)
    assert.match(unboundDel.errors[0], /尚未绑定/)

    // 原作者本人可删除自己的配置并清理对应 .ini 文件
    const deleted = await processConfigDeletion({
      repoRoot: dir,
      issueBody: buildDeleteIssueBody({ configId: 'ALICE-DEL' }),
      submitter: { login: 'alice-renamed', id: 1001 },
      repoOwner: 'Misakamoe'
    })
    assert.equal(deleted.ok, true)
    assert.equal(deleted.action, 'deleted')
    assert.equal(deleted.item.id, 'alice-del')
    await assert.rejects(fs.access(path.join(dir, 'remote-configs', 'files', 'alice-del.ini')))

    const registryAfter = JSON.parse(await fs.readFile(path.join(dir, 'remote-configs', 'registry.json'), 'utf8'))
    assert.equal(registryAfter.items.some(item => item.id === 'alice-del'), false)

    // 仓库管理员可以删除未绑定配置
    const adminDel = await processConfigDeletion({
      repoRoot: dir,
      issueBody: buildDeleteIssueBody({ configId: 'DYNSS' }),
      submitter: { login: 'Misakamoe', id: 104571689 },
      repoOwner: 'Misakamoe'
    })
    assert.equal(adminDel.ok, true)
    assert.equal(adminDel.action, 'deleted')
  } finally {
    await fs.rm(dir, { recursive: true, force: true })
  }
})
