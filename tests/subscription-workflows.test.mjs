import assert from 'node:assert/strict'
import fs from 'node:fs'
import { after, test } from 'node:test'
import { createServer } from 'vite'

const server = await createServer({ server: { middlewareMode: true, ws: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] }, appType: 'custom' })
after(() => server.close())
const { default: page } = await server.ssrLoadModule('/src/views/Subconverter.vue')

const { useSubscription, createSubscriptionForm } = await server.ssrLoadModule('/src/composables/useSubscription.js')
const { useGeneratedLinks } = await server.ssrLoadModule('/src/composables/useGeneratedLinks.js')
const { ConfigUploadService } = await server.ssrLoadModule('/src/services/configUploadService.js')
const { ShortUrlService } = await server.ssrLoadModule('/src/services/shortUrlService.js')
const { BackendService } = await server.ssrLoadModule('/src/services/backendService.js')
const { RemoteConfigService } = await server.ssrLoadModule('/src/services/remoteConfigService.js')
const { CLIENT_TYPES, getClientImport } = await server.ssrLoadModule('/src/config/client-types.js')
const { toBackendUrl } = await server.ssrLoadModule('/src/config/constants.js')
const { makeUrl, parseUrl } = useSubscription('https://default.example/sub?')


function createPage() {
  const vm = {
    ...page.data(),
    messages: [],
    $message: { success() {}, warning() {}, error() {} }
  }
  for (const [name, method] of Object.entries(page.methods)) vm[name] = method.bind(vm)
  for (const [name, computed] of Object.entries(page.computed)) {
    Object.defineProperty(vm, name, { get: () => computed.call(vm) })
  }
  vm.$message.error = message => vm.messages.push(message)
  vm.copyToClipboard = async () => true
  vm.form.clientType = 'clash'
  vm.form.customBackend = 'https://converter.example/sub?'
  vm.form.sourceSubUrl = 'https://source.example/A'
  vm.shortUrlApi = 'https://short.example/short'
  vm.configUploadApi = 'https://upload.example/upload'
  return vm
}

const importedUrl = 'https://converter.example/sub?target=clash&url=https%3A%2F%2Fsource.example%2FA'

test('custom defaults use BASIC without forcing transport or expanding rules', () => {
  const vm = createPage()
  const registry = JSON.parse(fs.readFileSync(new URL('../remote-configs/registry.json', import.meta.url), 'utf8'))
  const expectedGroups = [
    ['Universal', 'BASIC'],
    ['Customized', 'Misaka', 'YX-ADFull'],
    ['Extra', 'ADLite', 'YX-ADLite']
  ]
  const groupIndex = new Map(expectedGroups.map((entry, idx) => [entry[0], idx]))
  for (const item of registry.items) {
    let idx = groupIndex.get(item.group)
    if (idx === undefined) {
      idx = expectedGroups.length
      groupIndex.set(item.group, idx)
      expectedGroups.push([item.group])
    }
    expectedGroups[idx].push(item.label)
  }
  assert.deepEqual(vm.options.remoteConfig.map(group => [group.label, ...group.options.map(option => option.label)]), expectedGroups)
  for (const group of vm.options.remoteConfig) {
    for (const option of group.options) {
      const parsed = new URL(option.value)
      assert.equal(parsed.protocol, 'https:')
      assert.match(parsed.pathname, /\.(ini|txt|conf)$/i)
    }
  }
  assert.equal(vm.advanced, '2')
  assert.equal(vm.form.remoteConfig, 'https://gist.githubusercontent.com/Misakamoe/f9eb77a91fd1a582cedf13e362123cf6/raw/Basic.ini')
  assert.equal(vm.form.remoteConfig, vm.options.remoteConfig[0].options[0].value)
  assert.equal(vm.form.udp, null)
  assert.equal(vm.form.tfo, null)
  assert.equal(Object.hasOwn(vm.form, 'fdn'), false)
  assert.equal(vm.form.expand, false)
  vm.makeUrlClick()
  const params = new URL(vm.customSubUrl).searchParams
  assert.equal(params.get('config'), vm.form.remoteConfig)
  assert.equal(params.has('udp'), false)
  assert.equal(params.has('tfo'), false)
  assert.equal(params.has('fdn'), false)
  assert.equal(params.has('list'), false)
  assert.equal(params.has('sort'), false)
  assert.equal(params.has('new_name'), false)
  assert.equal(params.get('emoji'), 'true')
  assert.equal(params.get('scv'), 'true')
  assert.equal(params.get('insert'), 'false')
  assert.equal(params.get('expand'), 'false')
})

