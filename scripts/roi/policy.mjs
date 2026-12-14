import { chronologicalSplitIndex } from '../chronological-validation.mjs'
import { evaluateBlocks, combineMetrics } from './settlement.mjs'

export const POLICY = Object.freeze({
  validationFraction: 0.3, minimumTrainingMatches: 10, minimumValidationMatches: 6,
  trainingBlocks: 3, wdlHoldoutLimit: 24, goalsHoldoutLimit: 12,
  samplingTolerance: 0.03, stableMinimumRoi: 0.05,
  goalTiers: [0.333, 0.25, 0.2, 0.1]
})
const EPSILON = 1e-9
const round = (value, digits = 2) => Number(value.toFixed(digits))
const clamp = (value, low, high) => Math.max(low, Math.min(high, value))

export function validationPlan(matches, validationFrom = null) {
  const sorted = [...matches].sort((a, b) => a.matchDate.localeCompare(b.matchDate) || String(a.matchId).localeCompare(String(b.matchId)))
  if (sorted.some(match => !/^\d{4}-\d{2}-\d{2}$/.test(match.matchDate))) throw new Error('回测比赛缺少有效日期')
  const boundary = validationFrom ? sorted.findIndex(match => match.matchDate >= validationFrom)
    : chronologicalSplitIndex(sorted, POLICY.validationFraction, POLICY.minimumTrainingMatches, POLICY.minimumValidationMatches)
  const index = boundary >= POLICY.minimumTrainingMatches && sorted.length - boundary >= POLICY.minimumValidationMatches ? boundary : -1
  const training = index < 0 ? [] : sorted.slice(0, index)
  const dates = [...new Set(training.map(match => match.matchDate))]
  const blockCount = Math.min(POLICY.trainingBlocks, dates.length, Math.floor(training.length / 3))
  const dateToBlock = Object.fromEntries(dates.map((date, i) => [date, Math.min(blockCount - 1, Math.floor(i * blockCount / dates.length))]))
  return { available: index >= 0, validationFrom: index < 0 ? null : validationFrom || sorted[index].matchDate,
    trainingMatchCount: training.length, validationMatchCount: index < 0 ? 0 : sorted.length - index,
    blockCount, dateToBlock }
}


export function minimumWdlSampling(competition, range, preset) {
  if (preset === 'STABLE') return competition === 'EUROPEAN_CHAMPIONSHIP' && range === 'CURRENT' ? 0.4 : 0.6
  if (range === 'CURRENT' && ['EUROPEAN_CHAMPIONSHIP', 'FINNISH_VEIKKAUSLIIGA'].includes(competition)) return 0.333
  return competition === 'K_LEAGUE_1' && range === 'CURRENT' ? 0.4 : 0.5
}

function samplingPass(metrics, competition, range, preset) {
  const rate = metrics?.samplingRate
  if (!Number.isFinite(rate)) return false
  const minimum = minimumWdlSampling(competition, range, preset)
  const strict = preset === 'AGGRESSIVE' && range === 'CURRENT' && ['EUROPEAN_CHAMPIONSHIP', 'FINNISH_VEIKKAUSLIIGA'].includes(competition)
  return strict ? rate > minimum + EPSILON : rate + EPSILON >= minimum
}

export function wdlTrainingPass(metrics, competition, range, preset) {
  return metrics?.totalStake > 0 && samplingPass(metrics, competition, range, preset) &&
    Number.isFinite(metrics.roi) && metrics.roi + EPSILON >= 0
}

export function wdlCandidatePass(candidate, competition, range, preset) {
  if (!candidate || ![candidate.training, candidate.validation, candidate.full].every(metrics => wdlTrainingPass(metrics, competition, range, preset))) return false
  return candidate.full.roi + EPSILON >= (preset === 'STABLE' ? POLICY.stableMinimumRoi : 0)
}

export function pairTrainingPass(stable, aggressive) {
  return aggressive.training.roi > stable.training.roi + EPSILON && aggressive.training.samplingRate <= stable.training.samplingRate + EPSILON
}

export function wdlPairPass(stable, aggressive, competition, range) {
  return wdlCandidatePass(stable, competition, range, 'STABLE') && wdlCandidatePass(aggressive, competition, range, 'AGGRESSIVE') &&
    pairTrainingPass(stable, aggressive) && aggressive.full.roi > stable.full.roi + EPSILON &&
    ['full', 'validation'].every(period => aggressive[period].samplingRate <= stable[period].samplingRate + EPSILON)
}

export function samplingWindow(competition, range, preset, baselineRate) {
  const floor = minimumWdlSampling(competition, range, preset)
  const preferred = range === 'CURRENT' && preset === 'AGGRESSIVE'
    ? competition === 'EUROPEAN_CHAMPIONSHIP' ? [0.49, 0.51] : competition === 'FINNISH_VEIKKAUSLIIGA' ? [0.48, 0.52] : null : null
  const minimum = Math.max(floor, Number.isFinite(baselineRate) ? baselineRate - POLICY.samplingTolerance : 0, preferred?.[0] || 0)
  const maximum = Math.min(1, Number.isFinite(baselineRate) ? baselineRate + POLICY.samplingTolerance : 1, preferred?.[1] || 1)
  return minimum <= maximum + EPSILON ? { minimum, maximum } : { minimum: preferred?.[0] ?? floor, maximum: preferred?.[1] ?? 1 }
}

export function withinWindow(metrics, window) {
  return metrics.samplingRate + EPSILON >= window.minimum && metrics.samplingRate <= window.maximum + EPSILON
}

