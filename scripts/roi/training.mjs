import assert from 'node:assert/strict'
import path from 'node:path'
import { SETTINGS, NEUTRAL, CLOSED_GOALS, CLOSED_WDL, modelGrid, wdlRules, goalsRules } from './space.mjs'
import { POLICY, validationPlan, samplingWindow, rankedPairs, selectWdlPair, selectGoals } from './policy.mjs'
import { scanWdl, scanGoals, firstGoal, goalTiers, finalistIndices, shortlistWdl, trainingOnly, presets } from './search.mjs'
import { goalMatches, verifyMetrics, combineMetrics, metricsByPeriod, intervalByDate } from './settlement.mjs'
import { cachedPrediction, hash, save } from './predictions.mjs'

const emptyMetrics = () => combineMetrics([])

export function plansFor(matches) {
  const goals = goalMatches(matches)
  const goalsPlan = validationPlan(goals)
  let plan = validationPlan(matches)
  // 进球数与稳健档共用模型，模型训练不得读到任何一个玩法的验证期
  if (plan.available && goalsPlan.available && goalsPlan.validationFrom < plan.validationFrom) {
    plan = validationPlan(matches, goalsPlan.validationFrom)
  }
  return { plan, goalsPlan }
}

function checkCandidate(candidate, data, market, plan) {
  const full = data.get(candidate.modelIndex)[market]
  const validation = verifyMetrics(full.filter(m => m.matchDate >= plan.validationFrom), candidate.parameters, market)
  return { ...candidate, validation, full: combineMetrics([candidate.training, validation]) }
}

function bestGoalModel(goalBanks, indices) {
  for (const tier of POLICY.goalTiers) {
    const leaders = indices.map(index => goalTiers(goalBanks[index])[tier][0]).filter(Boolean)
    if (leaders.length) return leaders.sort((a, b) => b.score - a.score)[0].modelIndex
  }
  return indices[0]
}

function status(selected, count, plan) {
  if (!count) return 'NO_DATA'
  if (!plan.available) return 'INSUFFICIENT_DATA'
  return selected ? 'ACTIVE' : 'CLOSED'
}

async function walkForward(rolling, plan, goalsPlan, rules, fetchModel) {
  const folds = { STABLE: [], AGGRESSIVE: [], SHARED: [] }
  for (const preset of presets) {
    for (const fold of rolling[preset].filter(Boolean)) {
      const { modelIndex, prefix, parameters } = fold
      const matches = (await fetchModel(modelIndex)).WDL
      const next = matches.filter(m => plan.dateToBlock[m.matchDate] === prefix)
      folds[preset].push({ modelIndex, prefix, parameters, from: next[0].matchDate,
        through: next.at(-1).matchDate, validation: verifyMetrics(next, parameters, 'WDL') })
    }
  }
  for (let prefix = 1; prefix < goalsPlan.blockCount; prefix++) {
    const target = Object.keys(goalsPlan.dateToBlock).find(d => goalsPlan.dateToBlock[d] === prefix)
    // 此折只能借用在目标比赛日之前已选出的模型，缺少时采用固定中性模型
    const modelIndex = folds.STABLE.filter(row => row.from <= target).at(-1)?.modelIndex ?? 0
    const rows = (await fetchModel(modelIndex)).GOALS
    const chosen = firstGoal(scanGoals(rows, goalsPlan, rules, modelIndex, prefix))
    if (!chosen) continue
    const next = rows.filter(m => goalsPlan.dateToBlock[m.matchDate] === prefix)
    folds.SHARED.push({ modelIndex, prefix, parameters: chosen.parameters, from: target,
      through: next.at(-1).matchDate, validation: verifyMetrics(next, chosen.parameters, 'GOALS') })
  }
  return folds
}

