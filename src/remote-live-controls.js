;(function (root) {
  function createRemoteLiveControls({ getState, show, pdf, google }) {
    async function execute(command) {
      const state = getState()
      if (state.busy) return { ok: false, error: 'The desktop is updating output. Try again.' }
      if (command.action === 'show') {
        if (command.slide !== 'blank' && !state.slides.some(slide => slide.id === command.slide)) {
          return { ok: false, error: 'This slide is no longer available.' }
        }
        return show(command.slide)
      }
      if (command.action === 'pdf') {
        if (state.live?.type !== 'pdf' || !Number.isSafeInteger(command.page) ||
            command.page < 1 || command.page > state.live.pdfPages) {
          return { ok: false, error: 'Choose a valid page of the live PDF.' }
        }
        return pdf(command.page)
      }
      if (command.action === 'google') {
        if (!state.live?.googleSlides || !(['previous', 'next'].includes(command.direction) ||
            Number.isSafeInteger(command.direction) && command.direction > 0)) {
          return { ok: false, error: 'Google Slides is not live or the slide number is invalid.' }
        }
        return google(command.direction)
      }
      return { ok: false, error: 'Unsupported remote command.' }
    }
    return { getState, execute }
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = { createRemoteLiveControls }
  else root.createRemoteLiveControls = createRemoteLiveControls
})(typeof window !== 'undefined' ? window : globalThis)
