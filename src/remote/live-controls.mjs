export function createRemoteLiveControls({ getState, show, pdf, google }) {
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

export function bindRemoteRequests(api, controls) {
  const live = createRemoteLiveControls(controls)
  api.onRemoteRequest(async ({ id, action, command }) => {
    let result
    try {
      const data = action === 'state' ? live.getState()
        : action === 'command' ? await live.execute(command) : null
      if (!data) throw new Error('Unsupported remote request.')
      result = { ok: true, data }
    } catch (error) {
      console.error('Unable to handle remote request', error)
      result = { ok: false, error: error.message }
    }
    api.replyRemoteRequest(id, result)
      .catch(error => console.error('Unable to acknowledge remote request', error))
  })
}
