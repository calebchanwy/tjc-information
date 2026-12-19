(function (root) {
  function clearSessionData(controls) {
    const sharedFields = ['englishTitle', 'chineseTitle', 'service']
    const fieldsBySlide = {
      bible: ['englishBook', 'chineseBook', 'chapter', 'verse'],
      hymns: ['hymnNumbers', 'selectedHymn'],
      hymnal: ['hymnNumbers', 'selectedHymn']
    }
    const clear = (value, fields) => {
      const result = { ...value }
      for (const field of fields) if (field in result) result[field] = ''
      return result
    }
    const drafts = Object.fromEntries(Object.entries(controls.drafts).map(([id, draft]) =>
      [id, clear(draft, [...sharedFields, ...(fieldsBySlide[id] ?? [])])]))
    return { ...controls, drafts, shared: clear(controls.shared, sharedFields) }
  }
  if (typeof module !== 'undefined') module.exports = { clearSessionData }
  else root.clearSessionData = clearSessionData
})(typeof window !== 'undefined' ? window : globalThis)