export function goalsTrainingPass(metrics, tier) {
  return metrics?.totalStake > 0 && metrics.samplingRate > tier + EPSILON && metrics.selectionHitRate > tier + EPSILON && metrics.roi > EPSILON
}

export function goalsCandidatePass(candidate, tier) {
  return goalsTrainingPass(candidate?.training, tier) && goalsTrainingPass(candidate?.full, tier) &&
    candidate.validation?.totalStake > 0 && candidate.validation.samplingRate > tier + EPSILON &&
    candidate.validation.selectionHitRate > tier + EPSILON && Number.isFinite(candidate.validation.roi) &&
    candidate.validation.roi + EPSILON >= 0
}


// 按逐块投注数、返奖和命中数去重，避免留出名额被同一结算的微小阈值变体占满
export function settlementSignature(candidate) {
  return candidate.blocks.map(block => [block.recommendedMatchCount, block.totalStake, round(block.totalReturn, 6), block.winningSelectionCount].join('/')).join('|')
}

export function offerCandidate(pool, candidate, limit = 96) {
  if (!Number.isFinite(candidate.score) || (pool.length >= limit && candidate.score <= pool.at(-1).score)) return
  candidate.signature ||= settlementSignature(candidate)
  const duplicate = pool.findIndex(item => item.signature === candidate.signature)
  if (duplicate >= 0) {
    if (pool[duplicate].score >= candidate.score - 1e-12) return
    pool.splice(duplicate, 1)
  }
  const index = pool.findIndex(item => item.score < candidate.score - 1e-12)
  pool.splice(index < 0 ? pool.length : index, 0, candidate)
  if (pool.length > limit) pool.pop()
}

export function parameterNeighbors(parameters, market) {
  const changes = market === 'WDL'
    ? { recommendationOdds: [0.05, 1, 100], handicapRecommendationThreshold: [2, 0, 100], handicapReverseThreshold: [2, 0, 100], singleRecommendationThreshold: [2, 0, 100] }
    : { minimumProbability: [1, 0, 100], minimumExpectedValue: [0.05, 0, 10], minimumOdds: [0.1, 1, 100], maximumOdds: [0.5, parameters.minimumOdds, 1000] }
  return Object.entries(changes).flatMap(([key, [step, low, high]]) => [-1, 1].map(direction => {
    const next = { ...parameters, [key]: round(clamp(parameters[key] + direction * step, low, high)) }
    if (market === 'GOALS') next.maximumOdds = Math.max(next.minimumOdds, next.maximumOdds)
    return next
  }))
}

export function checkNeighborhood(candidate, prepared, market, blockCount, preset) {
  const metrics = parameterNeighbors(candidate.parameters, market).map(parameters => combineMetrics(evaluateBlocks(prepared, parameters, market, blockCount)))
  const values = metrics.map(item => item.roi ?? -1).sort((a, b) => a - b)
  const medianRoi = (values[3] + values[4]) / 2
  const fragilityPenalty = 0.25 * Math.max(0, candidate.training.roi - medianRoi)
  return { ...candidate, score: candidate.score - fragilityPenalty,
    neighborhood: { minimumRoi: values[0], medianRoi, positiveFraction: values.filter(value => value >= 0).length / values.length, fragilityPenalty }, preset }
}


// 验证段只执行通过或拒绝，不参与候选顺序或分数
export function rankedPairs(shortlists, windows) {
  const pairs = []
  for (const stable of shortlists.STABLE) for (const aggressive of shortlists.AGGRESSIVE) {
    if (!pairTrainingPass(stable, aggressive)) continue
    const preferred = withinWindow(stable.training, windows.STABLE) && withinWindow(aggressive.training, windows.AGGRESSIVE)
    pairs.push({ stable, aggressive, preferred, score: stable.score * 0.6 + aggressive.score * 0.4 })
  }
  return pairs.sort((a, b) => b.score - a.score)
}

export function selectWdlPair(shortlists, context, evaluate) {
  const { competition, range, windows } = context
  const pairs = rankedPairs(shortlists, windows)
  const evaluated = new Map()
  const get = candidate => {
    if (!evaluated.has(candidate)) evaluated.set(candidate, evaluate(candidate))
    return evaluated.get(candidate)
  }
  for (const relaxed of [false, true]) for (const pair of pairs) {
    if (!relaxed && !pair.preferred) continue
    const stable = get(pair.stable)
    const aggressive = get(pair.aggressive)
    if (!wdlPairPass(stable, aggressive, competition, range)) continue
    if (!relaxed && !['STABLE', 'AGGRESSIVE'].every(preset => withinWindow((preset === 'STABLE' ? stable : aggressive).full, windows[preset]))) continue
    return { stable, aggressive, relaxed, evaluatedCandidates: evaluated.size }
  }
  return { stable: null, aggressive: null, relaxed: true, evaluatedCandidates: evaluated.size }
}

export function selectGoals(shortlists, evaluate) {
  const evaluated = new Map()
  for (const tier of POLICY.goalTiers) for (const candidate of shortlists[String(tier)] || []) {
    if (!evaluated.has(candidate)) evaluated.set(candidate, evaluate(candidate))
    const checked = evaluated.get(candidate)
    if (goalsCandidatePass(checked, tier)) return { candidate: checked, tier, evaluatedCandidates: evaluated.size }
  }
  return { candidate: null, tier: null, evaluatedCandidates: evaluated.size }
}
