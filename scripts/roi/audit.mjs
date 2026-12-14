import assert from 'node:assert/strict'
import { scopes } from './predictions.mjs'
import { CLOSED_GOALS, CLOSED_WDL, modelGrid } from './space.mjs'
import { POLICY, wdlPairPass, withinWindow, goalsCandidatePass, goalsTrainingPass } from './policy.mjs'

export function configuration(results) {
  const parameterProfiles = {}
  const totalGoalsStrategies = {}
  assert.deepEqual(results.map(item => item.key), scopes.map(item => item.key))
  for (const [index, result] of results.entries()) {
    const { key, competition, range } = scopes[index]
    assert.equal(competition, result.competition)
    assert.equal(range, result.range)
    const [stable, aggressive, goals] = result.rows
    assert.deepEqual(result.rows.map(row => row.preset), ['STABLE', 'AGGRESSIVE', 'SHARED'])
    assert.deepEqual(result.rows.map(row => row.market), ['WDL', 'WDL', 'GOALS'])
    assert.deepEqual(goals.modelFactors, stable.modelFactors)
    const counts = result.frozenCounts
    assert.ok(counts.stable <= POLICY.wdlHoldoutLimit && counts.aggressive <= POLICY.wdlHoldoutLimit)
    assert.ok(counts.goals <= POLICY.goalsHoldoutLimit && result.evaluated.goals <= counts.goals)
    assert.ok(result.evaluated.wdl <= counts.stable + counts.aggressive)
    for (const row of result.rows) {
      assert.deepEqual(row.modelFactors, modelGrid(competition)[row.modelIndex])
      const { training, validation, full } = row.after
      const plan = row.market === 'WDL' ? result.plan : result.goalsPlan
      assert.equal(training.availableMatchCount, plan.trainingMatchCount)
      assert.equal(validation.availableMatchCount, plan.validationMatchCount)
      if (plan.available) {
        assert.ok(plan.trainingMatchCount >= POLICY.minimumTrainingMatches)
        assert.ok(plan.validationMatchCount >= POLICY.minimumValidationMatches)
        assert.ok(Object.keys(plan.dateToBlock).every(date => date < plan.validationFrom))
        assert.equal(full.availableMatchCount, training.availableMatchCount + validation.availableMatchCount)
        assert.equal(full.totalStake, training.totalStake + validation.totalStake)
        assert.ok(Math.abs(full.totalReturn - training.totalReturn - validation.totalReturn) < 1e-7)
      }
      if (row.status === 'ACTIVE') assert.ok(plan.available && full.totalStake > 0, key)
      else if (row.status !== 'PREVIOUS_EDITION_FALLBACK') {
        assert.equal(full.totalStake, 0, key)
        assert.deepEqual(row.parameters, row.market === 'WDL' ? CLOSED_WDL : CLOSED_GOALS)
      }
    }
    if (stable.status === 'ACTIVE' || aggressive.status === 'ACTIVE') {
      assert.ok(wdlPairPass(stable.after, aggressive.after, competition, range), key + ' 胜平负门槛不通过')
      if (!result.windowRelaxed) for (const row of [stable, aggressive]) {
        assert.ok(['training', 'full'].every(period => withinWindow(row.after[period], result.windows[row.preset])))
      }
    }
    if (goals.status === 'ACTIVE') {
      assert.ok(POLICY.goalTiers.includes(goals.tier) && goalsCandidatePass(goals.after, goals.tier), key + ' 进球数门槛不通过')
    } else if (goals.status === 'PREVIOUS_EDITION_FALLBACK') {
      const previous = results.find(entry => entry.key === competition + ':PREVIOUS').rows[2]
      assert.ok(range === 'CURRENT' && previous.status === 'ACTIVE' && goals.after.full.availableMatchCount <= 10)
      assert.deepEqual(goals.parameters, previous.parameters)
      assert.equal(goals.tier, previous.tier)
      assert.ok(!goals.after.full.availableMatchCount || goalsTrainingPass(goals.after.full, goals.tier))
    }
    for (const row of [stable, aggressive]) parameterProfiles[key + ':' + row.preset] = {
      modelFactors: row.modelFactors, globalParameters: row.parameters
    }
    totalGoalsStrategies[key] = goals.parameters
  }
  return { parameterProfiles, totalGoalsStrategies }
}
