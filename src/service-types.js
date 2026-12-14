(function (root) {
  function create(data) {
    if (!Array.isArray(data.options) || !data.options.length ||
        !data.options.every(option => Array.isArray(option) && option.length === 2 && option.every(value => typeof value === 'string'))) {
      throw new Error('Invalid service type preset data')
    }
    const options = data.options
    const normalize = value => value.trim().toLowerCase().replace(/\s+/g, ' ')
    const labels = options.map(([english, chinese]) => [english, chinese].filter(Boolean).join(' '))

    function complete(value) {
      const key = normalize(value)
      const index = options.findIndex(([english, chinese], index) =>
        [english, chinese, labels[index]].filter(Boolean).some(label => normalize(label) === key))
      return index === -1 ? value : labels[index]
    }

    return { labels, complete }
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = create(require('./data/service-types.json'))
  else root.ServiceTypesReady = fetch('data/service-types.json').then(response => {
    if (!response.ok) throw new Error(`Unable to load service type presets: ${response.status}`)
    return response.json()
  }).then(data => { root.ServiceTypes = create(data) })
})(typeof window !== 'undefined' ? window : globalThis)
