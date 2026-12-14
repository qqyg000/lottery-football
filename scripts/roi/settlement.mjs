import { evaluateRecommendationBacktest, evaluateTotalGoalsBacktest } from '../../frontend/src/recommendation-backtest.mjs'
import { prepareRecommendationMatch } from '../wdl-fast-evaluator.mjs'
import { SETTINGS } from './space.mjs'

const ODDS_KEYS = ['goal0', 'goal1', 'goal2', 'goal3', 'goal4', 'goal5', 'goal6', 'goal7Plus']
export const RISK_SETTINGS = {
  STABLE: { priorMatches: 30, uncertainty: 1.28, dispersion: 0.3, downside: 0.2 },
  AGGRESSIVE: { priorMatches: 15, uncertainty: 0.45, dispersion: 0.1, downside: 0.05 }
}

export function randomGenerator(text) {
  let seed = 2166136261
  for (const character of String(text)) seed = Math.imul(seed ^ character.charCodeAt(0), 16777619)
  return () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296)
}


export function prepareMatches(matches, market, plan) {
  return [...matches].sort((a, b) => String(a.matchDate).localeCompare(String(b.matchDate)) ||
    String(a.matchId).localeCompare(String(b.matchId))).map(match => {
    let prepared
    if (market === 'WDL') {
      prepared = prepareRecommendationMatch(match)
    } else {
      const score = String(match.scoreText || '').match(/(\d+)\s*-\s*(\d+)/)
      const actual = score ? Math.min(7, Number(score[1]) + Number(score[2])) : -1
      const probabilities = new Map((match.adjustedSportteryTotalGoalsProbabilities ||
        match.sportteryTotalGoalsProbabilities || []).map(item => [Number(item.totalGoals), Number(item.probability)]))
      prepared = ODDS_KEYS.map((key, goals) => ({
        probability: probabilities.get(goals), odds: Number(match.sportteryTotalGoalsOdds?.[key]),
        goals, winning: goals === actual
      })).filter(item => Number.isFinite(item.probability) && Number.isFinite(item.odds) && item.odds > 0)
        .map(item => ({ ...item, expectedValue: item.probability / 100 * item.odds }))
        .sort((a, b) => b.probability - a.probability || b.expectedValue - a.expectedValue || a.goals - b.goals)
    }
    return { date: match.matchDate, id: match.matchId, block: plan.dateToBlock[match.matchDate] ?? -1, prepared }
  })
}

function blankMetrics() {
  return { availableMatchCount: 0, recommendedMatchCount: 0, recommendedSelectionCount: 0,
    winningSelectionCount: 0, hitMatchCount: 0, totalStake: 0, totalReturn: 0,
    returnRateSum: 0, returnRateSquaredSum: 0 }
}

export function finishMetrics(metrics) {
  const n = metrics.recommendedMatchCount
  return { ...metrics,
    netProfit: metrics.totalReturn - metrics.totalStake,
    roi: metrics.totalStake > 0 ? metrics.totalReturn / metrics.totalStake - 1 : null,
    samplingRate: metrics.availableMatchCount > 0 ? n / metrics.availableMatchCount : null,
    hitRate: n > 0 ? metrics.hitMatchCount / n : null,
    selectionHitRate: metrics.totalStake > 0 ? metrics.winningSelectionCount / metrics.totalStake : null,
    volatility: n > 1 ? Math.sqrt(Math.max(0,
      (metrics.returnRateSquaredSum - metrics.returnRateSum ** 2 / n) / (n - 1))) : null
  }
}

export function combineMetrics(metrics) {
  const combined = blankMetrics()
  for (const item of metrics) for (const key of Object.keys(combined)) combined[key] += item[key] || 0
  return finishMetrics(combined)
}

export function evaluateBlocks(matches, parameters, market, blockCount = 1) {
  const blocks = Array.from({ length: blockCount }, blankMetrics)
  for (const match of matches) {
    if (match.block < 0 || match.block >= blockCount) continue
    const metrics = blocks[match.block]
    metrics.availableMatchCount++
    let count = 0
    let amount = 0
    let wins = 0
    const prepared = match.prepared
    if (market === 'WDL') {
      if (!prepared) continue
      const choice = prepared.switch && prepared.switchProbability >= parameters.handicapRecommendationThreshold
        ? prepared.switch : prepared.reverse && prepared.maximum < parameters.handicapReverseThreshold
          ? prepared.reverse : prepared.base
      const selected = choice.pair.count === 2 && choice.strongest > parameters.singleRecommendationThreshold
        ? choice.single : choice.pair
      if (selected.minimumOdds < parameters.recommendationOdds) continue
      count = selected.count
      amount = selected.returnValue
      wins = selected.wins
    } else {
      for (const item of prepared) {
        if (count >= parameters.maximumSelections) break
        if (item.probability < parameters.minimumProbability || item.expectedValue < parameters.minimumExpectedValue ||
            item.odds < parameters.minimumOdds || item.odds > parameters.maximumOdds) continue
        count++
        if (item.winning) { amount += item.odds; wins++ }
      }
    }
    if (!count) continue
    metrics.recommendedMatchCount++
    metrics.recommendedSelectionCount += count
    metrics.totalStake += count
    metrics.totalReturn += amount
    metrics.winningSelectionCount += wins
    metrics.hitMatchCount += Number(wins > 0)
    const rate = amount / count - 1
    metrics.returnRateSum += rate
    metrics.returnRateSquaredSum += rate * rate
  }
  return blocks.map(finishMetrics)
}

