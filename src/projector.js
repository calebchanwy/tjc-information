const projectorSlide = document.getElementById('projector-slide')
let liveSlide = window.Presentation.defaults('welcome')
let aspectRatio = 'auto'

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

function showSlide(data) {
  liveSlide = window.Presentation.normalize(data)
  window.Presentation.render(projectorSlide, liveSlide)
  window.Presentation.fit(projectorSlide)
}

window.electronAPI?.onVerse?.(data => { if (data) showSlide(data) })
window.electronAPI?.onProjectorSize?.(updateProjectorAspectRatio)
window.electronAPI?.getProjectorSize?.().then(updateProjectorAspectRatio)
  .catch(error => console.error('Unable to read the projector aspect ratio', error))
window.addEventListener('resize', resizeProjector)
setInterval(() => {
  if (liveSlide.type !== 'welcome') return
  if (window.Presentation.updateWelcomeClock(projectorSlide, liveSlide)) showSlide(liveSlide)
}, 1000)
document.fonts.ready.then(() => window.Presentation.fit(projectorSlide))
document.fonts.addEventListener('loadingdone', () => window.Presentation.fit(projectorSlide))
showSlide(liveSlide)
