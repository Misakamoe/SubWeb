# AGENTS GUIDE

Vue 3 + Vite 8 SPA with Element Plus. Keep changes small, follow existing patterns, avoid refactors during fixes.

## Quick Facts

- Framework: Vue 3 (Options API)
- Build tool: Vite 8
- UI: Element Plus 2 (icons via `@element-plus/icons-vue`)
- Node: 24.x
- Regression tests use Node’s built-in test runner with the existing Vite loader; no additional test dependency

## Commands

| Command | Description |
|---------|-------------|
| `yarn install` | Install dependencies |
| `yarn dev` | Start dev server (host: 0.0.0.0) |
| `yarn build` | Production build |
| `yarn preview` | Preview production build locally |
| `yarn lint` | ESLint check |
| `node --test tests/subscription-workflows.test.mjs` | Subscription workflow regression tests |
| `node --test tests/remote-config-automation.test.mjs` | Remote config Issue automation & security tests |

## CI / Workflows

- `.github/workflows/remote-config-issue.yml` automates trusted-user Issue submissions for `remote-configs/`, running lint, regression tests, production build, and commit/push before closing the Issue. Frontend loads the latest `registry.json` dynamically at runtime via `RemoteConfigService` with bundled fallback.
- Upstream generic CI/Docker push workflows remain removed; run lint, regression tests, and the production build locally before publishing code changes.

## Repository Layout

```
src/
├── main.js                      # App bootstrap, plugin registration, Vue mount
├── App.vue
├── views/Subconverter.vue       # Main page
├── components/
│   ├── ConfigUploadDialog.vue   # Config upload dialog
│   ├── UrlParseDialog.vue       # URL parse dialog
│   └── SvgIcon/index.vue        # Inline SVG icon component
├── composables/
│   ├── useSubscription.js       # Form defaults + URL generation and parsing rules
│   ├── useSubscriptionForm.js   # Reactive form state + addCustomParam + saveSubUrl
│   └── useGeneratedLinks.js     # Generated long/short link association + pending requests
├── services/
│   ├── backendService.js        # BackendService.getBackendVersion()
│   ├── shortUrlService.js       # ShortUrlService.generateShortUrl(), resolveUrl()
│   ├── configUploadService.js   # Upload + copy attempt, returns { url, copied }
│   └── remoteConfigService.js   # Runtime fetch of remote-configs/registry.json with fallback
├── config/
│   ├── constants.js             # CONSTANTS (runtime + env-backed, DEFAULT_CLIENT_TYPE='clash')
│   ├── runtime.js               # window.__SUB_WEB_CONFIG__ reader
│   ├── client-types.js          # CLIENT_TYPES map & client import URL builder
│   ├── builtin-remote-configs.json # Read-only built-in remote config presets
│   └── remote-configs.js        # Merges built-in presets with remote-configs/registry.json
├── utils/
│   ├── storage.js               # getLocalStorageItem / setLocalStorageItem (TTL-based)
│   ├── validators.js            # validateForm → boolean
│   ├── formatters.js            # formatVersion, formatErrorMessage, processSubUrl, parseBackendBoolean
│   └── clipboard.js             # copyText (Clipboard API + execCommand fallback)
└── plugins/                     # setupXxx(app) registrations (element-plus, axios)
remote-configs/                  # Issue-managed remote configs (registry.json, trusted-users.json, files/)
scripts/                         # Issue automation processor (process-config-issue.mjs)
docker/                          # Runtime config generator (40-subweb-config.sh) & nginx.conf
```

## Key Modules

### `src/config/constants.js`
Reads runtime values from `window.__SUB_WEB_CONFIG__` (`public/config.js`, generated at container startup by `docker/40-subweb-config.sh`) via `src/config/runtime.js`, falling back to `import.meta.env` with `VITE_` prefix. Key constants:
- `DEFAULT_BACKEND` — normalized via `toBackendUrl` from `VITE_SUBCONVERTER_DEFAULT_BACKEND`
- `DEFAULT_CLIENT_TYPE` — hardcoded `'clash'`
- `SHORT_URL_API`, `CONFIG_UPLOAD_API`, `REMOTE_CONFIG_REGISTRY_URL`, `REMOTE_CONFIG_BASE_URL`, `USE_STORAGE`, `CACHE_TTL`, `PROJECT`, etc.

### `src/composables/useSubscriptionForm.js`
Returns a plain object merged into `data()` via spread. Form defaults come from `createSubscriptionForm()` in `useSubscription.js`. Default mode is advanced (`advanced: '2'`). `form.udp` and `form.tfo` are `null` when unspecified, or `true`/`false` when explicitly set.

### `src/composables/useSubscription.js`
`useSubscription(defaultBackend)` returns `makeUrl(form, advanced, customParams)` and synchronous `parseUrl(url)`. Generation owns backend selection and source normalization; invalid required fields or backend URLs produce an empty string. Custom parameters override earlier values with the same name. Parsing returns `{ success: true, form, customParams }` or `{ success: false, message }` without mutating existing state. Apply the returned form only on success. Missing Boolean options retain the existing import behavior (`false`); UDP/TFO preserve backend tri-state semantics, including numeric Boolean values.

Built-in `list=false` and `sort=false` are omitted for the configured backend's standard defaults. Built-in `new_name=true` is omitted only for a final Clash request with explicit `expand=false`. Preserve explicit custom parameters. Importing a simplified Clash/ClashR URL with `expand=false` restores its implied modern field-name setting, so changing expansion later does not silently select legacy fields.

### `src/config/client-types.js`
Lists the supported menu choices and builds verified client import links. Derive the client and Node List mode from the generated long URL, not the current form selection. A matching short URL is only the payload. Unsupported clients or profile/resource combinations must leave one-click import disabled.

