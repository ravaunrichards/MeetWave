import { spawnSync } from 'node:child_process'
import process from 'node:process'

const result = spawnSync(process.execPath, ['scripts/check-tikora-functional-standard.mjs', '--release-gate'], {
  stdio: 'inherit',
})
process.exitCode = result.status ?? 1
