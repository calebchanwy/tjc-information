const sidebar = document.querySelector('.sidebar')
const menu = document.querySelector('#menu')
const header = document.querySelector('header')
const groups = [
  ['Getting started', [['index.html', 'Start here'], ['setup.html', 'Install and connect']]],
  ['Prepare slides', [
    ['customise.html', 'Edit and personalise'], ['service.html', 'Sermons and hymns'],
    ['bible.html', 'Bible references'], ['slides.html', 'Welcome and notices'],
    ['pdf.html', 'PDF documents'], ['google-slides.html', 'Websites and videos']
  ]],
  ['Run the service', [['displaying.html', 'Display and update'], ['remote.html', 'Phone or tablet remote (Extended)'],
    ['control4.html', 'Control4 room control (Extended)'], ['obsbot.html', 'OBSBOT cameras (Extended)'],
    ['automations.html', 'Automations (Extended)']]],
  ['Maintain', [['settings.html', 'Settings, updates and backups']]]
]
const guideNav = sidebar.querySelector('nav')
guideNav.replaceChildren()
const currentPage = location.pathname.split('/').pop() || 'index.html'
for (const [title, pages] of groups) {
  const group = document.createElement('div')
  group.className = 'guide-nav-group'
  const heading = document.createElement('strong')
  heading.textContent = title
  group.append(heading)
  for (const [href, label] of pages) {
    const link = document.createElement('a')
    link.href = href
    link.textContent = label
    if (href === currentPage) link.setAttribute('aria-current', 'page')
    group.append(link)
  }
  guideNav.append(group)
}
const headings = [...document.querySelectorAll('main h2[id]')]
const sections = document.createElement('nav')
sections.setAttribute('aria-label', 'On this page')
sections.innerHTML = '<strong>On this page</strong>'
sidebar.append(sections)

const links = headings.map(heading => {
  const link = document.createElement('a')
  link.href = `#${heading.id}`
  link.textContent = heading.textContent
  sections.append(link)
  return link
})

let active
function highlightSection() {
  const top = header.offsetHeight * 1.5
  const atEnd = window.scrollY > 0 && Math.ceil(window.scrollY + window.innerHeight) >= document.documentElement.scrollHeight
  const index = headings.findLastIndex(heading => heading.getBoundingClientRect().top <= top)
  const current = atEnd ? links.at(-1) : links[Math.max(0, index)]
  if (!current) return
  if (current === active) return
  active?.removeAttribute('aria-current')
  current.setAttribute('aria-current', 'location')
  active = current
}

function setMenu(open) {
  menu.setAttribute('aria-expanded', String(open))
  sidebar.classList.toggle('open', open)
}

menu.hidden = false
menu.addEventListener('click', () => setMenu(!sidebar.classList.contains('open')))
sidebar.addEventListener('click', event => {
  if (event.target.closest('a')) setMenu(false)
})
function closeOutside(event) {
  if (sidebar.classList.contains('open') && !menu.contains(event.target) && !sidebar.contains(event.target)) setMenu(false)
}
document.addEventListener('click', closeOutside)
document.addEventListener('focusin', closeOutside)
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && sidebar.classList.contains('open')) {
    setMenu(false)
    menu.focus()
  }
})
window.addEventListener('scroll', highlightSection)
window.addEventListener('resize', () => {
  if (!menu.offsetWidth) setMenu(false)
  highlightSection()
})
highlightSection()

const viewer = document.createElement('dialog')
viewer.setAttribute('aria-label', 'Enlarged screenshot')
viewer.innerHTML = '<header><span>Scroll to explore</span><button type="button">Close &times;</button></header><div></div>'
document.body.append(viewer)
const frame = viewer.querySelector('div')
viewer.addEventListener('click', () => viewer.close())
for (const link of document.querySelectorAll('figure a:has(img)')) {
  link.addEventListener('click', event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    const enlarged = link.querySelector('img').cloneNode()
    enlarged.loading = 'eager'
    frame.replaceChildren(enlarged)
    viewer.showModal()
    frame.scrollTo(link.dataset.zoom === 'right' ? frame.scrollWidth : 0, 0)
    viewer.querySelector('span').hidden = frame.scrollWidth <= frame.clientWidth && frame.scrollHeight <= frame.clientHeight
  })
}
