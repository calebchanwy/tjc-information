const test = require('node:test')
const assert = require('node:assert/strict')
const { createRemoteLiveControls } = require('../src/remote/live-controls.mjs')

test('Remote live controls restrict commands to available slides and the current live presentation', async () => {
  let state = { slides: [{ id: 'custom-1', label: 'Custom' }], live: { type: 'welcome' }, busy: false }
  const calls = []
  const controls = createRemoteLiveControls({
    getState: () => state,
    show: async slide => { calls.push(['show', slide]); return { ok: true } },
    pdf: async page => { calls.push(['pdf', page]); return { ok: true } },
    google: async direction => { calls.push(['google', direction]); return { ok: true } }
  })
  assert.equal((await controls.execute({ action: 'show', slide: 'custom-1' })).ok, true)
  assert.equal((await controls.execute({ action: 'show', slide: 'blank' })).ok, true)
  assert.equal((await controls.execute({ action: 'show', slide: 'hidden' })).ok, false)
  assert.equal((await controls.execute({ action: 'pdf', page: 1 })).ok, false)
  assert.equal((await controls.execute({ action: 'google', direction: 'next' })).ok, false)
  state.live = { type: 'pdf', pdfPages: 4 }
  for (const page of [0, -1, 1.5, 5, NaN]) assert.equal((await controls.execute({ action: 'pdf', page })).ok, false)
  assert.equal((await controls.execute({ action: 'pdf', page: 3 })).ok, true)
  state.live = { googleSlides: true }
  assert.equal((await controls.execute({ action: 'google', direction: 'next' })).ok, true)
  assert.equal((await controls.execute({ action: 'google', direction: 12 })).ok, true)
  assert.equal((await controls.execute({ action: 'google', direction: 0 })).ok, false)
  state.busy = true
  assert.equal((await controls.execute({ action: 'show', slide: 'blank' })).ok, false)
  assert.deepEqual(calls, [['show', 'custom-1'], ['show', 'blank'], ['pdf', 3], ['google', 'next'], ['google', 12]])
})

test('Remote live controls surface projector failures', async () => {
  const controls = createRemoteLiveControls({
    getState: () => ({ busy: false, slides: [] }),
    show: async () => ({ ok: false, error: 'Projector closed' })
  })
  assert.deepEqual(await controls.execute({ action: 'show', slide: 'blank' }), { ok: false, error: 'Projector closed' })
  assert.equal((await controls.execute({ action: 'edit' })).ok, false)
})
