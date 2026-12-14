import assert from 'node:assert/strict'
import test from 'node:test'
import { minimumWdlSampling, wdlPairPass, goalsCandidatePass, validationPlan, selectWdlPair, selectGoals, POLICY, samplingWindow } from './policy.mjs'
import { goalsRules, wdlRules, modelGrid, CLOSED_GOALS, CLOSED_WDL } from './space.mjs'
import { scanGoals, scanWdl, shortlistWdl } from './search.mjs'
import { verifyMetrics, riskAdjustedScore, goalMatches } from './settlement.mjs'
import { plansFor } from './training.mjs'
import { replayGate } from './forward-audit.mjs'
import { replaceStrategies } from './report.mjs'

function matches() {
  return Array.from({ length: 80 }, (_, index) => ({
    matchId: String(index), matchDate: `2026-09-${String(1 + Math.floor(index / 4)).padStart(2, '0')}`,
    sportteryMatchId: String(index), sportteryNormalAvailable: true,
    sportteryNormalOdds: { win: 2.2 + index % 4, draw: 3.5, lose: 3 },
    sportteryHandicap: -1, sportteryHandicapOdds: { win: 3, draw: 4.5, lose: 2.5 },
    adjustedNormalProbability: { win: 55, draw: 25, lose: 20 },
    adjustedHandicapProbabilities: [{ handicap: -1, probability: { win: 30, draw: 30, lose: 40 } }],
    adjustedSportteryTotalGoalsProbabilities: Array.from({ length: 8 }, (_, totalGoals) => ({ totalGoals, probability: [5, 15, 25, 25, 15, 8, 5, 2][totalGoals] })),
    sportteryTotalGoalsOdds: Object.fromEntries(['goal0', 'goal1', 'goal2', 'goal3', 'goal4', 'goal5', 'goal6', 'goal7Plus'].map((key, i) => [key, [12, 6, 4, 4.8, 7, 15, 25, 40][i]])),
    scoreText: `${index % 3}-${index % 2}`
  }))
}


const metrics = (roi, samplingRate = 0.8, selectionHitRate = 0.5) => ({
  roi, samplingRate, selectionHitRate, totalStake: 100, recommendedMatchCount: 80
})
const candidate = (roi, samplingRate = 0.8) => ({
  training: metrics(roi, samplingRate), validation: metrics(roi, samplingRate), full: metrics(roi, samplingRate)
})

test('所有赛事采样率专项规则与严格ROI关系保留', () => {
  assert.equal(minimumWdlSampling('PREMIER_LEAGUE', 'PREVIOUS', 'STABLE'), 0.6)
  assert.equal(minimumWdlSampling('EUROPEAN_CHAMPIONSHIP', 'CURRENT', 'STABLE'), 0.4)
  assert.equal(minimumWdlSampling('K_LEAGUE_1', 'CURRENT', 'AGGRESSIVE'), 0.4)
  assert.equal(minimumWdlSampling('FINNISH_VEIKKAUSLIIGA', 'CURRENT', 'AGGRESSIVE'), 0.333)
  assert.ok(wdlPairPass(candidate(0.05), candidate(0.06, 0.6), 'PREMIER_LEAGUE', 'CURRENT'))
  assert.equal(wdlPairPass(candidate(0.049), candidate(0.06, 0.6), 'PREMIER_LEAGUE', 'CURRENT'), false)
  assert.equal(wdlPairPass(candidate(0.05), candidate(0.05, 0.6), 'PREMIER_LEAGUE', 'CURRENT'), false)
  const invalid = candidate(0.1, 0.6)
  invalid.validation.samplingRate = 0.9
  assert.equal(wdlPairPass(candidate(0.05), invalid, 'PREMIER_LEAGUE', 'CURRENT'), false)
  assert.equal(wdlPairPass(candidate(0.05), candidate(0.1, 0.333), 'EUROPEAN_CHAMPIONSHIP', 'CURRENT'), false)
})

