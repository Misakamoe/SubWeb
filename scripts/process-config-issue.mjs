import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { processConfigDeletion, processConfigSubmission } from './lib/remote-config-processor.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, '..')

async function main() {
  const eventPath = process.env.GITHUB_EVENT_PATH
  const resultPath = process.env.RESULT_PATH || path.join(repoRoot, '.config-issue-result.json')
  const repoOwner = process.env.REPO_OWNER || ''

  if (!eventPath) {
    throw new Error('Missing GITHUB_EVENT_PATH environment variable')
  }

  const event = JSON.parse(await fs.readFile(eventPath, 'utf8'))
  const issue = event.issue
  if (!issue) {
    throw new Error('Event payload does not contain an issue object')
  }

  const labels = (issue.labels || []).map(label => (typeof label === 'string' ? label : label?.name || ''))
  const title = issue.title || ''
  const body = issue.body || ''
  const isDelete =
    labels.includes('remote-config-delete') ||
    title.startsWith('[Delete Config]') ||
    body.includes('### 确认操作')

  const common = {
    repoRoot,
    issueBody: issue.body || '',
    issueNumber: issue.number,
    submitter: {
      login: issue.user?.login || '',
      id: issue.user?.id
    },
    repoOwner: repoOwner || event.repository?.owner?.login || '',
    extraTrustedLogins: process.env.TRUSTED_USERS || ''
  }

  const result = isDelete
    ? await processConfigDeletion(common)
    : await processConfigSubmission(common)

  await fs.writeFile(resultPath, JSON.stringify(result, null, 2) + '\n', 'utf8')

  if (result.ok) {
    console.log(`[remote-config] ${result.action}: ${result.item.id} (${result.item.label})`)
  } else {
    console.error('[remote-config] validation failed:', result.errors.join(' | '))
  }
}

main().catch(async error => {
  const resultPath = process.env.RESULT_PATH || path.join(repoRoot, '.config-issue-result.json')
  const fallback = {
    ok: false,
    errors: [`处理流程异常：${error.message}`]
  }
  await fs.writeFile(resultPath, JSON.stringify(fallback, null, 2) + '\n', 'utf8').catch(() => {})
  console.error(error)
  process.exit(1)
})
