const assert = require('node:assert/strict')
const test = require('node:test')
const { isDeepStrictEqual } = require('node:util')
const { registerAutomations } = require('../src/integrations/automations/rules')

test('automation trigger avoids repeated scans of large shared source choice lists', async () => {
  let sourceChecks = 0
  let destinationChecks = 0
  let executions = 0
  const trigger = {
    provider: 'source', deviceId: 'source-1', deviceName: 'Source',
    method: 'signal', value: 1, name: 'Event'
  }
  const sourceChoices = Array.from({ length: 1000 }, (_, index) => ({
    method: 'signal', value: index + 1, name: index === 0 ? 'Event' : `Event ${index + 1}`
  }))
  const source = {
    device: { id: 'source-1', name: 'Source', choices: sourceChoices },
    supports: () => { sourceChecks++; return true }
  }
  const destinationTarget = {
    provider: 'destination', deviceId: 'destination-1', deviceName: 'Destination',
    method: 'activate', value: 1, name: 'Command'
  }
  const destination = {
    device: { id: 'destination-1', name: 'Destination', choices: [{ method: 'activate', value: 1, name: 'Command' }] },
    supports: () => { destinationChecks++; return true },
    actions: new Map([['activate', async () => { executions++ }]]),
    enqueue: (event, command) => Promise.resolve().then(command)
  }
  const projectorTarget = { provider: 'projector', value: 'blank' }
  const rules = Array.from({ length: 8 }, () => ({ enabled: true, trigger, action: projectorTarget }))
  rules.push({ enabled: true, trigger, action: destinationTarget })
  let baselineChecks = 0
  function legacyResolve(provider, device, target) {
    return device.choices.filter(() => {
      baselineChecks++
      return true
    }).map(({ method, value, name }) => ({
      provider, deviceId: device.id, deviceName: device.name, method, value, name
    })).find(choice => isDeepStrictEqual(choice, target))
  }
  for (let index = 0; index < 8; index++) {
    assert.ok(legacyResolve('source', source.device, trigger))
  }
  assert.ok(legacyResolve('destination', destination.device, destinationTarget))
  assert.equal(baselineChecks, 8001, 'the previous lookup scanned all choices for each matching rule')

  const notices = []
  const automations = registerAutomations({
    ipcMain: { handle() {} },
    isAdminFrame: () => true,
    instances: new Map([['source', source], ['destination', destination]]),
    store: {
      device: { automations: rules },
      controls: { hiddenSlides: [], drafts: {} }
    }
  })

  automations.trigger({ sender: { send: (channel, result) => notices.push(result) } }, 'source', 1, 'signal')
  await new Promise(resolve => setImmediate(resolve))

  assert.equal(sourceChecks, 1, 'one support check for the first matching source choice')
  assert.equal(destinationChecks, 1, 'one support check for the destination choice')
  assert.equal(sourceChecks + destinationChecks, 2, 'optimized source and destination lookup work')
  assert.equal(executions, 1)
  assert.deepEqual(notices.map(({ status }) => status).sort(), ['ran', ...Array(8).fill('show')])
})
