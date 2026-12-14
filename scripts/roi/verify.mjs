import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { configuration } from './audit.mjs'
import { inParallel, predict, hash, read, save } from './predictions.mjs'
import { metricsByPeriod, goalMatches } from './settlement.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date())
const reportPath = path.resolve(root, process.argv[2] ?? 'reports/roi-' + today + '.json')
const base = process.argv[3] ?? 'http://127.0.0.1:8080'
const { manifest, results, release } = await read(reportPath)
const audit = { date: manifest.date, snapshot: manifest.snapshot, simulations: manifest.settings.simulations,
  checkedProfiles: 0, checkedGoals: 0, violations: [], status: 'FAILED' }

function compareMetrics(expected, actual, key) {
  for (const [period, metrics] of Object.entries(expected)) for (const [field, value] of Object.entries(metrics)) {
    const found = actual[period][field]
    if (value === found || (Number.isFinite(value) && Number.isFinite(found) && Math.abs(value - found) < 1e-7)) continue
    audit.violations.push({ key, period, field, expected: value, actual: found })
  }
}

async function verify() {
  const jarName = 'lottery-football-1.0.0.jar'
  const [server, disk, jar, distJar, distConfig] = await Promise.all([
    fetch(new URL('/api/football/user-config', base), { signal: AbortSignal.timeout(20000) }).then(r => r.json()),
    fs.readFile(path.join(root, 'config/user-config.json')),
    fs.readFile(path.join(root, 'target', jarName)), fs.readFile(path.join(root, 'target/dist', jarName)),
    fs.readFile(path.join(root, 'target/dist/config/user-config.json'))
  ])
  audit.jarSha256 = hash(jar)
  audit.configSha256 = hash(disk)
  assert.equal(hash(distJar), audit.jarSha256)
  assert.equal(hash(distConfig), audit.configSha256)
  assert.equal(audit.jarSha256, manifest.inputs['snapshot.jar'])
  assert.equal(audit.configSha256, release.configSha256)
  assert.deepEqual(server, JSON.parse(disk))
  const strategies = configuration(results)
  for (const key of Object.keys(strategies)) assert.deepEqual(server[key], strategies[key])
  const tasks = results.flatMap(scope => scope.rows.slice(0, 2).map(row => ({ scope, row })))
  audit.results = await inParallel(tasks, manifest.parallelism, async ({ scope, row }) => {
    const key = scope.key + ':' + row.preset
    const profile = server.parameterProfiles[key]
    const data = await predict({ ...scope, date: manifest.date, base }, profile.modelFactors, audit.simulations)
    if (data.dataHash !== scope.dataHash) audit.violations.push({ key, field: 'dataHash', actual: data.dataHash, expected: scope.dataHash })
    const wdl = metricsByPeriod(data.matches, profile.globalParameters, 'WDL', scope.plan)
    compareMetrics(row.after, wdl, key)
    audit.checkedProfiles++
    let goals
    if (row.preset === 'STABLE') {
      goals = metricsByPeriod(goalMatches(data.matches), server.totalGoalsStrategies[scope.key], 'GOALS', scope.goalsPlan)
      compareMetrics(scope.rows[2].after, goals, scope.key + ':SHARED')
      audit.checkedGoals++
    }
    return { key, dataHash: data.dataHash, wdl: wdl.full, goals: goals?.full }
  })
  assert.equal(audit.checkedProfiles, Object.keys(strategies.parameterProfiles).length)
  assert.equal(audit.checkedGoals, Object.keys(strategies.totalGoalsStrategies).length)
  if (!audit.violations.length) audit.status = 'PASSED'
}

try {
  await verify()
} catch (error) {
  audit.violations.push({ error: error.message.slice(0, 400) })
} finally {
  audit.completedAt = new Date().toISOString()
  await save(reportPath.replace(/\.json$/, '-release.json'), audit)
  console.log(audit.status, '胜平负', audit.checkedProfiles, '进球数', audit.checkedGoals, '差异', audit.violations.length)
  if (audit.status !== 'PASSED') {
    console.error(audit.violations.slice(0, 5))
    process.exitCode = 1
  }
}