test('simplified defaults round trip and keep modern Clash fields when expansion is enabled later', () => {
  const form = createSubscriptionForm()
  Object.assign(form, { clientType: 'clash', sourceSubUrl: 'ss://example' })
  const url = makeUrl(form, '2', [])
  const parsed = parseUrl(url)
  assert.equal(parsed.form.nodeList, false)
  assert.equal(parsed.form.sort, false)
  assert.equal(parsed.form.new_name, true)
  assert.equal(makeUrl(parsed.form, '2', parsed.customParams), url)
  parsed.form.expand = true
  const expanded = new URL(makeUrl(parsed.form, '2', parsed.customParams))
  assert.equal(expanded.searchParams.get('expand'), 'true')
  assert.equal(expanded.searchParams.get('new_name'), 'true')
})

test('enabled options and explicit custom defaults are not omitted', () => {
  const form = createSubscriptionForm()
  Object.assign(form, { clientType: 'clash', sourceSubUrl: 'ss://example', nodeList: true, sort: true })
  const enabled = new URL(makeUrl(form, '2', []))
  assert.equal(enabled.searchParams.get('list'), 'true')
  assert.equal(enabled.searchParams.get('sort'), 'true')
  const explicit = new URL(makeUrl(form, '2', [
    { name: 'list', value: 'false' },
    { name: 'sort', value: 'false' },
    { name: 'new_name', value: 'true' }
  ]))
  for (const [name, value] of [['list', 'false'], ['sort', 'false'], ['new_name', 'true']]) {
    assert.deepEqual(explicit.searchParams.getAll(name), [value])
  }
})

test('field-name omission uses the final target and expansion after custom overrides', () => {
  const form = createSubscriptionForm()
  Object.assign(form, { clientType: 'clash', sourceSubUrl: 'ss://example' })
  const expanded = new URL(makeUrl(form, '2', [{ name: 'expand', value: 'true' }]))
  assert.equal(expanded.searchParams.get('new_name'), 'true')
  const otherTarget = new URL(makeUrl(form, '2', [{ name: 'target', value: 'surge' }]))
  assert.equal(otherTarget.searchParams.get('new_name'), 'true')
  const numericFalse = new URL(makeUrl(form, '2', [{ name: 'expand', value: '0' }]))
  assert.equal(numericFalse.searchParams.get('new_name'), null)
  form.new_name = false
  const legacy = new URL(makeUrl(form, '2', []))
  assert.equal(legacy.searchParams.get('new_name'), 'false')
})

test('omitting false defaults removes conflicting values from the backend base URL', () => {
  const form = createSubscriptionForm()
  Object.assign(form, {
    clientType: 'clash', sourceSubUrl: 'ss://example',
    customBackend: 'https://converter.example/sub?list=true&sort=true&new_name=false&token=test'
  })
  const params = new URL(makeUrl(form, '2', [])).searchParams
  assert.equal(params.has('list'), false)
  assert.equal(params.has('sort'), false)
  assert.equal(params.has('new_name'), false)
  assert.equal(params.get('token'), 'test')
})

test('importing without rules clears the custom default instead of adding it', async () => {
  const vm = createPage()
  assert.notEqual(vm.form.remoteConfig, '')
  vm.loadConfig = importedUrl
  await vm.confirmLoadConfig()
  assert.equal(vm.form.remoteConfig, '')
  assert.equal(vm.form.udp, null)
  assert.equal(vm.form.tfo, null)
  vm.makeUrlClick()
  assert.equal(new URL(vm.customSubUrl).searchParams.has('config'), false)
  assert.equal(new URL(vm.customSubUrl).searchParams.has('udp'), false)
  assert.equal(new URL(vm.customSubUrl).searchParams.has('tfo'), false)
})

test('client menu keeps the six selected configuration clients', () => {
  assert.deepEqual(Object.values(CLIENT_TYPES), ['clash', 'singbox', 'surge&ver=4', 'quanx', 'loon', 'surfboard'])
})