### `src/composables/useGeneratedLinks.js`
Store `useGeneratedLinks()` in `data()` and invoke its methods through that reactive object. `setLongUrl(url)` invalidates the old short link and pending results. `shorten(generateShortUrl)` ignores obsolete results and errors. `importUrl` selects the matching short link or the current long link.

### `src/services/`
Classes expose static methods. Axios operations take `$axios` first. `ShortUrlService.resolveUrl(input, fetchUrl = fetch)` owns redirect expansion; `target` query parameters identify direct conversion links. Upload response shape: `{ code: 0, data: { url }, msg }`; `uploadConfig($axios, content, copyText)` returns `{ url, copied }` and preserves the URL if copying fails. Short URL response shape: `{ Code: 1, ShortUrl, Message }`. See [Error handling](#error-handling) for notification ownership. Silent failures remain acceptable for `getBackendVersion`.

### `src/utils/storage.js`
TTL stored inside the JSON value as `{ setTime, ttl, expire, value }`. `expire` checked on every read; expired entries are removed automatically. TTL value comes from `VITE_CACHE_TTL` env var.

## Code Style

- Indentation: 2 spaces
- Quotes: single quotes preferred
- Semicolons: none. ESLint’s `semi: 0` disables enforcement, so review new code for this convention
- Vue component names: single-word allowed (`vue/multi-word-component-names: off`)
- `no-console` / `no-debugger`: error in production, off in dev
- ESLint 10 flat config (`eslint.config.mjs`) extending `@eslint/js` recommended and `eslint-plugin-vue` `flat/essential`

## Imports & Modules

- ES modules (`import`/`export`) throughout
- Absolute alias `@` maps to `src/` (see `vite.config.js`)
- Import order: core libs → local config/utils → services → components
- Dynamic imports only for route lazy-load

## Vue Patterns

- Options API everywhere; do not introduce Composition API or `<script setup>`
- Component structure: `<template>`, `<script>`, `<style>`
- Reactive state in `data()`; derived state in `computed`
- Spread `...useSubscription(CONSTANTS.DEFAULT_BACKEND)` in `methods`; store generated-link state in `data()`
- `useSubscriptionForm()` spread via `...subscriptionForm` in `data()`
- Globals registered on `app.config.globalProperties` (`$axios`, `$message`, `$notify`)
- Named slots only (`<template #header>`); `slot="x"` and `$listeners` do not exist in Vue 3
- Element Plus icon components exposed via `computed` (not `data`) to avoid reactive wrapping

## Icons

- Custom inline SVG icon component via `src/components/SvgIcon/index.vue`
- UI icons come from `@element-plus/icons-vue` as components; there are no `el-icon-*` font classes

## Environment Variables

- All env vars use `VITE_` prefix; access via `import.meta.env`
- Do not commit `.env.local`, `.env.*.local`
- Constants centralised in `src/config/constants.js` — do not scatter `import.meta.env` calls

## Input validation

- Use `src/utils/validators.js` (`validateForm` → boolean)
- Do not throw for validation flow

## Error Handling

- Views display notifications through `this.$message.*` or `this.$notify`; other modules may return error messages or throw descriptive errors for operational failures
- Preserve the original `cause` when wrapping an operational error
- Silent failures acceptable only when UX demands it (e.g., backend version fetch)
- Use `formatErrorMessage` from `src/utils/formatters.js` for consistent error strings

## Docker

- Base images: `node:24-alpine` (build, `--platform=$BUILDPLATFORM`), `nginx:1.24-alpine` (runtime)
- Build: `yarn install --frozen-lockfile && yarn build --base=${BASE_PATH}`, output copied to `/usr/share/nginx/html`
- Runtime config: `docker/40-subweb-config.sh` generates `/usr/share/nginx/html/config.js` from container `VITE_*` environment variables on startup; `.env.local` is excluded via `.dockerignore`

## Git Hygiene

- Do not commit `dist/`, `node_modules/`, `.env.local`, `.env.*.local`
- Avoid adding generated files

## Frontend Safety

- Avoid inline styles unless already present in nearby code
- Prefer Element Plus components and existing patterns
- Keep UI message strings consistent (mostly Chinese)
- `.el-form-item__content` and `el-row` are flex containers in Element Plus; use `justify-content` / explicit widths rather than `text-align` to position controls

## Performance

- Do not introduce heavy dependencies; prefer existing utilities
- Keep all network calls in `src/services/`

## Example Patterns

```js
// Route lazy-load
component: () => import('../views/Subconverter.vue')

// Plugin registration
export function setupAxios(app) {
  app.config.globalProperties.$axios = axios
}

// Service class
export class BackendService {
  static async getBackendVersion($axios) { ... }
}

// Composable (Options API style)
export function useSubscription(defaultBackend) {
  // Generation and parsing share private parameter rules.
  return { makeUrl, parseUrl }
}

// Spread composable into methods
methods: {
  ...useSubscription(CONSTANTS.DEFAULT_BACKEND)
}

// Spread form state into data()
data() {
  return { ...useSubscriptionForm(), otherField: '' }
}
```

## Verification

- `node --test tests/subscription-workflows.test.mjs`
- `node --test tests/remote-config-automation.test.mjs`
- Single case: `node --test --test-name-pattern="invalid import leaves" tests/subscription-workflows.test.mjs`
- `yarn lint`
- `yarn build`
- Run `yarn dev` and smoke the main screen

## Notes for Agents

- Follow existing patterns; minimise scope
- No large refactors unless explicitly requested
- Do not introduce TypeScript or new tooling without approval
- Keep regression tests at module interfaces and page workflows; use controlled network and clipboard adapters
