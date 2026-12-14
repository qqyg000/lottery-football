import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { configuration } from './audit.mjs'
import { hash, read, save } from './predictions.mjs'
import { combineMetrics } from './settlement.mjs'
import { markdown } from './markdown.mjs'
import { forwardAudit } from './forward-audit.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const configPath = path.join(root, 'config/user-config.json')

export function groupsOf(results) {
  const groups = []
  for (const range of ['PREVIOUS', 'CURRENT']) for (const preset of ['STABLE', 'AGGRESSIVE', 'SHARED']) {
    const rows = results.filter(scope => scope.range === range).flatMap(scope => scope.rows.filter(row => row.preset === preset))
    const aggregate = (side, period) => combineMetrics(rows.map(row => row[side][period]))
    const periods = side => Object.fromEntries(['full', 'training', 'validation', 'recent'].map(period => [period, aggregate(side, period)]))
    groups.push({ range, preset, market: rows[0].market,
      activeBefore: rows.filter(row => row.before.full.totalStake > 0).length,
      activeAfter: rows.filter(row => row.after.full.totalStake > 0).length,
      before: periods('before'), after: periods('after'),
      firstChoice: aggregate('firstChoice', 'validation'), firstRecent: aggregate('firstChoice', 'recent'),
      rolling: combineMetrics(rows.map(row => row.walkForward)) })
  }
  return groups
}

async function verifyFreeze(results, directory) {
  for (const scope of results) {
    const file = path.join(directory, scope.competition + '-' + scope.range)
    const frozen = await read(file + '-training.json')
    assert.equal(hash(frozen), scope.trainingHash)
    assert.equal(frozen.key, scope.key)
    for (const row of scope.rows.filter(row => row.status === 'ACTIVE')) {
      const bank = row.market === 'WDL' ? frozen.wdl[row.preset] : frozen.goalBanks[row.modelIndex]
      assert.ok(bank.some(item => item.modelIndex === row.modelIndex && hash(item.parameters) === hash(row.parameters)),
        scope.key + ' 参数不在冻结名单中')
    }
  }
}

// 用新映射整体替换旧档案，保留页面选择及其他用户配置
export function replaceStrategies(original, strategies) {
  const next = { ...original }
  for (const [field, values] of Object.entries(strategies)) {
    const keys = new Set([...Object.keys(original[field] ?? {}), ...Object.keys(values)])
    next[field] = Object.fromEntries([...keys].filter(key => Object.hasOwn(values, key)).map(key => [key, values[key]]))
  }
  return next
}

async function applyConfig(strategies, directory, manifest) {
  const baseline = await read(path.join(directory, 'baseline.json'))
  const liveText = await fs.readFile(configPath, 'utf8')
  const live = JSON.parse(liveText)
  for (const field of ['parameterProfiles', 'totalGoalsStrategies']) {
    assert.deepEqual(live[field], baseline[field], '回测期间正式参数已更改，保留现场')
  }
  for (const file of ['config/club-competition-schedules.json', 'config/sporttery-market-selections.json']) {
    assert.equal(hash(await fs.readFile(path.join(root, file))), manifest.inputs[file], '回测期间本地数据已变更')
  }
  const next = replaceStrategies(live, strategies)
  const eol = liveText.includes('\r\n') ? '\r\n' : '\n'
  const formatted = JSON.stringify(next, null, 2).replace(/^(\s*"[^"]+"):/gm, '$1 :')
    .replaceAll('\n', eol) + (liveText.endsWith('\n') ? eol : '')
  const temp = configPath + '.' + process.pid + '.tmp'
  await fs.writeFile(temp, formatted, { flag: 'wx' })
  try {
    assert.deepEqual(await read(temp), next)
    assert.equal(await fs.readFile(configPath, 'utf8'), liveText, '应用期间配置发生变化')
    await fs.rename(temp, configPath)
  } finally {
    await fs.rm(temp, { force: true })
  }
  return { configSha256: hash(formatted), appliedAt: new Date().toISOString() }
}

export async function publish(results, manifest, directory, apply) {
  const strategies = configuration(results)
  await verifyFreeze(results, directory)
  const baseline = await read(path.join(directory, 'baseline.json'))
  await save(path.join(directory, 'candidate.json'), replaceStrategies(baseline, strategies))
  const rows = results.flatMap(result => result.rows)
  const summary = { checked: rows.length, active: rows.filter(row => row.status === 'ACTIVE').length,
    closed: rows.filter(row => row.status === 'CLOSED').length, noData: rows.filter(row => row.status === 'NO_DATA').length,
    insufficient: rows.filter(row => row.status === 'INSUFFICIENT_DATA').length,
    fallback: rows.filter(row => row.status === 'PREVIOUS_EDITION_FALLBACK').length }
  const replay = await forwardAudit(results, await read(path.join(directory, 'snapshot.json')))
  const report = { manifest, summary, groups: groupsOf(results), replay, results }
  const prefix = path.join(apply ? path.join(root, 'reports') : directory, 'roi-' + manifest.date)
  await fs.mkdir(path.dirname(prefix), { recursive: true })
  const document = markdown(report)
  await save(path.join(directory, 'audited.json'), report)
  if (apply) report.release = await applyConfig(strategies, directory, manifest)
  await save(prefix + '.json', report)
  await fs.writeFile(prefix + '.md', document)
  console.log(prefix, summary, report.release ?? '仅预览')
}