test('进球数同时严格约束采样率和单注命中率，验证ROI允许0', () => {
  const good = candidate(0.1)
  good.validation.roi = 0
  assert.ok(goalsCandidatePass(good, 0.333))
  good.training.selectionHitRate = 0.333
  assert.equal(goalsCandidatePass(good, 0.333), false)
  good.training.selectionHitRate = 0.5
  good.full.roi = 0
  assert.equal(goalsCandidatePass(good, 0.25), false)
  good.full.roi = 0.1
  good.validation.roi = -0.01
  assert.equal(goalsCandidatePass(good, 0.1), false)
})

test('同日不跨70/30分界，小样本不产生训练或虚构验证', () => {
  const sample = matches()
  const plan = validationPlan(sample)
  assert.equal(plan.trainingMatchCount, 56)
  assert.equal(plan.validationMatchCount, 24)
  for (const match of sample) assert.equal(match.matchDate in plan.dateToBlock, match.matchDate < plan.validationFrom)
  assert.equal(validationPlan(sample.slice(0, 15)).available, false)
  assert.equal(validationPlan(sample.map(match => ({ ...match, matchDate: '2026-09-01' }))).available, false)
  assert.equal(validationPlan([]).blockCount, 0)
})


test('验证门禁按训练排序选择，不会追逐验证段最高ROI', () => {
  const stable = { ...candidate(0.1), score: 0.2, parameters: { id: 1 } }
  const first = { ...candidate(0.15, 0.7), score: 0.3, parameters: { id: 2 } }
  const second = { ...candidate(0.2, 0.6), score: 0.1, parameters: { id: 3 } }
  const shortlist = { STABLE: [stable], AGGRESSIVE: [first, second] }
  const context = { competition: 'WORLD_CUP', range: 'PREVIOUS', windows: { STABLE: { minimum: 0.6, maximum: 1 }, AGGRESSIVE: { minimum: 0.5, maximum: 1 } } }
  const selected = selectWdlPair(shortlist, context, value => value === second ? { ...value, validation: metrics(50), full: metrics(10, 0.6) } : value)
  assert.equal(selected.aggressive.parameters.id, 2)
  const goalA = { ...candidate(0.1), score: 1 }
  const goalB = { ...candidate(100), score: 0 }
  assert.equal(selectGoals({ '0.333': [goalA, goalB] }, value => value).candidate, goalA)
})

test('改变验证期比分与赔率不会影响任何模型的训练排序和冻结名单', () => {
  const sample = matches()
  const { plan, goalsPlan } = plansFor(sample)
  const altered = structuredClone(sample)
  for (const match of altered.filter(m => m.matchDate >= plan.validationFrom)) {
    match.scoreText = '10-10'
    match.sportteryNormalOdds.win = 500
    match.sportteryTotalGoalsOdds.goal7Plus = 800
  }
  const window = samplingWindow('WORLD_CUP', 'CURRENT', 'STABLE', 0.8)
  const context = { competition: 'WORLD_CUP', range: 'CURRENT', windows: { STABLE: window, AGGRESSIVE: window } }
  const search = rows => {
    const pools = scanWdl(rows, plan, wdlRules(2048), 0, context)
    return { wdl: shortlistWdl([pools.STABLE], window), goals: scanGoals(rows, goalsPlan, goalsRules(1200), 0) }
  }
  const frozen = search(sample)
  assert.ok(frozen.wdl.length && frozen.wdl.length <= POLICY.wdlHoldoutLimit)
  assert.ok(frozen.goals.length && frozen.goals.length <= POLICY.goalsHoldoutLimit)
  assert.deepEqual(search(altered), frozen)
})

