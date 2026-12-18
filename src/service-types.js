(function (root) {
  function create(data) {
    if (!Array.isArray(data.options) || !data.options.length ||
        !data.options.every(option => Array.isArray(option) && option.length === 3 && option.every(value => typeof value === 'string'))) {
      throw new Error('Invalid service type preset data')
    }
    const options = data.options
    const normalize = value => value.trim().toLowerCase().replace(/\s+/g, ' ')
    const label = (english, chinese) => chinese ? `${english} ${chinese}` : english
    const labelPairs = options.map(([english, zh, zhHans]) => ({
      zh: label(english, zh), zhHans: label(english, zhHans)
    }))
    const labels = labelPairs.map(pair => pair.zh)
    const simplified = labelPairs.map(pair => pair.zhHans)
    const labelsFor = language => language === 'zh-Hans' ? simplified : labels

    function complete(value, language) {
      const key = normalize(value)
      const index = options.findIndex((names, index) =>
        [...names, labels[index], simplified[index]].some(name => name && normalize(name) === key))
      return index === -1 ? value : labelsFor(language)[index]
    }

    return { labels, labelPairs, labelsFor, complete }
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = create(require('./data/service-types.json'))
  else root.ServiceTypesReady = fetch('data/service-types.json').then(response => {
    if (!response.ok) throw new Error(`Unable to load service type presets: ${response.status}`)
    return response.json()
  }).then(data => { root.ServiceTypes = create(data) })
})(typeof window !== 'undefined' ? window : globalThis)
