const labels = {
  PREVIOUS: '含上届', CURRENT: '仅本届', STABLE: '稳健', AGGRESSIVE: '激进', SHARED: '共用',
  WDL: '胜平负', GOALS: '进球数', ACTIVE: '启用', CLOSED: '未通过', NO_DATA: '无赔率样本',
  INSUFFICIENT_DATA: '样本不足', PREVIOUS_EDITION_FALLBACK: '沿用含上届'
}
const pct = value => Number.isFinite(value) ? (value * 100).toFixed(2) + '%' : '—'
const row = cells => '| ' + cells.join(' | ') + ' |'
const title = group => [labels[group.range], labels[group.market], labels[group.preset]].join(' · ')
const roi = metrics => pct(metrics.roi)
const roiWithStake = metrics => metrics.totalStake ? roi(metrics) + ' / ' + metrics.totalStake : '—'

export function markdown({ manifest, groups, results, summary, replay }) {
  const active = results.flatMap(s => s.rows).filter(r => r.status === 'ACTIVE')
  const uncertain = active.filter(r => r.validationInterval?.[0] <= 0 && r.validationInterval?.[1] >= 0).length
  const relaxed = results.filter(s => s.windowRelaxed).map(s => s.name + '（' + labels[s.range] + '）')
  const lines = [
    '# 全赛事投注回测 ' + manifest.date, '',
    '共核验 ' + summary.checked + ' 套，启用 ' + summary.active + ' 套，未通过 ' + summary.closed +
      ' 套，无赔率样本 ' + summary.noData + ' 套，样本不足 ' + summary.insufficient + ' 套，沿用含上届 ' + summary.fallback + ' 套。',
    '每注投入 1 单位。各组 ROI 按总返奖除以总投入再减 1 汇总。两种范围包含重复比赛，稳健与激进为可切换档位，不能相加。无投注显示“—”。', '',
    '**泛化风险**　' + active.length + ' 套启用方案中有 ' + uncertain + ' 套的验证期 ROI 95% 区间包含零。' +
      groups.filter(g => g.firstChoice.roi < 0).length + ' 组训练首选在验证期亏损。下表的最终方案通过了历史筛选，收益包含选择偏差。', '',
    '## 同一批历史比赛上的新旧方案', '',
    '| 范围 · 玩法 · 方案 | 原启用 → 新启用 | 原全量 ROI | 新全量 ROI | 新注数 | 原验证 ROI | 新验证 ROI | 新验证注数 | 新验证净收益 |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |'
  ]
  for (const g of groups) lines.push(row([title(g), g.activeBefore + ' → ' + g.activeAfter, roi(g.before.full),
    roi(g.after.full), g.after.full.totalStake, roi(g.before.validation), roi(g.after.validation),
    g.after.validation.totalStake, g.after.validation.netProfit.toFixed(2)]))
  lines.push('', '## 过拟合检查', '',
    '下表每格为 ROI / 注数。首选在训练结束时锁定，直接按后续比赛结算，包含最终未获准启用的赛事。滚动结果来自训练期内用前段选参、在下一段结算的两折诊断。两者都不参与候选排名。', '',
    '新增段从 ' + manifest.settings.recentFrom + ' 开始，只统计验证期内新增的比赛。最终方案使用验证段做准入，历史样本也可能被早期研究使用。全量及准入后的正收益不能证明未来盈利。', '',
    '| 范围 · 玩法 · 方案 | 训练期滚动 | 训练首选在验证期 | 训练首选在新增段 | 最终方案在验证期 | 最终方案在新增段 |',
    '| --- | ---: | ---: | ---: | ---: | ---: |')
  for (const g of groups) lines.push(row([title(g), ...[g.rolling, g.firstChoice, g.firstRecent, g.after.validation, g.after.recent].map(roiWithStake)]))
  lines.push('', '### 将准入决策提前到新增比赛之前', '',
    '固定原训练日期和候选集，只用 ' + replay.cutoff + ' 以前的赛果复核准入条件，历史验证不足 6 场时不启用。下表仅结算该日期起的比赛，包含在此期间有比赛的赛事。此项回放不改动正式方案，反映筛选方法在后续时间段的表现。', '',
    '| 范围 · 玩法 · 方案 | 有足够早期样本的赛事 | 截点时通过 | 新增注数 | 返奖 | 净收益 | 新增 ROI |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: |')
  for (const g of replay.groups) lines.push(row([title({ ...g, market: g.preset === 'SHARED' ? 'GOALS' : 'WDL' }),
    g.eligibleScopes, g.activeScopes, g.metrics.totalStake, g.metrics.totalReturn.toFixed(2), g.metrics.netProfit.toFixed(2), roi(g.metrics)]))
  lines.push('', '## 每项方案的结算', '',
    '胜平负按命中场次计算命中率，进球数按命中注数计算。验证区间按比赛日重抽样 1,000 次，未修正多次筛选的影响。采样率和命中率为全量值。“未通过”表示冻结名单中没有满足所有门槛的方案。', '')
  for (const range of ['PREVIOUS', 'CURRENT']) {
    lines.push('### ' + labels[range], '',
      '| 赛事 | 玩法 | 档位 | 状态 | 有赔率场次 | 注数 | 采样率 | 命中率 | 原 ROI | 新 ROI | 训练 ROI | 验证 ROI / 注数 | 验证 95% 区间 |',
      '| --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |')
    for (const s of results.filter(s => s.range === range)) for (const r of s.rows) {
      const m = r.after.full
      lines.push(row([s.name, labels[r.market], labels[r.preset], labels[r.status], m.availableMatchCount, m.totalStake,
        pct(m.samplingRate), pct(r.market === 'GOALS' ? m.selectionHitRate : m.hitRate),
        roi(r.before.full), roi(m), roi(r.after.training), roiWithStake(r.after.validation), r.validationInterval?.map(pct).join(' 至 ') ?? '—']))
    }
    lines.push('')
  }
  lines.push('## 样本、搜索与门槛', '',
    '- 优先采样率窗口无解且按原硬下限通过的范围有 ' + relaxed.length + ' 个' + (relaxed.length ? '，分别为' + relaxed.join('、') : '') + '。',
    '- 使用项目的 17 个赛事分组，欧国联归入世界杯，意大利杯归入意甲，苏足总杯排除。进球数在两个档位间共用同范围的稳健模型。',
    '- 仅使用比赛日前的历史训练球队强度，按常规时间比分及体彩赔率结算。按完整比赛日约 70% 训练、30% 验证，训练至少 10 场，验证至少 6 场。',
    '- 训练按 3 个连续时间块计分，收益向固定先验收缩，并扣除不确定性、跨块波动、下行风险和相邻阈值退化。旧方案仅用于原采样率窗口及同快照对照。',
    '- 每范围搜索 ' + manifest.settings.modelCount + ' 个固定模型，粗搜每场 8,000 次模拟，入围最多 4 个模型精搜，每场 50,000 次。每个入围模型搜索胜平负和进球数规则各 ' + manifest.settings.finalRules + ' 组。',
    '- 胜平负稳健和激进各冻结至多 24 个候选。先按训练排序尝试原训练采样率上下 3 个百分点，再按原赛事下限。稳健全量 ROI 至少 5%，两档训练和验证 ROI 均非负。激进训练与全量 ROI 均高于稳健，各段采样率不超过稳健。',
    '- 进球数按 33.3%、25%、20%、10% 逐级检查采样率和单注命中率，三段均严格高于相应档位。训练和全量 ROI 为正，验证 ROI 非负。按稳健模型预先生成分支，含首选诊断在内至多验证 12 个候选。两种玩法共享模型，验证结果相关。',
    '- 验证期只检查门槛，禁止按验证 ROI 重排或追加候选。结算使用页面算法逐项复核。参数、时间分界、候选数、滚动结果和数据指纹见同名 JSON。',
    '- 本次运行使用 ' + manifest.workers + ' 个搜索线程和 ' + manifest.parallelism + ' 个 Java 回测线程。数据快照 SHA-256 为 `' + manifest.snapshot + '`。', '')
  return lines.join('\n')
}
