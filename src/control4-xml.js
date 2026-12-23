const entities = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }

function escapeXML(value) {
  return String(value).replace(/[<>&"']/g, char => `&${{ '<': 'lt', '>': 'gt', '&': 'amp', '"': 'quot', "'": 'apos' }[char]};`)
}

function decode(text) {
  return text.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-z]+);/g, (match, entity) => {
    if (entity[0] !== '#') {
      if (!Object.hasOwn(entities, entity)) throw new Error(`Unknown XML entity ${match}.`)
      return entities[entity]
    }
    const code = entity[1] === 'x' ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10)
    if (!(code >= 0 && code <= 0x10ffff)) throw new Error(`Invalid XML character ${match}.`)
    return String.fromCodePoint(code)
  })
}

// Small non-validating reader for Director replies: elements, attributes, text, CDATA and
// entities. DOCTYPE declarations are refused so replies cannot define entities.
function parseXML(text) {
  if (typeof text !== 'string') throw new Error('XML must be text.')
  const root = { name: '#document', attributes: {}, children: [] }
  const stack = [root]
  const name = /[A-Za-z_][\w.:-]*/y
  const attribute = /\s+([A-Za-z_][\w.:-]*)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/y
  let index = 0
  function fail(message) {
    throw new Error(`${message} at offset ${index}.`)
  }
  function skip(open, close) {
    const end = text.indexOf(close, index + open.length)
    if (end === -1) fail(`Unterminated ${open}`)
    const content = text.slice(index + open.length, end)
    index = end + close.length
    return content
  }
  while (index < text.length) {
    const top = stack.at(-1)
    if (text[index] !== '<') {
      const end = text.indexOf('<', index)
      const content = text.slice(index, end === -1 ? text.length : end)
      if (stack.length === 1) {
        if (content.trim()) fail('Text outside the root element')
      } else {
        top.children.push(decode(content))
      }
      index = end === -1 ? text.length : end
    } else if (text.startsWith('<?', index)) {
      skip('<?', '?>')
    } else if (text.startsWith('<!--', index)) {
      skip('<!--', '-->')
    } else if (text.startsWith('<![CDATA[', index)) {
      if (stack.length === 1) fail('CDATA outside the root element')
      top.children.push(skip('<![CDATA[', ']]>'))
    } else if (text.startsWith('<!', index)) {
      fail('Unsupported XML declaration')
    } else if (text.startsWith('</', index)) {
      index += 2
      name.lastIndex = index
      const match = name.exec(text)
      if (!match || stack.length === 1 || match[0] !== top.name) fail('Mismatched closing tag')
      index = name.lastIndex
      while (/\s/.test(text[index] ?? '')) index++
      if (text[index] !== '>') fail('Malformed closing tag')
      index++
      stack.pop()
    } else {
      index++
      name.lastIndex = index
      const match = name.exec(text)
      if (!match) fail('Malformed tag')
      index = name.lastIndex
      const element = { name: match[0], attributes: {}, children: [] }
      for (;;) {
        attribute.lastIndex = index
        const found = attribute.exec(text)
        if (!found) break
        element.attributes[found[1]] = decode(found[2] ?? found[3])
        index = attribute.lastIndex
      }
      while (/\s/.test(text[index] ?? '')) index++
      const selfClosing = text[index] === '/'
      if (selfClosing) index++
      if (text[index] !== '>') fail('Malformed tag')
      index++
      if (stack.length === 1 && root.children.length) fail('Multiple root elements')
      top.children.push(element)
      if (!selfClosing) {
        if (stack.length > 256) fail('XML is nested too deeply')
        stack.push(element)
      }
    }
  }
  if (stack.length !== 1) fail('Unclosed element')
  if (!root.children.length) fail('Missing root element')
  return root.children[0]
}

const isElement = node => typeof node === 'object'

function children(node, name) {
  return node.children.filter(child => isElement(child) && (name === undefined || child.name === name))
}

function child(node, name) {
  return node.children.find(entry => isElement(entry) && entry.name === name)
}

function textOf(node) {
  return node.children.map(entry => isElement(entry) ? textOf(entry) : entry).join('')
}

function childText(node, name) {
  const found = child(node, name)
  return found ? textOf(found).trim() : undefined
}

function* descendants(node, name) {
  for (const entry of node.children) {
    if (!isElement(entry)) continue
    if (entry.name === name) yield entry
    yield* descendants(entry, name)
  }
}

function serializeXML(node) {
  if (!isElement(node)) return escapeXML(node)
  const attributes = Object.entries(node.attributes).map(([name, value]) => ` ${name}="${escapeXML(value)}"`).join('')
  return `<${node.name}${attributes}>${node.children.map(serializeXML).join('')}</${node.name}>`
}

module.exports = { escapeXML, parseXML, serializeXML, children, child, childText, textOf, descendants }