test('custom parameters override built-ins, backend query values, and earlier entries', () => {
  const vm = createPage()
  vm.form.customBackend = 'https://converter.example/sub?target=trojan&token=old&token=older'
  vm.form.tfo = false
  vm.customParams = [
    { name: 'tfo', value: 'true' },
    { name: 'scv', value: 'false' },
    { name: 'target', value: 'surge' },
    { name: 'token', value: 'new' },
    { name: 'extra', value: 'first' },
    { name: 'extra', value: '' }
  ]
  vm.makeUrlClick()
  const params = new URL(vm.customSubUrl).searchParams
  for (const [name, value] of [['tfo', 'true'], ['scv', 'false'], ['target', 'surge'], ['token', 'new'], ['extra', '']]) {
    assert.deepEqual(params.getAll(name), [value])
  }
})

test('removed filter option remains an explicit custom parameter when imported', () => {
  const result = parseUrl(importedUrl + '&fdn=1')
  assert.equal(Object.hasOwn(result.form, 'fdn'), false)
  assert.deepEqual(result.customParams, [{ name: 'fdn', value: '1' }])
  assert.equal(new URL(makeUrl(result.form, '2', result.customParams)).searchParams.get('fdn'), '1')
})

for (const [udp, expand] of [['true', 'false'], ['false', 'true']]) {
  test(`import preserves UDP ${udp} and rule expansion ${expand}`, async () => {
    const vm = createPage()
    vm.loadConfig = importedUrl + '&udp=' + udp + '&expand=' + expand
    await vm.confirmLoadConfig()
    assert.equal(vm.form.udp, udp === 'true')
    assert.equal(vm.form.expand, expand === 'true')
    vm.makeUrlClick()
    const params = new URL(vm.customSubUrl).searchParams
    assert.equal(params.get('udp'), udp)
    assert.equal(params.get('expand'), expand)
  })
}

test('invalid import leaves the current form unchanged', async () => {
  const vm = createPage()
  const original = structuredClone(vm.form)
  vm.loadConfig = 'https://other.example/sub?target=surge'
  await vm.confirmLoadConfig()
  assert.deepEqual(vm.form, original)
})

test('generating B invalidates the short link for A', async () => {
  const vm = createPage()
  vm.$axios = { post: async () => ({ data: { Code: 1, ShortUrl: 'https://short.example/A' } }) }
  vm.makeUrlClick()
  await vm.makeShortUrlClick()
  vm.form.sourceSubUrl = 'https://source.example/B'
  vm.makeUrlClick()
  assert.equal(vm.curtomShortSubUrl, '')
})


