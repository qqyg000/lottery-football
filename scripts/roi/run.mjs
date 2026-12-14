import assert from 'node:assert/strict'
import path from 'node:path'
import { snapshotOptions, collect, save, read } from './predictions.mjs'

const [directory, base, workers, parallelism] = process.argv.slice(2)
const options = await snapshotOptions(directory, base, Number(parallelism))
const file = path.join(directory, 'snapshot.json')
const prior = await read(file).catch(error => {
  if (error.code !== 'ENOENT') throw error
})
if (prior) assert.equal(prior.snapshot, options.snapshot, '输入数据或预测代码发生变化，请新建快照')
await save(file, options)
const fingerprints = await collect(options)
if (!process.argv.includes('--collect-only')) {
  const { optimize } = await import('./optimize.mjs')
  await optimize({ ...options, workers: Number(workers), fingerprints }, process.argv.includes('--apply'))
}
