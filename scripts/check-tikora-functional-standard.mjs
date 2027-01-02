import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'

const releaseGate = process.argv.includes('--release-gate')
const manifestPath = path.resolve(process.cwd(), 'quality/tikora-functional-acceptance.json')
const errors = []
let manifest
try {
  manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
} catch (error) {
  console.error(`Unable to read TIKORA acceptance ledger: ${error.message}`)
  process.exit(2)
}
const nonEmpty = (value) => typeof value === 'string' && value.trim().length > 0
const statuses = new Set(['audit-required', 'verified', 'blocked', 'unavailable', 'not-configured'])
const unique = (values) => new Set(values).size === values.length

if (manifest.schemaVersion !== 1) errors.push('schemaVersion must be 1')
if (!nonEmpty(manifest.standard)) errors.push('standard name is required')
if (!nonEmpty(manifest.policyUrl) || !manifest.policyUrl.startsWith('https://')) errors.push('canonical policyUrl must be HTTPS')
if (!nonEmpty(manifest.adoptionDocument) || !fs.existsSync(path.resolve(process.cwd(), manifest.adoptionDocument))) errors.push('local standard adoption document is missing')
if (!Array.isArray(manifest.evidenceCategories) || !manifest.evidenceCategories.length || !unique(manifest.evidenceCategories)) errors.push('evidenceCategories must be a non-empty unique array')
if (!Array.isArray(manifest.workspaces) || !manifest.workspaces.length) errors.push('at least one workspace is required')

for (const workspace of manifest.workspaces || []) {
  const label = workspace.id || '<unnamed>'
  if (!nonEmpty(workspace.id) || !nonEmpty(workspace.name) || !nonEmpty(workspace.repositoryScope) || !nonEmpty(workspace.acceptanceScope)) errors.push(`${label}: identity and acceptance scope are required`)
  if (!statuses.has(workspace.status)) errors.push(`${label}: invalid status ${workspace.status}`)
  if (!Array.isArray(workspace.requiredEvidence) || !workspace.requiredEvidence.length || !unique(workspace.requiredEvidence)) errors.push(`${label}: requiredEvidence must be a non-empty unique array`)
  for (const category of workspace.requiredEvidence || []) {
    if (!manifest.evidenceCategories?.includes(category)) errors.push(`${label}: unknown evidence category ${category}`)
    if (workspace.status !== 'verified') continue
    const evidence = workspace.evidence?.[category]
    if (evidence?.result === 'not-applicable') {
      if (!nonEmpty(evidence.reason) || !nonEmpty(evidence.reviewedBy) || !nonEmpty(evidence.reviewedAt) || Number.isNaN(Date.parse(evidence.reviewedAt))) errors.push(`${label}: ${category} not-applicable evidence needs a reason, reviewer and valid review date`)
    } else if (evidence?.result !== 'pass') {
      errors.push(`${label}: verified requires passing evidence for ${category}`)
    } else {
      if (!nonEmpty(evidence.testId)) errors.push(`${label}: ${category} needs a testId`)
      if (!/^[a-f0-9]{40}$/i.test(evidence.commitSha || '')) errors.push(`${label}: ${category} needs the exact 40-character tested commit SHA`)
      try {
        if (new URL(evidence.evidenceUrl).protocol !== 'https:') throw new Error('HTTPS required')
      } catch {
        errors.push(`${label}: ${category} needs an inspectable HTTPS evidenceUrl`)
      }
    }
  }
  if (['blocked', 'unavailable', 'not-configured'].includes(workspace.status) && !nonEmpty(workspace.reason)) errors.push(`${label}: status ${workspace.status} requires a reason`)
  if (releaseGate && workspace.status !== 'verified') errors.push(`${label}: release blocked; status is ${workspace.status}`)
}
if (errors.length) {
  console.error(releaseGate ? 'TIKORA release-readiness gate FAILED:' : 'TIKORA standard validation FAILED:')
  for (const error of errors) console.error(' - ' + error)
  process.exitCode = 1
} else {
  console.log(releaseGate
    ? 'TIKORA release-readiness gate PASSED: every required workflow has current evidence.'
    : `TIKORA standard ledger valid: ${manifest.workspaces.length} workspace(s) registered; audit status is not a completion claim.`)
}
