const projectorSlide = document.getElementById('projector-slide')
let liveSlide = null
let aspectRatio = 'auto'
let fitFrame = null
let resizePending = false
const youtubePlayer = window.createYouTubeProjector({
  window, setTimeout, clearTimeout,
  report: state => window.electronAPI?.reportYouTubeState?.(state)
})

function scheduleProjectorFit(resize = false) {
  resizePending ||= resize
  if (fitFrame !== null) return
  fitFrame = requestAnimationFrame(() => {
    fitFrame = null
    const shouldResize = resizePending
    resizePending = false
    if (shouldResize) resizeProjector()
    else window.Presentation.fit(projectorSlide)
  })
}

function resizeProjector() {
  const size = window.Presentation.projectorFrameSize(window.innerWidth, window.innerHeight, aspectRatio)
  projectorSlide.parentElement.style.width = `${size.width}px`
  projectorSlide.parentElement.style.height = `${size.height}px`
  window.Presentation.fit(projectorSlide)
}

function updateProjectorAspectRatio(size) {
  if (!window.Presentation.projectorRatios.includes(size?.aspectRatio)) {
    console.error('Unable to read the projector aspect ratio.')
    return
  }
  aspectRatio = size.aspectRatio
  resizeProjector()
}

function showSlide(data, generation) {
  liveSlide = window.Presentation.normalize(data)
  window.Presentation.render(projectorSlide, liveSlide, new Date(), { autoplayVideo: true })
  const youtube = liveSlide.embedWebsite && window.Presentation.youtubeURL(liveSlide.websiteUrl)
  youtubePlayer.select(youtube ? projectorSlide.querySelector('iframe.slide-website') : null, youtube, generation)
  window.Presentation.fit(projectorSlide)
}

// Wait for the saved script and live slide rather than flashing a default greeting first.
if (window.electronAPI?.onVerse) window.electronAPI.onVerse((data, generation) => { if (data) showSlide(data, generation) })
else showSlide({ type: 'welcome' })
window.electronAPI?.onYouTubeCommand?.(({ id, action, generation }) => {
  const ok = youtubePlayer.command(action, generation)
  window.electronAPI.reportYouTubeCommandResult({ id, generation, ok })
})
window.electronAPI?.onProjectorSize?.(updateProjectorAspectRatio)
window.electronAPI?.getProjectorSize?.().then(updateProjectorAspectRatio)
  .catch(error => console.error('Unable to read the projector aspect ratio', error))
window.addEventListener('resize', () => scheduleProjectorFit(true))
fetch('data/hymns.json').then(response => {
  if (!response.ok) throw new Error(`Failed to load hymn titles: ${response.status}`)
  return response.json()
}).then(titles => {
  window.Presentation.setHymnTitles(titles)
  if (['hymns', 'hymnal', 'communion'].includes(liveSlide?.type) && liveSlide.showHymnTitles) showSlide(liveSlide)
}).catch(error => console.error('Unable to load hymn titles', error))
setInterval(() => {
  if (liveSlide?.type !== 'welcome') return
  if (window.Presentation.updateWelcomeClock(projectorSlide, liveSlide)) showSlide(liveSlide)
}, 1000)
document.fonts.ready.then(() => scheduleProjectorFit())
document.fonts.addEventListener('loadingdone', () => scheduleProjectorFit())
