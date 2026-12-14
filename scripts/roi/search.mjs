import { SETTINGS } from './space.mjs'
import { prepareMatches, evaluateBlocks, combineMetrics, riskAdjustedScore } from './settlement.mjs'
import {
  POLICY, checkNeighborhood, goalsTrainingPass, offerCandidate, withinWindow, wdlTrainingPass
} from './policy.mjs'

export const presets = ['STABLE', 'AGGRESSIVE']
export const trainingOnly = (matches, plan) => matches.filter(match => Object.hasOwn(plan.dateToBlock, match.matchDate))
const byScore = (a, b) => b.score - a.score || a.modelIndex - b.modelIndex

function offer(pool, candidate, preset, limit) {
  const score = riskAdjustedScore(candidate.blocks, preset, candidate.training)
  if (pool.length === limit && score <= pool.at(-1).score) return
  offerCandidate(pool, { ...candidate, score }, limit)
}

// 将验证期从输入中移除，滚动诊断只用严格早于目标块的前缀
export function scanWdl(matches, plan, rules, modelIndex, context, rolling = null) {
  const prepared = prepareMatches(trainingOnly(matches, plan), 'WDL', plan)
  const pools = { STABLE: [], AGGRESSIVE: [] }
  const preferred = { STABLE: [], AGGRESSIVE: [] }
  if (!prepared.length) return pools
  for (const parameters of rules) {
    const blocks = evaluateBlocks(prepared, parameters, 'WDL', plan.blockCount)
    for (let size = rolling ? 1 : blocks.length; size <= blocks.length; size++) {
      const past = size === blocks.length ? blocks : blocks.slice(0, size)
      const training = combineMetrics(past)
      if (!training.totalStake || training.roi < -1e-9) continue
      for (const preset of presets) {
        if (!wdlTrainingPass(training, context.competition, context.range, preset)) continue
        const candidate = { parameters, modelIndex, blocks: past, training }
        if (size < blocks.length) {
          const score = riskAdjustedScore(past, preset, training)
          if (!rolling[preset][size] || score > rolling[preset][size].score) {
            rolling[preset][size] = { parameters, modelIndex, score, training, prefix: size }
          }
          continue
        }
        offer(pools[preset], candidate, preset, rolling ? 6 : 48)
        if (!rolling && withinWindow(training, context.windows[preset])) offer(preferred[preset], candidate, preset, 24)
      }
    }
  }
  for (const preset of presets) {
    const unique = new Map([...pools[preset], ...preferred[preset]].map(row => [row.signature, row]))
    pools[preset] = [...unique.values()].map(candidate =>
      checkNeighborhood(candidate, prepared, 'WDL', plan.blockCount, preset)).sort(byScore)
  }
  return pools
}

// 在训练期保留不同模型、采样率和单场注数的候选，避免验证名额被近似规则占满
export function shortlistWdl(banks, window) {
  const sorted = banks.flat().sort(byScore)
  const seen = new Set()
  const selected = []
  function take(pool, end) {
    const bins = new Set()
    for (const diversify of [true, false]) {
      for (const row of pool) {
        if (selected.length >= end) return
        if (seen.has(row.signature)) continue
        const { samplingRate, totalStake, recommendedMatchCount } = row.training
        const bin = [row.modelIndex, Math.round(samplingRate * 20), Math.round(10 * totalStake / recommendedMatchCount)].join('/')
        if (diversify && bins.has(bin)) continue
        seen.add(row.signature)
        bins.add(bin)
        selected.push(row)
      }
    }
  }
  take(sorted.filter(row => withinWindow(row.training, window)), POLICY.wdlHoldoutLimit / 2)
  take(sorted, POLICY.wdlHoldoutLimit)
  return selected.sort(byScore)
}

export function scanGoals(matches, plan, rules, modelIndex, blockCount = plan.blockCount) {
  const prepared = prepareMatches(trainingOnly(matches, plan), 'GOALS', plan).filter(m => m.block < blockCount)
  if (!prepared.length) return []
  const pools = POLICY.goalTiers.map(() => [])
  for (const parameters of rules) {
    const blocks = evaluateBlocks(prepared, parameters, 'GOALS', blockCount)
    const training = combineMetrics(blocks)
    if (!goalsTrainingPass(training, POLICY.goalTiers.at(-1))) continue
    const score = riskAdjustedScore(blocks, 'STABLE', training)
    const candidate = { modelIndex, parameters, training, blocks, score }
    for (const [i, tier] of POLICY.goalTiers.entries()) {
      if (goalsTrainingPass(training, tier)) offerCandidate(pools[i], candidate, 32)
    }
  }
  const checked = new Map()
  const sorted = pools.map(pool => pool.map(row => {
    if (!checked.has(row)) checked.set(row, checkNeighborhood(row, prepared, 'GOALS', blockCount, 'STABLE'))
    return checked.get(row)
  }).sort(byScore))
  const selected = new Map()
  // 各档轮流占用冻结名额，相同结算仅计一次
  for (let rank = 0; rank < 32; rank++) for (const pool of sorted) {
    const row = pool[rank]
    if (row && selected.size < POLICY.goalsHoldoutLimit && !selected.has(row.signature)) selected.set(row.signature, row)
  }
  return [...selected.values()].sort(byScore)
}

export function goalTiers(shortlist) {
  return Object.fromEntries(POLICY.goalTiers.map(tier => [tier, shortlist.filter(row => goalsTrainingPass(row.training, tier))]))
}

export function firstGoal(shortlist) {
  const tiers = goalTiers(shortlist)
  return POLICY.goalTiers.map(tier => tiers[tier][0]).find(Boolean)
}

export function finalistIndices(coarse) {
  const selected = new Set()
  const ranks = presets.map(preset => coarse.flatMap(pools => pools[preset].slice(0, 1)).sort(byScore))
  for (let rank = 0; rank < coarse.length; rank++) {
    for (const order of ranks) {
      if (order[rank]) selected.add(order[rank].modelIndex)
      if (selected.size === SETTINGS.finalists) return [...selected]
    }
  }
  // 胜平负缺少可行模型时，仍按事先确定的顺序给进球数提供候选
  for (let i = 0; i < coarse.length && selected.size < SETTINGS.finalists; i++) selected.add(i)
  return [...selected]
}
