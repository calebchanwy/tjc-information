const test = require('node:test')
const assert = require('node:assert/strict')
const serviceTypes = require('../src/service-types')
const fs = require('node:fs')
const vm = require('node:vm')
const path = require('node:path')

test('browser loads JSON presets before exposing completion helpers', async () => {
  const window = {}
  let requested
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../src/service-types.js'), 'utf8'), {
    window,
    fetch: async url => {
      requested = url
      return { ok: true, json: async () => require('../src/data/service-types.json') }
    }
  })
  await window.ServiceTypesReady
  assert.equal(requested, 'data/service-types.json')
  assert.equal(window.ServiceTypes.labels.length, 17)
  assert.equal(window.ServiceTypes.complete('查經'), 'Bible Study 查經')
})

test('browser reports unavailable and malformed preset data', async () => {
  for (const response of [{ ok: false, status: 404 }, { ok: true, json: async () => ({ options: [] }) }]) {
    const window = {}
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../src/service-types.js'), 'utf8'), {
      window, fetch: async () => response
    })
    await assert.rejects(window.ServiceTypesReady, /service type preset/i)
    assert.equal(window.ServiceTypes, undefined)
  }
})

test('all seventeen original service presets retain their Chinese labels or acronyms', () => {
  assert.equal(serviceTypes.labels.length, 17)
  assert.equal(new Set(serviceTypes.labels).size, 17)
  assert.ok(serviceTypes.labels.includes('Sabbath Service 安息日聚會'))
  assert.ok(serviceTypes.labels.includes('Sabbath Bible Study 安息日查經'))
  assert.deepEqual(serviceTypes.labels.slice(-3), ['NSSC', 'YTTC', 'AMTC'])
})

test('exact English, Chinese and bilingual names complete with canonical preset wording', () => {
  assert.equal(serviceTypes.complete(' sabbath service '), 'Sabbath Service 安息日聚會')
  assert.equal(serviceTypes.complete('安息日聚會'), 'Sabbath Service 安息日聚會')
  assert.equal(serviceTypes.complete('Sabbath Bible Study  安息日查經'), 'Sabbath Bible Study 安息日查經')
  assert.equal(serviceTypes.complete('查經', 'zh-Hans'), 'Bible Study 查经')
  assert.equal(serviceTypes.complete('Bible Study 查经', 'zh-Hant'), 'Bible Study 查經')
  assert.equal(serviceTypes.complete('ytTc'), 'YTTC')
  for (const label of serviceTypes.labels) assert.equal(serviceTypes.complete(label), label)
})

test('partial or custom input is preserved rather than guessed or overwritten', () => {
  for (const value of ['', 'Sabbath', 'Study', 'Custom Service 自訂聚會', 'Sabbath Service Special']) {
    assert.equal(serviceTypes.complete(value), value)
    assert.equal(serviceTypes.complete(value, 'zh-Hans'), value)
  }
})
