import assert from 'node:assert/strict'
import path from 'node:path'
import { cachedPrediction, hash, read } from './predictions.mjs'
import { modelGrid, SETTINGS } from './space.mjs'
import { POLICY, selectWdlPair, selectGoals } from './policy.mjs'
import { goalTiers, presets } from './search.mjs'
import { goalMatches, verifyMetrics, combineMetrics } from './settlement.mjs'

// 只回放已冻结候选在历史截点的准入决策，不产生可发布参数
export function replayGate(frozen, byModel, scope, cutoff) {
  const { plan, goalsPlan, wdl, windows, goalBanks, fallback } = frozen
  function pastOnly(market, split) {
    return candidate => {
      const rows = byModel.get(candidate.modelIndex)[market]
      const earlier = rows.filter(m => m.matchDate < cutoff)
      const validationRows = earlier.filter(m => m.matchDate >= split.validationFrom)
      assert.equal(earlier.length - validationRows.length, split.trainingMatchCount)
      return { ...candidate, validation: verifyMetrics(validationRows, candidate.parameters, market),
        full: verifyMetrics(earlier, candidate.parameters, market) }
    }
  }
  function eligible(market, split) {
    if (!split.available || split.validationFrom >= cutoff) return false
    const rows = byModel.get(fallback)[market]
    return rows.filter(m => m.matchDate >= split.validationFrom && m.matchDate < cutoff).length >= POLICY.minimumValidationMatches
  }
  const stableReady = eligible('WDL', plan)
  const goalsReady = eligible('GOALS', goalsPlan)
  const pair = stableReady ? selectWdlPair(wdl, { ...scope, windows }, pastOnly('WDL', plan)) : {}
  const stableIndex = pair.stable?.modelIndex ?? fallback
  const reserve = Number(Boolean(frozen.blind.SHARED && frozen.blind.SHARED.modelIndex !== stableIndex))
  const bank = goalBanks[stableIndex].slice(0, POLICY.goalsHoldoutLimit - reserve)
  const goals = goalsReady && plan.validationFrom < cutoff
    ? selectGoals(goalTiers(bank), pastOnly('GOALS', goalsPlan)).candidate : null
  return [
    { preset: 'STABLE', market: 'WDL', chosen: pair.stable, ready: stableReady },
    { preset: 'AGGRESSIVE', market: 'WDL', chosen: pair.aggressive, ready: stableReady },
    { preset: 'SHARED', market: 'GOALS', chosen: goals, ready: goalsReady && plan.validationFrom < cutoff }
  ]
}

export async function forwardAudit(results, options) {
  const cutoff = SETTINGS.recentFrom
  const records = []
  for (const scope of results) {
    if (!scope.lastDate || scope.lastDate < cutoff || scope.plan.validationFrom >= cutoff) continue
    const { competition, range } = scope
    const frozen = await read(path.join(options.directory, competition + '-' + range + '-training.json'))
    assert.equal(hash(frozen), scope.trainingHash)
    const byModel = new Map()
    for (const index of frozen.finalists) {
      const sample = await cachedPrediction({ ...options, competition, range }, modelGrid(competition)[index])
      assert.equal(sample.dataHash, scope.dataHash)
      byModel.set(index, { WDL: sample.matches, GOALS: goalMatches(sample.matches) })
    }
    for (const { preset, market, chosen, ready } of replayGate(frozen, byModel, scope, cutoff)) {
      const later = byModel.get(chosen?.modelIndex ?? frozen.fallback)[market].filter(m => m.matchDate >= cutoff)
      if (!later.length) continue
      const metrics = chosen ? verifyMetrics(later, chosen.parameters, market) : combineMetrics([])
      records.push({ key: scope.key, range, preset, ready, available: later.length, qualified: Boolean(chosen),
        candidateHash: chosen ? hash([chosen.modelIndex, chosen.parameters]) : null, metrics })
    }
  }
  const groups = []
  for (const range of ['PREVIOUS', 'CURRENT']) for (const preset of [...presets, 'SHARED']) {
    const rows = records.filter(item => item.range === range && item.preset === preset)
    const available = rows.reduce((n, r) => n + r.available, 0)
    const metrics = combineMetrics(rows.map(item => item.metrics))
    groups.push({ range, preset, eligibleScopes: rows.filter(r => r.ready).length,
      activeScopes: rows.filter(r => r.qualified).length, available, metrics })
  }
  return { cutoff, groups, records }
}
