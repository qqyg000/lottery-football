import assert from 'node:assert/strict'
import test from 'node:test'
import { filterBacktestProfiles } from '../frontend/src/backtest-competitions.mjs'

test('旧配置的苏足总杯档案被过滤，其他赛事原值及输入保持不变', () => {
  const profiles = {
    'SCOTTISH_FA_CUP:CURRENT:STABLE': { recommendationOdds: 2 },
    'SCOTTISH_FA_CUP:PREVIOUS': { maximumSelections: 1 },
    'PREMIER_LEAGUE:CURRENT:STABLE': { recommendationOdds: 1.83 },
    'WORLD_CUP:PREVIOUS': { maximumSelections: 2 }
  }
  const before = structuredClone(profiles)
  assert.deepEqual(filterBacktestProfiles(profiles), {
    'PREMIER_LEAGUE:CURRENT:STABLE': { recommendationOdds: 1.83 },
    'WORLD_CUP:PREVIOUS': { maximumSelections: 2 }
  })
  assert.deepEqual(profiles, before)
})
