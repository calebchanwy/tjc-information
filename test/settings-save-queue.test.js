const test = require('node:test')
const assert = require('node:assert/strict')
const { createSettingsSaveQueue } = require('../src/settings-save-queue')

test('a burst of editor saves writes only the newest complete snapshot', async () => {
  const writes = []
  const queue = createSettingsSaveQueue(async value => {
    writes.push(value)
    return { ok: true }
  })

  const saves = [queue.enqueue({ revision: 1 }), queue.enqueue({ revision: 2 }), queue.enqueue({ revision: 3 })]
  await Promise.all(saves)

  assert.deepEqual(writes, [{ revision: 3 }])
})

test('a synchronous close-time flush discards queued stale snapshots', async () => {
  const writes = []
  const queue = createSettingsSaveQueue(async value => {
    writes.push(value)
    return { ok: true }
  })

  const queued = queue.enqueue({ revision: 1 })
  queue.cancelPending()
  await queued

  assert.deepEqual(writes, [])
})

test('writes stay serialized and a failed snapshot does not discard a newer retry', async () => {
  const writes = []
  let releaseFirst
  const queue = createSettingsSaveQueue(async value => {
    writes.push(value)
    if (value.revision === 1) {
      await new Promise(resolve => { releaseFirst = resolve })
      return { ok: false, error: 'Disk full' }
    }
    return { ok: true }
  })

  const first = queue.enqueue({ revision: 1 })
  await new Promise(resolve => setImmediate(resolve))
  const retry = queue.enqueue({ revision: 2 })
  releaseFirst()

  await assert.rejects(first, /Disk full/)
  await retry
  assert.deepEqual(writes, [{ revision: 1 }, { revision: 2 }])
})
