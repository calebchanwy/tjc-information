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
      assert.match(image, /\bwidth="\d+"/, `${page}: image width missing`)
      assert.match(image, /\bheight="\d+"/, `${page}: image height missing`)
    }
    for (const [video] of html.matchAll(/<video\b[^>]*>/g)) {
      assert.match(video, /\bcontrols\b/, `${page}: video controls missing`)
      assert.match(video, /\bpreload="none"/, `${page}: videos should load on demand`)
      assert.match(video, /\baria-label="[^"]+"/, `${page}: video description missing`)
    }
  }
})

test('Guides share task-grouped navigation and avoid obsolete language instructions', () => {
  const expected = ['index.html', 'setup.html', 'displaying.html', 'customise.html', 'bible.html', 'service.html', 'slides.html', 'google-slides.html', 'settings.html']
  for (const page of pages) {
    const html = fs.readFileSync(path.join(directory, page), 'utf8')
    const nav = html.match(/<nav aria-label="User guides">([\s\S]*?)<\/nav>/)?.[1]
    assert.ok(nav, `${page}: guide navigation missing`)
    assert.deepEqual([...nav.matchAll(/href="([^"]+)"/g)].map(match => match[1]), expected, `${page}: inconsistent navigation`)
    assert.match(nav, new RegExp(`href="${page.replace('.', '\\.')}" aria-current="page"`), `${page}: current page missing`)
    assert.doesNotMatch(html, /globe menu|Schedule lookup indexes|Concurrent preview requests share/, `${page}: obsolete UI or implementation detail`)
  }
})