function deferred() {
  let resolve, reject
  const promise = new Promise((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

for (const field of ['udp', 'tfo']) {
  test(`${field} preserves backend true, false, and unspecified states`, () => {
    for (const [input, expected] of [[null, null], ['true', true], ['false', false], ['1', true], ['0', false], ['2', true], ['undef', null], ['01', null]]) {
      const result = parseUrl(importedUrl + (input === null ? '' : '&' + field + '=' + input))
      assert.equal(result.success, true)
      assert.equal(result.form[field], expected)
      const output = makeUrl(result.form, '2', result.customParams)
      assert.equal(new URL(output).searchParams.get(field), expected === null ? null : String(expected))
    }
  })
}

test('round trip preserves Surge settings and the last value of repeated custom keys', () => {
  const form = createSubscriptionForm()
  Object.assign(form, {
    clientType: 'surge&ver=3',
    sourceSubUrl: 'https://source.example/A?a=1&b=2\r\nss://example',
    remoteConfig: 'https://config.example/test?token=a+b',
    excludeRemarks: '香港|日本',
    includeRemarks: 'a & b',
    filename: '节点 #1',
    emoji: false,
    scv: false,
    expand: false,
    udp: false,
    insert: true
  })
  form.tpl.surge.doh = true
  const customParams = [{ name: 'extra', value: 'a+b' }, { name: 'extra', value: '' }]
  const url = makeUrl(form, '2', customParams)
  assert.equal(new URL(url).searchParams.get('url'), 'https://source.example/A?a=1&b=2|ss://example')
  const result = parseUrl(url)
  assert.equal(result.success, true)
  assert.equal(result.form.clientType, form.clientType)
  for (const field of ['remoteConfig', 'excludeRemarks', 'includeRemarks', 'filename', 'emoji', 'scv', 'expand', 'udp', 'insert']) {
    assert.equal(result.form[field], form[field], field)
  }
  assert.equal(result.form.tpl.surge.doh, true)
  assert.deepEqual(result.customParams, [{ name: 'extra', value: '' }])
  assert.equal(makeUrl(result.form, '2', result.customParams), url)
})

test('Clash template flags and legacy names survive a round trip', () => {
  const result = parseUrl(importedUrl + '&clash.doh=true&new_name=false')
  const output = new URL(makeUrl(result.form, '2', []))
  assert.equal(output.searchParams.get('clash.doh'), 'true')
  assert.equal(output.searchParams.get('new_name'), 'false')
})

test('basic generation includes only source, target, version, and insert', () => {
  const form = createSubscriptionForm()
  Object.assign(form, { sourceSubUrl: 'ss://example', clientType: 'surge&ver=4', udp: true, remoteConfig: 'https://config.example/' })
  const params = new URL(makeUrl(form, '1', [{ name: 'x', value: 'y' }])).searchParams
  assert.deepEqual([...params.keys()], ['target', 'ver', 'url', 'insert'])
})

test('missing boolean options preserve import semantics and text fields remain strings', () => {
  const { form } = parseUrl(importedUrl)
  assert.equal(form.emoji, false)
  assert.equal(form.scv, false)
  assert.equal(form.expand, false)
  assert.equal(form.new_name, false)
  assert.equal(form.remoteConfig, '')
  const other = parseUrl(importedUrl).form
  form.tpl.clash.doh = true
  assert.equal(other.tpl.clash.doh, false)
})

test('invalid import never replaces form or custom parameter state', async () => {
  for (const url of ['', 'broken', 'ftp://example/sub?target=clash&url=ss://example', importedUrl.replace('target=clash', 'target='), importedUrl.replace('url=https%3A%2F%2Fsource.example%2FA', 'url=%20')]) {
    const vm = createPage()
    const form = vm.form
    const custom = vm.customParams
    custom.push({ name: 'original', value: 'value' })
    vm.loadConfig = url
    assert.equal(await vm.confirmLoadConfig(), false, url)
    assert.equal(vm.form, form)
    assert.equal(vm.customParams, custom)
    assert.equal(vm.parsing, false)
  }
})

test('generation validates required values and chooses the configured backend internally', () => {
  const form = createSubscriptionForm()
  assert.equal(makeUrl(form, '2', []), '')
  Object.assign(form, { clientType: 'clash', sourceSubUrl: '  ' })
  assert.equal(makeUrl(form, '2', []), '')
  form.sourceSubUrl = 'ss://example'
  assert.equal(new URL(makeUrl(form, '2', [])).origin, 'https://default.example')
  form.customBackend = 'https://custom.example/sub?token=x'
  const output = new URL(makeUrl(form, '2', []))
  assert.equal(output.origin, 'https://custom.example')
  assert.equal(output.searchParams.get('token'), 'x')
  assert.equal(output.searchParams.get('target'), 'clash')
  for (const backend of ['not a URL', 'javascript:alert(1)', 'ftp://example/sub']) {
    form.customBackend = backend
    assert.equal(makeUrl(form, '2', []), '')
  }
})

test('late response for A cannot replace B or end B’s pending state', async () => {
  const links = useGeneratedLinks()
  const a = deferred(), b = deferred()
  links.setLongUrl('A')
  const pendingA = links.shorten(() => a.promise)
  links.setLongUrl('B')
  const pendingB = links.shorten(() => b.promise)
  a.resolve('short A')
  assert.equal(await pendingA, null)
  assert.equal(links.importUrl, 'B')
  assert.equal(links.pending, true)
  b.resolve('short B')
  assert.equal(await pendingB, 'short B')
  assert.equal(links.importUrl, 'short B')
  assert.equal(links.pending, false)
})

test('obsolete errors are ignored; current failures reset pending and allow retry', async () => {
  const links = useGeneratedLinks()
  const a = deferred()
  links.setLongUrl('A')
  const pending = links.shorten(() => a.promise)
  links.setLongUrl('B')
  a.reject(new Error('old error'))
  assert.equal(await pending, null)
  await assert.rejects(links.shorten(async () => { throw new Error('current error') }), /current error/)
  assert.equal(links.pending, false)
  assert.equal(links.importUrl, 'B')
  await links.shorten(async () => 'short B')
  assert.equal(links.importUrl, 'short B')
})

test('duplicate shorten action does not dispatch another request', async () => {
  const links = useGeneratedLinks()
  const request = deferred()
  let calls = 0
  const shorten = () => { calls++; return request.promise }
  links.setLongUrl('A')
  const pending = links.shorten(shorten)
  assert.equal(await links.shorten(shorten), null)
  assert.equal(calls, 1)
  request.resolve('short A')
  await pending
})

test('page imports the new long link after regeneration', async () => {
  const vm = createPage()
  vm.$axios = { post: async () => ({ data: { Code: 1, ShortUrl: 'https://short.example/A' } }) }
  vm.makeUrlClick()
  await vm.makeShortUrlClick()
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window')
  let opened
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { open: url => { opened = url } } })
  try {
    vm.importToClient()
    assert.equal(new URL(opened).searchParams.get('url'), 'https://short.example/A')
    vm.form.sourceSubUrl = 'https://source.example/B'
    vm.makeUrlClick()
    vm.importToClient()
    assert.equal(new URL(opened).searchParams.get('url'), vm.customSubUrl)
  } finally {
    if (previous) Object.defineProperty(globalThis, 'window', previous)
    else delete globalThis.window
  }
})

for (const [target, nodeList, protocol, host, path, query] of [
  ['clash', false, 'clash:', 'install-config', '', 'url'],
  ['singbox', false, 'sing-box:', 'import-remote-profile', '', 'url'],
  ['surge', false, 'surge:', '', '/install-config', 'url'],
  ['quanx', true, 'quantumult-x:', '', '/add-resource', 'remote-resource'],
  ['loon', false, 'loon:', 'import', '', 'sub'],
  ['loon', true, 'loon:', 'import', '', 'nodelist'],
  ['surfboard', false, 'surfboard:', '', '/install-config', 'url']
]) {
  test(`${target} ${nodeList ? 'node list' : 'profile'} uses its verified import protocol`, () => {
    const generated = new URL(importedUrl)
    generated.searchParams.set('target', target)
    generated.searchParams.set('list', String(nodeList))
    generated.searchParams.set('filename', '配置 #1 & A')
    const payload = 'https://short.example/a?token=a%2Bb&x=c%26d#section'
    const result = getClientImport(generated.toString(), payload)
    assert.equal(result.hint, '')
    const uri = new URL(result.href)
    assert.equal(uri.protocol, protocol)
    assert.equal(uri.host, host)
    assert.equal(uri.pathname, path)
    if (target === 'quanx') {
      assert.deepEqual(JSON.parse(uri.searchParams.get(query)), { server_remote: [payload] })
    } else {
      assert.equal(uri.searchParams.get(query), payload)
    }
    if (target === 'singbox') assert.equal(decodeURIComponent(uri.hash.slice(1)), '配置 #1 & A')
    assert.equal(getClientImport(generated.toString(), 'javascript:alert(1)').href, getClientImport(generated.toString()).href)
  })
}

test('unsupported, ambiguous, and mismatched outputs never become Clash imports', () => {
  const cases = [
    '', 'invalid', 'javascript:alert(1)',
    'ftp://example/sub?target=clash',
    'https://example/sub',
    importedUrl + '&target=surge',
    importedUrl + '&list=true&list=false',
    importedUrl + '&list=unknown',
    ...['ss', 'clashr', 'auto', 'constructor'].map(target => importedUrl.replace('target=clash', 'target=' + target)),
    ...['clash', 'singbox', 'surge', 'surfboard'].map(target => importedUrl.replace('target=clash', 'target=' + target) + '&list=true'),
    importedUrl.replace('target=clash', 'target=quanx') + '&list=false'
  ]
  for (const url of cases) assert.equal(getClientImport(url).href, '', url)
  assert.match(getClientImport(importedUrl.replace('target=clash', 'target=quanx') + '&list=1').href, /^quantumult-x:\/\/\/add-resource/)
})

test('import action follows the generated target including custom overrides, not later form edits', () => {
  const vm = createPage()
  vm.customParams = [{ name: 'target', value: 'singbox' }]
  vm.makeUrlClick()
  assert.match(vm.clientImport.href, /^sing-box:\/\/import-remote-profile/)
  vm.form.clientType = 'surge&ver=4'
  assert.match(vm.clientImport.href, /^sing-box:\/\/import-remote-profile/)
  vm.customParams = [{ name: 'target', value: 'auto' }]
  vm.makeUrlClick()
  assert.equal(vm.clientImport.href, '')
  assert.equal(vm.importToClient(), false)
  assert.match(vm.messages.at(-1), /暂无一键导入/)
})

for (const mode of ['success', 'false', 'throw']) {
  test(`upload retains URL when clipboard outcome is ${mode}`, async () => {
    let copiedUrl
    const axios = { post: async (endpoint, body) => {
      assert.equal(body.content, 'configuration')
      return { data: { code: 0, data: { url: 'https://config.example/result' } } }
    } }
    const result = await ConfigUploadService.uploadConfig(axios, 'configuration', async url => {
      copiedUrl = url
      if (mode === 'throw') throw new Error('clipboard denied')
      return mode === 'success'
    }, 'https://upload.example/upload')
    assert.deepEqual(result, { url: 'https://config.example/result', copied: mode === 'success' })
    assert.equal(copiedUrl, result.url)
  })
}

test('rejected or malformed uploads never attempt copying', async () => {
  for (const data of [{ code: 1, msg: 'rejected' }, { code: 0, data: {} }, null]) {
    let copied = false
    await assert.rejects(ConfigUploadService.uploadConfig({ post: async () => ({ data }) }, 'config', async () => { copied = true }, 'https://upload.example/upload'))
    assert.equal(copied, false)
  }
})

test('page blocks duplicate uploads and retains manual-copy recovery on success', async () => {
  const vm = createPage()
  const request = deferred()
  let calls = 0
  vm.$axios = { post: () => { calls++; return request.promise } }
  vm.dialogUploadConfigVisible = true
  const upload = vm.handleConfigUpload('first')
  assert.equal(vm.uploading, true)
  await vm.handleConfigUpload('second')
  vm.handleUploadCancel()
  assert.equal(vm.uploadConfig, 'first')
  assert.equal(vm.dialogUploadConfigVisible, true)
  assert.equal(calls, 1)
  // No browser clipboard exists in this test: the module must retain the upload result.
  request.resolve({ data: { code: 0, data: { url: 'https://config.example/result' } } })
  await upload
  assert.equal(vm.form.remoteConfig, 'https://config.example/result')
  assert.equal(vm.uploadResultUrl, vm.form.remoteConfig)
  assert.equal(vm.dialogUploadConfigVisible, true)
  assert.equal(vm.uploading, false)
})

test('failed upload retains existing remote config and allows retry', async () => {
  const vm = createPage()
  vm.form.remoteConfig = 'https://config.example/original'
  vm.$axios = { post: async () => { throw new Error('upload rejected') } }
  await vm.handleConfigUpload('configuration')
  assert.equal(vm.form.remoteConfig, 'https://config.example/original')
  assert.equal(vm.uploading, false)
  assert.match(vm.messages[0], /upload rejected/)
})

test('short-link resolution checks query parameters instead of the target substring', async () => {
  const fetchUrl = async (url, options) => {
    assert.equal(url, 'https://short.example/target-name')
    assert.equal(options.redirect, 'follow')
    return { url: importedUrl }
  }
  assert.equal(await ShortUrlService.resolveUrl('https://short.example/target-name', fetchUrl), importedUrl)
  const unexpectedFetch = async () => { assert.fail('direct URLs must not be fetched') }
  assert.equal(await ShortUrlService.resolveUrl(importedUrl, unexpectedFetch), importedUrl)
  assert.equal(await ShortUrlService.resolveUrl('invalid', unexpectedFetch), 'invalid')
  const cause = new TypeError('network')
  await assert.rejects(
    ShortUrlService.resolveUrl('https://short.example/a', async () => { throw cause }),
    error => {
      assert.match(error.message, /跨域/)
      assert.equal(error.cause, cause)
      return true
    }
  )
})

test('runtime backend URL normalization and version endpoint derivation handle all formats', async () => {
  assert.equal(toBackendUrl('https://api.example.com'), 'https://api.example.com/sub?')
  assert.equal(toBackendUrl('https://api.example.com/'), 'https://api.example.com/sub?')
  assert.equal(toBackendUrl('https://api.example.com/sub'), 'https://api.example.com/sub')
  assert.equal(toBackendUrl('https://api.example.com/sub?'), 'https://api.example.com/sub?')
  assert.equal(toBackendUrl('https://api.example.com/sub?token=abc'), 'https://api.example.com/sub?token=abc')
  assert.equal(toBackendUrl(''), '')

  const requested = []
  const fakeAxios = {
    get: async url => {
      requested.push(url)
      return { data: 'subconverter v0.9.0 backend\n' }
    }
  }
  const version = await BackendService.getBackendVersion(fakeAxios, 'https://api.example.com/sub?token=abc')
  assert.equal(requested[0], 'https://api.example.com/version')
  assert.equal(version.trim(), 'v0.9.0')
})

test('runtime remote config fetch merges valid items, filters unsafe entries, and falls back silently on error', async () => {
  const remotePayload = {
    version: 1,
    rawBaseUrl: 'https://raw.githubusercontent.com/Misakamoe/SubWeb/master/remote-configs/files/',
    items: [
      { id: 'alice', label: 'Alice', group: 'Community', sourceType: 'inline', file: 'alice.ini' },
      { id: 'bob', label: 'Bob', group: 'Customized', sourceType: 'url', url: 'https://raw.githubusercontent.com/bob/r/main/b.txt' },
      { id: 'bad-proto', label: 'BadProto', group: 'Extra', sourceType: 'url', url: 'javascript:alert(1)' },
      { id: 'bad-file', label: 'BadFile', group: 'Extra', sourceType: 'inline', file: '../secret.ini' }
    ]
  }
  const latest = await RemoteConfigService.fetchRemoteConfigs(
    { get: async () => ({ data: remotePayload }) },
    'https://raw.githubusercontent.com/Misakamoe/SubWeb/master/remote-configs/registry.json',
    ''
  )
  assert.ok(Array.isArray(latest))
  const labels = latest.flatMap(g => g.options.map(o => o.label))
  assert.equal(labels.includes('BASIC'), true)
  assert.equal(labels.includes('Alice'), true)
  assert.equal(labels.includes('Bob'), true)
  assert.equal(labels.includes('BadProto'), false)
  assert.equal(labels.includes('BadFile'), false)

  // 拉取失败时静默返回 null，保留页面内置清单
  const vm = createPage()
  const before = vm.options.remoteConfig
  vm.$axios = { get: async () => { throw new Error('offline') } }
  await vm.refreshRemoteConfigs()
  assert.equal(vm.options.remoteConfig, before)

  // 拉取成功时动态刷新下拉选项
  vm.$axios = { get: async () => ({ data: remotePayload }) }
  await vm.refreshRemoteConfigs()
  assert.equal(vm.options.remoteConfig.some(g => g.label === 'Community' && g.options.some(o => o.label === 'Alice')), true)
})

test('optional short-link and config-upload features stay disabled when env vars are unset', async () => {
  const vm = createPage()
  vm.shortUrlApi = ''
  vm.configUploadApi = ''
  assert.equal(vm.hasShortUrlApi, false)
  assert.equal(vm.hasConfigUploadApi, false)
  let called = false
  vm.$axios = { post: async () => { called = true } }
  vm.makeUrlClick()
  assert.equal(vm.canGenerateShortUrl, false)
  assert.equal(await vm.makeShortUrlClick(), false)
  vm.uploadConfig = '[custom]'
  assert.equal(await vm.confirmUploadConfig(), false)
  assert.equal(called, false)
  await assert.rejects(ShortUrlService.generateShortUrl(vm.$axios, 'https://example.com', ''), /未配置短链接服务/)
  await assert.rejects(ConfigUploadService.uploadConfig(vm.$axios, '[custom]', async () => true, ''), /未配置远程配置上传服务/)
})
