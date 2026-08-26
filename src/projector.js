function setVerse(d){
  document.getElementById('title-en') && (document.getElementById('title-en').textContent = d.englishTitle || 'English')
  document.getElementById('title-zh') && (document.getElementById('title-zh').textContent = d.chineseTitle || 'Chinese')
  document.getElementById('english').textContent = d.english || 'English Book'
  document.getElementById('chinese').textContent = d.chinese || 'Chinese Book'
  document.getElementById('chapter').textContent = d.chapter || 'Chapter'
  document.getElementById('verse').textContent = d.verse || 'Verse'
  document.getElementById('service').textContent = d.service || ''
}

// Wire to exposed API
if (window.electronAPI && window.electronAPI.onVerse) {
  window.electronAPI.onVerse((data) => {
    setVerse(data)
  })
}

// initial
setVerse({})
