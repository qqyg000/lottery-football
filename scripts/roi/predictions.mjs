import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { setTimeout as pause } from 'node:timers/promises'
import { BACKTEST_COMPETITIONS } from '../../frontend/src/backtest-competitions.mjs'
import { modelGrid, SETTINGS } from './space.mjs'

export const hash = value => createHash('sha256').update(Buffer.isBuffer(value) || typeof value === 'string' ? value : JSON.stringify(value)).digest('hex')
export const read = async file => JSON.parse(await fs.readFile(file, 'utf8'))
export const save = (file, data) => fs.writeFile(file, JSON.stringify(data, null, 2) + '\n')
export const scopes = BACKTEST_COMPETITIONS.flatMap(({ code: competition, name }) =>
  ['PREVIOUS', 'CURRENT'].map(range => ({ competition, range, name, key: competition + ':' + range })))

export async function inParallel(tasks, count, run) {
  let next = 0
  const results = []
  await Promise.all(Array.from({ length: Math.min(count, tasks.length) }, async () => {
    while (next < tasks.length) {
      const index = next++
      results[index] = await run(tasks[index], index)
    }
  }))
  return results
}

async function request(base, endpoint, options = {}) {
  const response = await fetch(new URL('/api/football/' + endpoint, base), { ...options, signal: AbortSignal.timeout(180000) })
  if (!response.ok) throw new Error(endpoint + ' ' + response.status + ' ' + (await response.text()).slice(0, 250))
  return response.json()
}

export function marketHash(matches) {
  return hash(matches.map(m => [m.matchDate, m.matchId, m.sportteryMatchId, m.scoreText,
    m.sportteryNormalAvailable, m.sportteryNormalOdds, m.sportteryHandicap, m.sportteryHandicapOdds, m.sportteryTotalGoalsOdds]))
}

// 通过正式回测接口计算，预测日期、让球平滑、固定随机种子与页面一致
export async function predict({ base, competition, range, date }, factors, simulations = SETTINGS.simulations) {
  const query = new URLSearchParams({ competition, includePreviousEdition: range === 'PREVIOUS', simulations })
  const url = 'recommendation-backtest/jobs'
  let job = await request(base, url + '?' + query, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ modelFactorsByCompetition: { [competition]: factors } })
  })
  const deadline = Date.now() + 3600000
  while (['QUEUED', 'RUNNING'].includes(job.status)) {
    if (Date.now() >= deadline) throw new Error(competition + ' 回测超时')
    await pause(300)
    job = await request(base, url + '/' + job.jobId)
  }
  assert.equal(job.status, 'COMPLETED', job.message || competition + ' 回测失败')
  const { completedMatchCount, oddsMatchCount, matches } = job.result
  assert.equal(oddsMatchCount, matches.length)
  const fields = ['competition', 'matchId', 'matchDate', 'scoreText', 'sportteryMatchId',
    'sportteryNormalAvailable', 'sportteryNormalOdds', 'sportteryHandicap', 'sportteryHandicapOdds',
    'sportteryTotalGoalsOdds', 'adjustedNormalProbability', 'adjustedHandicapProbabilities',
    'adjustedSportteryTotalGoalsProbabilities']
  const keys = new Set()
  const rows = matches.map(match => {
    assert.equal(match.competition, competition)
    assert.equal(match.simulations, simulations)
    assert.ok(match.matchDate <= date && match.sportteryMatchId && /^\d+\s*-\s*\d+$/.test(match.scoreText))
    const sourceId = match.sportteryMatchId.replace(/^HIS-SPT-/, '')
    assert.ok(!keys.has(sourceId), competition + ' 重复体彩编号 ' + sourceId)
    keys.add(sourceId)
    return Object.fromEntries(fields.map(key => [key, match[key]]))
  }).sort((a, b) => a.matchDate.localeCompare(b.matchDate) || a.matchId.localeCompare(b.matchId))
  return { completedMatchCount, matches: rows, dataHash: marketHash(rows) }
}

export async function cachedPrediction(options, factors, simulations = SETTINGS.simulations) {
  const { directory, competition, range, snapshot } = options
  const key = hash({ snapshot, competition, range, factors, simulations })
  const file = path.join(directory, 'cache', key + '.json')
  try {
    const cached = await read(file)
    assert.equal(cached.digest, hash({ key, data: cached.data }), file + ' 预测缓存校验失败')
    return cached.data
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  const data = await predict(options, factors, simulations)
  const temp = file + '.tmp'
  await fs.writeFile(temp, JSON.stringify({ digest: hash({ key, data }), data }))
  await fs.rename(temp, file)
  return data
}

export async function snapshotOptions(directory, base, parallelism) {
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date())
  const files = ['snapshot.jar', 'config/club-competition-schedules.json', 'config/sporttery-market-selections.json', 'baseline.json']
  const inputs = Object.fromEntries(await Promise.all(files.map(async file => [file, hash(await fs.readFile(path.join(directory, file)))])))
  const snapshot = hash({ date, inputs, fetcher: hash(await fs.readFile(new URL(import.meta.url))) })
  return { directory, base, parallelism, date, snapshot, inputs }
}

// 旧档案只在这里单独计算对照，全程不进入候选空间
export async function collect(options) {
  const baseline = await read(path.join(options.directory, 'baseline.json'))
  const tasks = new Map()
  function add(scope, model, simulations) {
    if (!model) return
    tasks.set(hash([scope.key, model, simulations]), { scope, model, simulations })
  }
  for (const scope of scopes) {
    for (const preset of ['STABLE', 'AGGRESSIVE']) {
      add(scope, baseline.parameterProfiles?.[scope.key + ':' + preset]?.modelFactors, SETTINGS.simulations)
    }
  }
  for (let i = 0; i < SETTINGS.modelCount; i++) {
    for (const scope of scopes) add(scope, modelGrid(scope.competition)[i], SETTINGS.coarseSimulations)
  }
  const fingerprints = {}
  let done = 0
  const started = Date.now()
  await inParallel([...tasks.values()], options.parallelism, async ({ scope, model, simulations }) => {
    const data = await cachedPrediction({ ...options, ...scope }, model, simulations)
    fingerprints[scope.key] ??= data.dataHash
    assert.equal(data.dataHash, fingerprints[scope.key], scope.key + ' 不同模型的盘口或赛果不一致')
    done++
    if (done % 50 === 0 || done === tasks.size) console.log('完成预测', done, '/', tasks.size, '用时', Math.round((Date.now() - started) / 1000), '秒')
  })
  return fingerprints
}
