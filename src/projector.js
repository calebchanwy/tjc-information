const projectorSlide = document.getElementById('projector-slide')
let liveSlide = window.Presentation.defaults('welcome')

function showSlide(data) {
  liveSlide = window.Presentation.normalize(data)
  window.Presentation.render(projectorSlide, liveSlide)
  window.Presentation.fit(projectorSlide)
}

window.electronAPI?.onVerse(showSlide)
window.addEventListener('resize', () => window.Presentation.fit(projectorSlide))
setInterval(() => {
  if (liveSlide.type === 'welcome') showSlide(liveSlide)
}, 1000)
document.fonts.ready.then(() => window.Presentation.fit(projectorSlide))
document.fonts.addEventListener('loadingdone', () => window.Presentation.fit(projectorSlide))
showSlide(liveSlide)