test('滚动折不读下一块，两个玩法共用模型时训练日期不跨越较早的验证日', () => {
  const rows = matches()
  for (const row of rows.slice(-12)) row.sportteryTotalGoalsOdds = null
  const { plan, goalsPlan } = plansFor(rows)
  assert.ok(plan.validationFrom <= goalsPlan.validationFrom)
  const altered = structuredClone(rows)
  for (const row of altered) if (plan.dateToBlock[row.matchDate] >= 1) row.scoreText = '0-8'
  const run = values => {
    const rolling = { STABLE: [], AGGRESSIVE: [] }
    scanWdl(values, plan, wdlRules(1500), 2, { competition: 'WORLD_CUP', range: 'CURRENT' }, rolling)
    assert.ok(rolling.STABLE[1])
    return [rolling.STABLE[1], rolling.AGGRESSIVE[1], scanGoals(goalMatches(values), goalsPlan, goalsRules(400), 2, 1)]
  }
  assert.deepEqual(run(rows), run(altered))
})

test('固定网格可复现且不接受旧参数，关闭档、7+球和缺赔率均与页面算法一致', () => {
  assert.deepEqual(modelGrid('LA_LIGA'), modelGrid('LA_LIGA'))
  assert.deepEqual(wdlRules(1500), wdlRules(1500))
  assert.deepEqual(goalsRules(300), goalsRules(300))
  const rows = matches()
  rows[0].scoreText = '5-3'
  rows[1].sportteryNormalOdds = null
  rows[2].sportteryTotalGoalsOdds.goal7Plus = null
  assert.equal(goalMatches(rows).length, rows.length - 1)
  for (const rule of wdlRules(1600).filter((_, i) => i % 25 === 0)) verifyMetrics(rows, rule, 'WDL')
  for (const rule of goalsRules(150)) verifyMetrics(rows, rule, 'GOALS')
  assert.equal(verifyMetrics(rows, CLOSED_WDL, 'WDL').totalStake, 0)
  assert.equal(verifyMetrics(rows, CLOSED_GOALS, 'GOALS').totalStake, 0)
  const empty = verifyMetrics([], CLOSED_WDL, 'WDL')
  assert.equal(empty.roi, null)
  assert.equal(riskAdjustedScore([empty], 'STABLE'), -Infinity)
  const positive = verifyMetrics(rows.slice(3, 4).map(row => ({ ...row, scoreText: '2-0' })), wdlRules(1)[0], 'WDL')
  assert.ok(riskAdjustedScore([positive], 'STABLE') < riskAdjustedScore([positive], 'AGGRESSIVE'))
})

test('历史截点后的数据不会改变当时的准入决策，验证场次不足不放行', () => {
  const rows = matches()
  const { plan, goalsPlan } = plansFor(rows)
  const windows = { STABLE: { minimum: 0.6, maximum: 1 }, AGGRESSIVE: { minimum: 0.5, maximum: 1 } }
  const context = { competition: 'WORLD_CUP', range: 'CURRENT', windows }
  const wdl = scanWdl(rows, plan, wdlRules(1800), 0, context)
  const goalBanks = { 0: scanGoals(rows, goalsPlan, goalsRules(800), 0) }
  const frozen = { plan, goalsPlan, windows, wdl, goalBanks, fallback: 0, blind: {} }
  const replay = (matches, cutoff) => replayGate(frozen, new Map([[0, { WDL: matches, GOALS: matches }]]), context, cutoff)
  const altered = structuredClone(rows)
  const cutoff = '2026-09-18'
  for (const row of altered) if (row.matchDate >= cutoff) row.scoreText = '0-9'
  assert.ok(replay(rows, cutoff).every(row => row.ready))
  assert.deepEqual(replay(rows, cutoff), replay(altered, cutoff))
  assert.ok(replay(rows, '2026-09-16').every(row => !row.ready && !row.chosen))
})

test('替换策略删除过期键，其他页面偏好和手动选择保持原值', () => {
  const original = { includePreviousEdition: false, selectedRows: { a: { normal: true } },
    parameterProfiles: { expired: 1 }, totalGoalsStrategies: { expired: 2 } }
  const changes = { parameterProfiles: { next: 3 }, totalGoalsStrategies: { next: 4 } }
  assert.deepEqual(replaceStrategies(original, changes), { ...original, ...changes })
  assert.deepEqual(original.parameterProfiles, { expired: 1 })
})
