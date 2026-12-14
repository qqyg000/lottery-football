// 候选与本地参数、比赛结果无关，同一个序号在所有线程中含义相同
export const SETTINGS = Object.freeze({
  coarseSimulations: 8000, simulations: 50000, modelCount: 32, finalists: 4,
  coarseRules: 4096, finalRules: 24576, goalsRules: 24576, recentFrom: '2026-11-25'
})

export const NEUTRAL = Object.freeze({
  hostTeamGoalFactor: 1.1, homeTeamGoalFactor: 1.06, seedTeamGoalFactor: 1.85,
  officialMatchWeight: 1, internationalFriendlyWeight: 0.5, clubFriendlyWeight: 0.3,
  handicapSmoothingFactor: 0.274
})

export const CLOSED_WDL = Object.freeze({
  recommendationOdds: 100, handicapRecommendationThreshold: 68,
  handicapReverseThreshold: 47, singleRecommendationThreshold: 72
})

export const CLOSED_GOALS = Object.freeze({
  minimumProbability: 5, minimumExpectedValue: 1.05, minimumOdds: 1.01,
  maximumOdds: 50, maximumSelections: 0
})

// Halton 序列均匀覆盖各维度，避免按上轮参数做局部搜索
function fraction(index, base) {
  let result = 0
  let weight = 1
  while (index > 0) {
    weight /= base
    result += (index % base) * weight
    index = Math.floor(index / base)
  }
  return result
}

const round = value => Math.round(value * 100) / 100
const choose = (values, index, base) => values[Math.floor(fraction(index, base) * values.length)]

export function modelGrid(competition) {
  const weights = [[1, 0.5, 0.3], [1, 0, 0], [1.4, 0.25, 0.15], [1.8, 0.55, 0.4],
    [2.2, 0.8, 0.65], [2.8, 0, 0], [1.2, 0.75, 0.8], [2, 0.3, 0.2]]
  return Array.from({ length: SETTINGS.modelCount }, (_, index) => {
    if (!index) return NEUTRAL
    const [officialMatchWeight, internationalFriendlyWeight, clubFriendlyWeight] = weights[index % weights.length]
    const broad = index % 5 === 0
    const worldCup = competition === 'WORLD_CUP'
    return {
      hostTeamGoalFactor: worldCup ? round(0.65 + 1.2 * fraction(index, 7)) : NEUTRAL.hostTeamGoalFactor,
      homeTeamGoalFactor: round(broad ? 0.5 + 1.7 * fraction(index, 3) : 0.85 + 0.62 * fraction(index, 3)),
      seedTeamGoalFactor: worldCup ? round(0.85 + 1.5 * fraction(index, 11)) : NEUTRAL.seedTeamGoalFactor,
      officialMatchWeight, internationalFriendlyWeight, clubFriendlyWeight,
      handicapSmoothingFactor: Math.round(800 * fraction(index, 5)) / 1000
    }
  })
}

export function wdlRules(count) {
  const result = []
  for (const recommendationOdds of [1, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.8, 2]) {
    for (const handicapRecommendationThreshold of [0, 35, 50, 68, 100]) {
      for (const handicapReverseThreshold of [0, 45, 55, 65, 100]) {
        for (const singleRecommendationThreshold of [0, 40, 50, 60, 72, 100]) {
          result.push({ recommendationOdds, handicapRecommendationThreshold, handicapReverseThreshold, singleRecommendationThreshold })
        }
      }
    }
  }
  for (let i = 1; result.length < count; i++) {
    const threshold = base => round(i % 4 === 0 ? fraction(i, base) * 100 : 24 + fraction(i, base) * 55)
    result.push({
      recommendationOdds: round(1 + 1.7 * fraction(i, 2) ** 1.5),
      handicapRecommendationThreshold: threshold(3),
      handicapReverseThreshold: threshold(5),
      singleRecommendationThreshold: threshold(7)
    })
  }
  return result.slice(0, count)
}

export function goalsRules(count) {
  const result = []
  const seen = new Set()
  for (let i = 1; result.length < count; i++) {
    const min = choose([1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 6, 8, 10], i, 5)
    const max = choose([3.5, 4, 4.5, 5, 6, 7, 8, 10, 12, 15, 20, 30, 50, 100, 1000], i, 7)
    if (max < min) continue
    const rule = {
      minimumProbability: choose([0, 2.5, 5, 7.5, 10, 12.5, 15, 17.5, 20, 22.5, 25, 27.5, 30], i, 2),
      minimumExpectedValue: choose([0, 0.5, 0.7, 0.8, 0.9, 0.95, 1, 1.05, 1.1, 1.15, 1.2, 1.3, 1.5, 1.8, 2], i, 3),
      minimumOdds: min, maximumOdds: max, maximumSelections: choose([1, 2, 3, 4], i, 11)
    }
    const key = JSON.stringify(rule)
    if (seen.has(key)) continue
    seen.add(key)
    result.push(rule)
  }
  return result
}