export async function trainScope(options, baseline) {
  const { key, competition, range, directory } = options
  const models = modelGrid(competition)
  const data = new Map()
  const dataHash = options.fingerprints[key]
  async function prediction(model, simulations) {
    const result = await cachedPrediction(options, model, simulations)
    assert.equal(result.dataHash, dataHash, key + ' 回测样本变化')
    return result
  }
  async function fetchModel(index) {
    if (!data.has(index)) {
      const { matches } = await prediction(models[index])
      data.set(index, { WDL: matches, GOALS: goalMatches(matches) })
    }
    return data.get(index)
  }

  const reference = await prediction(NEUTRAL, SETTINGS.coarseSimulations)
  const { plan, goalsPlan } = plansFor(reference.matches)
  const windows = {}
  const old = {}
  for (const preset of presets) {
    const profile = baseline.parameterProfiles?.[key + ':' + preset]
    const { matches } = await prediction(profile?.modelFactors ?? NEUTRAL)
    const params = profile?.globalParameters ?? CLOSED_WDL
    const rate = verifyMetrics(trainingOnly(matches, plan), params, 'WDL').samplingRate
    windows[preset] = samplingWindow(competition, range, preset, rate)
    old[preset] = { matches, params }
    if (preset === 'STABLE') old.SHARED = { matches: goalMatches(matches), params: baseline.totalGoalsStrategies?.[key] ?? CLOSED_GOALS }
  }

  const rolling = { STABLE: [], AGGRESSIVE: [] }
  const context = { competition, range, windows }
  const rules = wdlRules(SETTINGS.finalRules)
  const coarseRules = rules.slice(0, SETTINGS.coarseRules)
  const goalRules = goalsRules(SETTINGS.goalsRules)
  const coarse = []
  if (plan.available) for (const [index, model] of models.entries()) {
    const sample = await prediction(model, SETTINGS.coarseSimulations)
    coarse.push(scanWdl(sample.matches, plan, coarseRules, index, context, rolling))
  }

  const finalists = coarse.length ? finalistIndices(coarse) : [0]
  const pools = []
  const goalBanks = {}
  for (const index of finalists) {
    const matches = await fetchModel(index)
    pools.push(scanWdl(matches.WDL, plan, rules, index, context))
    goalBanks[index] = scanGoals(matches.GOALS, goalsPlan, goalRules, index)
  }
  const wdl = Object.fromEntries(presets.map(preset =>
    [preset, shortlistWdl(pools.map(pool => pool[preset]), windows[preset])]))
  const pairs = rankedPairs(wdl, windows)
  const first = pairs.find(p => p.preferred) ?? pairs[0]
  const fallback = bestGoalModel(goalBanks, finalists)
  const blindIndex = first?.stable.modelIndex ?? fallback
  const blind = { STABLE: first?.stable, AGGRESSIVE: first?.aggressive, SHARED: firstGoal(goalBanks[blindIndex]) }
  const frozen = { key, plan, goalsPlan, windows, finalists, wdl, goalBanks, fallback, blind }
  await save(path.join(directory, competition + '-' + range + '-training.json'), frozen)

  const pair = selectWdlPair(wdl, context, candidate => checkCandidate(candidate, data, 'WDL', plan))
  const stableIndex = pair.stable?.modelIndex ?? fallback
  // 实际验证仅打开最终稳健模型的分支，独立首选诊断如使用其他模型也占一个名额
  const reserve = Number(Boolean(blind.SHARED && blindIndex !== stableIndex))
  const goals = goalBanks[stableIndex].slice(0, POLICY.goalsHoldoutLimit - reserve)
  await save(path.join(directory, competition + '-' + range + '-goals.json'), { stableIndex, goals, reserve })
  const chosen = selectGoals(goalTiers(goals), candidate => checkCandidate(candidate, data, 'GOALS', goalsPlan))
  const folds = await walkForward(rolling, plan, goalsPlan, goalRules, fetchModel)
  const selected = { STABLE: pair.stable, AGGRESSIVE: pair.aggressive, SHARED: chosen.candidate }
  const rows = []
  for (const preset of [...presets, 'SHARED']) {
    const market = preset === 'SHARED' ? 'GOALS' : 'WDL'
    const split = market === 'GOALS' ? goalsPlan : plan
    const pick = selected[preset]
    const index = preset === 'AGGRESSIVE' ? pick?.modelIndex ?? stableIndex : stableIndex
    const matches = data.get(index)[market]
    const parameters = pick?.parameters ?? (market === 'GOALS' ? CLOSED_GOALS : CLOSED_WDL)
    const after = metricsByPeriod(matches, parameters, market, split)
    const before = metricsByPeriod(old[preset].matches, old[preset].params, market, split)
    if (!pick) assert.equal(after.full.totalStake, 0, key + ' 关闭后仍有投注')
    const top = blind[preset]
    const heldOut = top ? data.get(top.modelIndex)[market].filter(m => m.matchDate >= split.validationFrom) : []
    const diagnostic = top ? verifyMetrics(heldOut, top.parameters, market) : emptyMetrics()
    const fresh = top ? verifyMetrics(heldOut.filter(m => m.matchDate >= SETTINGS.recentFrom), top.parameters, market) : emptyMetrics()
    rows.push({ market, preset, status: status(pick, matches.length, split), modelIndex: index,
      modelFactors: models[index], parameters, tier: market === 'GOALS' ? chosen.tier : undefined,
      trainingScore: pick?.score ?? null, neighborhood: pick?.neighborhood ?? null,
      firstChoice: { modelIndex: top?.modelIndex, parameters: top?.parameters, validation: diagnostic, recent: fresh },
      folds: folds[preset], walkForward: combineMetrics(folds[preset].map(f => f.validation)),
      validationInterval: pick ? intervalByDate(matches.filter(m => m.matchDate >= split.validationFrom),
        parameters, market, key + ':' + preset) : null,
      before, after })
  }
  return {
    key, competition, name: options.name, range, completedMatchCount: reference.completedMatchCount,
    firstDate: reference.matches[0]?.matchDate ?? null, lastDate: reference.matches.at(-1)?.matchDate ?? null,
    dataHash, trainingHash: hash(frozen), plan, goalsPlan, windows, finalists,
    windowRelaxed: pair.stable ? pair.relaxed : null, coarseModels: coarse.length,
    frozenCounts: { stable: wdl.STABLE.length, aggressive: wdl.AGGRESSIVE.length, goals: goals.length + reserve },
    evaluated: { wdl: pair.evaluatedCandidates, goals: chosen.evaluatedCandidates + reserve },
    rows
  }
}
