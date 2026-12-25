const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const postcss = require('postcss')

const css = fs.readFileSync(path.join(__dirname, '../src/styles/interactions.css'), 'utf8')
const root = postcss.parse(css)

test('interaction styling is loaded only by Control Center, not the projector', () => {
  const admin = fs.readFileSync(path.join(__dirname, '../src/admin.html'), 'utf8')
  const projector = fs.readFileSync(path.join(__dirname, '../src/projector.html'), 'utf8')
  assert.match(admin, /href="styles\/interactions.css"/)
  assert.doesNotMatch(projector, /interactions.css/)
  root.walkRules(rule => {
    if (rule.parent.type === 'atrule' && rule.parent.name === 'keyframes') return
    assert.ok(rule.selectors.every(selector => selector.trim().startsWith('.admin-page')), rule.selector)
    assert.doesNotMatch(rule.selector, /\.slide-canvas|#obsbot-stick/)
  })
})

test('interaction motion avoids layout properties and never transitions joystick movement', () => {
  root.walkDecls('transition', declaration => {
    if (declaration.value.startsWith('none')) return
    assert.doesNotMatch(declaration.value, /\ball\b|transform|width|height|padding|margin|top|left/)
  })
  const animations = []
  root.walkAtRules('keyframes', animation => {
    animation.walkDecls(declaration => animations.push(declaration.prop))
  })
  assert.deepEqual(animations, ['opacity', 'opacity'])
  assert.match(css, /hover: hover\) and \(pointer: fine/)
  assert.match(css, /:not\(:disabled\):not\(\[aria-disabled=true\]\):not\(\[draggable=true\]\)/)
})

test('reduced motion disables inherited transitions and animations while retaining focus feedback', () => {
  const reduced = root.nodes.find(node => node.type === 'atrule' && node.params === '(prefers-reduced-motion: reduce)')
  assert.ok(reduced)
  const disabled = []
  reduced.walkDecls(declaration => {
    if (['animation', 'transition'].includes(declaration.prop)) {
      assert.equal(declaration.value, 'none')
      assert.equal(declaration.important, true)
      disabled.push(declaration.prop)
    }
  })
  assert.deepEqual(disabled, ['animation', 'transition'])
  assert.match(css, /:focus-visible\s*\{[^}]*outline: 2px/)
})
