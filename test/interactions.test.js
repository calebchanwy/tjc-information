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

  test('all controls receive feedback and disclosures animate without changing layout', () => {
    assert.match(css, /:is\(button, summary, a, label:has\(input\[type=checkbox\]\), \[role=option\]/)
    assert.match(css, /\.admin-page :is\(input, select, textarea\):enabled:hover\s*\{[^}]*border-color:/)
    assert.match(css, /\.admin-page details\[open\] > :not\(summary\)\s*\{[^}]*animation: control-panel-enter/)
    assert.match(css, /\.admin-page details\[open\] > summary\s*\{[^}]*color:/)
    assert.match(css, /\.appearance-fields button:enabled:hover/)
    const remote = fs.readFileSync(path.join(__dirname, '../src/remote/remote.css'), 'utf8')
    assert.match(remote, /button:enabled:hover/)
    assert.match(remote, /button:enabled:active/)
    assert.match(remote, /prefers-reduced-motion: no-preference/)
  })

  test('appearance toolbar uses uniform buttons and flat disclosure feedback', () => {
    const styles = fs.readFileSync(path.join(__dirname, '../src/styles/presentation.css'), 'utf8')
    assert.match(styles, /\.appearance-fields button\s*\{[^}]*border: 1px solid #bccdd7;[^}]*border-radius: 6px;/)
    assert.match(styles, /\.appearance-fields button\[aria-pressed=true\]\s*\{[^}]*box-shadow: inset/)
    assert.match(css, /button\[aria-pressed=true\]:enabled:hover\s*\{[^}]*background-color: #d4eaf2;/)
    assert.match(css, /:not\(\.appearance-fields button\)/)
    assert.match(styles, /\.appearance-advanced summary\s*\{[^}]*padding: 8px 10px;/)
    assert.doesNotMatch(css, /:is\(button, summary, a[^}]*box-shadow: (?:inset|0)/)
  })
  assert.deepEqual(disabled, ['animation', 'transition'])
  assert.match(css, /:focus-visible\s*\{[^}]*outline: 2px/)
})
