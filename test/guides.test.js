const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const directory = path.join(__dirname, '../docs')
const pages = fs.readdirSync(directory).filter(file => file.endsWith('.html'))

test('User guides have working local links, anchors and media', () => {
  for (const page of pages) {
    const html = fs.readFileSync(path.join(directory, page), 'utf8')
    const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1])
    assert.equal(new Set(ids).size, ids.length, `${page}: duplicate anchor`)
    for (const [, attribute, value] of html.matchAll(/\b(href|src|poster)="([^"]+)"/g)) {
      if (/^(?:https?:|mailto:)/.test(value)) continue
      const [file, anchor] = value.split('#')
      const target = path.resolve(directory, file || page)
      assert.ok(target.startsWith(directory + path.sep), `${page}: link outside guides`)
      assert.ok(fs.existsSync(target), `${page}: missing ${attribute} ${value}`)
      if (anchor) {
        const destination = fs.readFileSync(target, 'utf8')
        assert.ok(destination.includes(`id="${anchor}"`), `${page}: missing anchor ${value}`)
      }
    }
    for (const [image] of html.matchAll(/<img\b[^>]*>/g)) {
      assert.match(image, /\balt="[^"]+"/, `${page}: screenshot needs meaningful alt text`)
      const file = image.match(/\bsrc="([^"]+)"/)?.[1]
      const bytes = fs.readFileSync(path.join(directory, file))
      assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', `${page}: invalid PNG`)
      assert.ok(bytes.readUInt32BE(16) > 0 && bytes.readUInt32BE(20) > 0, `${page}: empty image`)
    }
    for (const [video] of html.matchAll(/<video\b[^>]*>/g)) {
      assert.match(video, /\bcontrols\b/, `${page}: video controls missing`)
      assert.match(video, /\bpreload="none"/, `${page}: videos should load on demand`)
      assert.match(video, /\baria-label="[^"]+"/, `${page}: video description missing`)
    }
  }
})

test('Guides share task-grouped navigation and avoid obsolete language instructions', () => {
  const script = fs.readFileSync(path.join(directory, 'guides.js'), 'utf8')
  for (const page of pages) {
    assert.equal([...script.matchAll(new RegExp(`\\['${page.replace('.', '\\.')}',`, 'g'))].length, 1, `${page}: missing or duplicated navigation`)
  }
  assert.match(script, /Getting started/)
  assert.match(script, /Prepare slides/)
  assert.match(script, /Run the service/)
  assert.match(script, /Maintain/)
  assert.match(script, /setAttribute\('aria-current', 'page'\)/)
  for (const page of pages) {
    const html = fs.readFileSync(path.join(directory, page), 'utf8')
    const nav = html.match(/<nav aria-label="User guides">([\s\S]*?)<\/nav>/)?.[1]
    assert.ok(nav, `${page}: guide navigation missing`)
    assert.match(nav, /href="index.html"/, `${page}: no-JavaScript directory link missing`)
    assert.match(html, /<script defer src="guides.js"><\/script>/, `${page}: shared navigation missing`)
    assert.doesNotMatch(html, /globe menu|Schedule lookup indexes|Concurrent preview requests share/, `${page}: obsolete UI or implementation detail`)
  }
})

test('Every instructional section has media or a link to a shared illustration', () => {
  for (const page of pages.filter(page => page !== 'index.html')) {
    const html = fs.readFileSync(path.join(directory, page), 'utf8')
    const sections = html.split(/<h2\b/).slice(1)
    assert.ok(sections.length > 0, `${page}: no sections`)
    for (const section of sections) {
      const linkedIllustration = [...section.matchAll(/href="#([^"]+)"/g)].some(([, anchor]) =>
        [...html.matchAll(/<figure\b[^>]*\bid="([^"]+)"[^>]*>[\s\S]*?<\/figure>/g)]
          .some(([figure, id]) => id === anchor && /<(?:img|video)\b/.test(figure)))
      assert.ok(/<(?:img|video)\b/.test(section) || linkedIllustration,
        `${page}: no media or shared illustration for ${section.split('</h2>')[0]}`)
    }
    assert.doesNotMatch(html, /<details\b/, `${page}: instructional media should not be collapsed`)
  }
})