// 固定先验与风险系数在运行前确定，不根据测试段表现调节
export function riskAdjustedScore(blocks, preset, metrics = combineMetrics(blocks)) {
  if (!metrics.totalStake) return -Infinity
  const risk = RISK_SETTINGS[preset]
  const n = metrics.recommendedMatchCount
  const shrink = value => (value.totalReturn - value.totalStake - 0.05 * risk.priorMatches) /
    (value.totalStake + risk.priorMatches)
  const shrunk = shrink(metrics)
  const variance = ((metrics.volatility || 0) ** 2 * Math.max(0, n - 1) + risk.priorMatches * 2.25) /
    (n + risk.priorMatches)
  const uncertainty = Math.sqrt(variance / (n + risk.priorMatches))
  const blockRois = blocks.map(shrink)
  const mean = blockRois.reduce((sum, value) => sum + value, 0) / blockRois.length
  const dispersion = Math.sqrt(blockRois.reduce((sum, value) => sum + (value - mean) ** 2, 0) / blockRois.length)
  return shrunk - risk.uncertainty * uncertainty - risk.dispersion * dispersion -
    risk.downside * Math.max(0, -Math.min(...blockRois))
}


export function verifyMetrics(matches, parameters, market) {
  const plan = { dateToBlock: Object.fromEntries(matches.map(match => [match.matchDate, 0])) }
  const actual = evaluateBlocks(prepareMatches(matches, market, plan), parameters, market)[0]
  const expected = market === 'WDL'
    ? evaluateRecommendationBacktest(matches, { modelMode: 'after', oddsMatchCount: matches.length, globalParameters: parameters }).summary
    : evaluateTotalGoalsBacktest(matches, { modelMode: 'after', oddsMatchCount: matches.length, strategy: parameters })
  for (const key of ['recommendedMatchCount', 'recommendedSelectionCount', 'winningSelectionCount', 'totalStake', 'totalReturn', 'netProfit', 'roi', 'volatility', 'samplingRate']) {
    if (actual[key] === expected[key]) continue
    if (!Number.isFinite(actual[key]) || !Number.isFinite(expected[key]) || Math.abs(actual[key] - expected[key]) > 1e-7) {
      throw new Error(`${market} 独立页面结算不一致 ${key}: ${actual[key]} != ${expected[key]}`)
    }
  }
  if (market === 'GOALS' && actual.selectionHitRate !== expected.hitRate) throw new Error('进球数单注命中率与页面不一致')
  return actual
}

export function goalMatches(matches) {
  return matches.filter(match => /\d+\s*-\s*\d+/.test(String(match.scoreText)) && match.sportteryTotalGoalsOdds &&
    Array.isArray(match.adjustedSportteryTotalGoalsProbabilities) && match.adjustedSportteryTotalGoalsProbabilities.length &&
    ODDS_KEYS.every(key => Number.isFinite(Number(match.sportteryTotalGoalsOdds[key])) && Number(match.sportteryTotalGoalsOdds[key]) > 0))
}

export function metricsByPeriod(matches, parameters, market, plan) {
  const training = matches.filter(match => Object.hasOwn(plan.dateToBlock, match.matchDate))
  const validation = matches.filter(match => plan.available && match.matchDate >= plan.validationFrom)
  const recent = matches.filter(match => match.matchDate >= SETTINGS.recentFrom)
  return Object.fromEntries(Object.entries({ training, validation, full: matches, recent })
    .map(([period, rows]) => [period, verifyMetrics(rows, parameters, market)]))
}

// 以比赛日为单位重抽样，同一天的收益保持在一起
export function intervalByDate(matches, parameters, market, seed) {
  const dates = [...new Set(matches.map(match => match.matchDate))]
  if (dates.length < 2) return null
  const plan = { dateToBlock: Object.fromEntries(dates.map((date, index) => [date, index])) }
  const days = evaluateBlocks(prepareMatches(matches, market, plan), parameters, market, dates.length)
  const random = randomGenerator(seed)
  const returns = []
  for (let i = 0; i < 1000; i++) {
    let stake = 0
    let payout = 0
    for (let j = 0; j < days.length; j++) {
      const day = days[Math.floor(random() * days.length)]
      stake += day.totalStake
      payout += day.totalReturn
    }
    if (stake) returns.push(payout / stake - 1)
  }
  returns.sort((a, b) => a - b)
  return returns.length ? [returns[Math.floor(returns.length * 0.025)], returns[Math.floor(returns.length * 0.975)]] : null
}
