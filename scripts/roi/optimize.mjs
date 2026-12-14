import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { Worker, parentPort, isMainThread, workerData } from 'node:worker_threads'
import { cachedPrediction, scopes, inParallel, read, save, hash } from './predictions.mjs'
import { SETTINGS } from './space.mjs'
import { POLICY, goalsTrainingPass } from './policy.mjs'
import { RISK_SETTINGS, goalMatches, metricsByPeriod } from './settlement.mjs'
import { trainScope } from './training.mjs'

if (!isMainThread) {
  const baseline = await read(path.join(workerData.directory, 'baseline.json'))
  parentPort.postMessage(await trainScope(workerData, baseline))
}

async function runWorker(options) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: options })
    worker.once('error', reject)
    worker.once('message', resolve)
    worker.once('exit', code => reject(new Error(options.key + ' 线程退出，未返回结果，退出码 ' + code)))
  })
}

// 旧版进球数小样本规则仅使用本轮已经通过验证的含上届方案
async function applyFallbacks(results, options) {
  for (const scope of results.filter(item => item.range === 'CURRENT')) {
    const goals = scope.rows[2]
    const count = goals.after.full.availableMatchCount
    if (count > 10) continue
    const previous = results.find(item => item.competition === scope.competition && item.range === 'PREVIOUS').rows[2]
    if (previous.status !== 'ACTIVE') continue
    const data = await cachedPrediction({ ...options, competition: scope.competition, range: scope.range }, goals.modelFactors)
    const after = metricsByPeriod(goalMatches(data.matches), previous.parameters, 'GOALS', scope.goalsPlan)
    if (count && !goalsTrainingPass(after.full, previous.tier)) continue
    Object.assign(goals, { parameters: previous.parameters, tier: previous.tier, after,
      status: 'PREVIOUS_EDITION_FALLBACK', noCurrentEvidence: count === 0 })
  }
}

export async function optimize(options, apply) {
  const { directory, date, inputs, snapshot, workers, parallelism } = options
  const algorithms = {}
  for (const file of ['run.mjs', 'predictions.mjs', 'optimize.mjs', 'space.mjs', 'training.mjs', 'search.mjs',
    'policy.mjs', 'settlement.mjs', 'audit.mjs', '../chronological-validation.mjs', '../wdl-fast-evaluator.mjs',
    '../../frontend/src/backtest-competitions.mjs', '../../frontend/src/recommendation-backtest.mjs', '../../frontend/src/backtest-roi.mjs']) {
    algorithms[file] = hash(await fs.readFile(new URL(file, import.meta.url)))
  }
  const manifest = { date, inputs, snapshot, algorithms, workers: Math.min(workers, scopes.length), parallelism,
    settings: SETTINGS, policy: POLICY, risk: RISK_SETTINGS, cpu: os.cpus()[0].model, logicalCores: os.availableParallelism() }
  const fingerprint = hash(manifest)
  const manifestPath = path.join(directory, 'manifest.json')
  const previous = await read(manifestPath).catch(error => {
    if (error.code !== 'ENOENT') throw error
  })
  if (previous) assert.equal(hash(previous), fingerprint, '训练代码或参数变化，请改用新快照')
  await save(manifestPath, manifest)
  const started = Date.now()
  let done = 0
  const results = await inParallel(scopes, manifest.workers, async scope => {
    const file = path.join(directory, scope.competition + '-' + scope.range + '-result.json')
    let result
    try {
      const saved = await read(file)
      assert.equal(saved.digest, hash([fingerprint, saved.result]))
      assert.equal(saved.result.key, scope.key)
      result = saved.result
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
      result = await runWorker({ ...options, ...scope })
      await save(file, { digest: hash([fingerprint, result]), result })
    }
    console.log('搜索完成', ++done, '/', scopes.length, scope.key, Math.round((Date.now() - started) / 1000), '秒')
    return result
  })
  await applyFallbacks(results, options)
  const { publish } = await import('./report.mjs')
  await publish(results, manifest, directory, apply)
}
