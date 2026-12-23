const net = require('node:net')
const { escapeXML, parseXML, children, descendants, textOf } = require('./xml')

const DEFAULT_PORT = 5020
const DEFAULT_TIMEOUT = 15000
const MAX_MESSAGE_LENGTH = 32 * 1024 * 1024
const CLOSING_TAG = '</c4soap>'

function encodeParam(param) {
  const name = escapeXML(param.name)
  if (param.type === 'xml') return `<param name="${name}" type="string">${param.value}</param>`
  if (param.type === 'number') return `<param name="${name}" type="number">${Number(param.value)}</param>`
  if (param.type === 'bool') return `<param name="${name}" type="bool">${param.value ? 'True' : 'False'}</param>`
  return `<param name="${name}" type="string">${escapeXML(param.value)}</param>`
}

// One c4soap request: <c4soap name=… async="False"><param …/>…</c4soap>, sent with a trailing NUL.
function encodeCall(method, params = []) {
  return `<c4soap name="${escapeXML(method)}" session="0" operation="RWX" category="composer" async="False">${params.map(encodeParam).join('')}</c4soap>`
}

// <devicecommand> as proxies, rooms and agents take it through SendToDevice. Params are
// [name, type, value] where type is a Director value type such as INTEGER or STRING.
function encodeDeviceCommand(command, params = []) {
  const encoded = params.map(([name, type, value]) =>
    `<param><name>${escapeXML(name)}</name><value type="${escapeXML(type)}"><static>${escapeXML(value)}</static></value></param>`).join('')
  return `<devicecommand owneridtype="" owneriditem="-1"><command>${escapeXML(command)}</command><params>${encoded}</params></devicecommand>`
}

function headerAttribute(header, name) {
  const match = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(header)
  return match?.[1] ?? match?.[2]
}

function directorError(method, message) {
  return Object.assign(new Error(`The Control4 controller refused ${method}: ${message}`), { code: 'CONTROL4_DIRECTOR' })
}

// Turn a reply into its parsed root, or an error when the Director refused the call.
function readReply(method, message) {
  let root
  try {
    root = parseXML(message)
  } catch (error) {
    throw Object.assign(new Error(`The Control4 controller sent an unreadable reply to ${method}: ${error.message}`), { code: 'CONTROL4_PROTOCOL' })
  }
  // Avoid flattening a successful GetItems tree just to check for a refusal.
  if (root.attributes.result !== '1' || message.includes('Access denied') || root.children.every(entry => typeof entry === 'string')) {
    const body = textOf(root).trim()
    if (body === 'Access denied') throw directorError(method, 'access denied')
    if (root.attributes.result !== '1') throw directorError(method, body || 'request failed')
  }
  for (const error of children(root, 'error')) throw directorError(method, textOf(error).trim() || 'unknown error')
  // Unknown methods answer result="1" with <fault><error>Unknown or invalid method</error>…</fault>.
  for (const fault of children(root, 'fault')) {
    const error = children(fault, 'error')[0]
    throw directorError(method, (error ? textOf(error) : textOf(fault)).trim() || 'unknown error')
  }
  if (method !== 'SendToDevice') return root
  // Agents answer a command they refuse with <failure>why</failure> or <fail>why</fail>.
  for (const name of ['failure', 'fail']) {
    for (const failure of descendants(root, name)) {
      throw directorError(method, textOf(failure).trim() || 'unknown error')
    }
  }
  return root
}

function socketMessage(error, host, port) {
  const target = `${host}:${port}`
  switch (error.code) {
    case 'ECONNREFUSED': return `The Control4 controller at ${target} refused the connection. Check the address and that port ${port} is open.`
    case 'ETIMEDOUT': return `The Control4 controller at ${target} did not answer in time.`
    case 'EHOSTUNREACH':
    case 'ENETUNREACH': return `The Control4 controller at ${target} cannot be reached from this network.`
    case 'ENOTFOUND':
    case 'EAI_AGAIN': return `The Control4 controller address ${host} could not be found.`
    default: return `The connection to the Control4 controller at ${target} failed: ${error.message}`
  }
}

// A plain-TCP c4soap connection to a Director (OS 2.x listens on 5020). Replies carry no request
// ID and are matched by method name, so calls are sent one at a time. Messages marked async="1"
// are Director events and are ignored. A timed-out call closes the connection, so a late reply
// can never be taken for the next call's answer.
function createSoapConnection({
  host, port = DEFAULT_PORT, connect = net.connect, timeout = DEFAULT_TIMEOUT,
  maxMessageLength = MAX_MESSAGE_LENGTH, onClose
} = {}) {
  if (typeof host !== 'string' || !host.trim()) throw new Error('A Control4 controller address is required.')
  let socket = null
  let buffer = ''
  let tail = ''
  const headerEnd = /[\0>]/g
  const bodyMarker = /\0|<\/c4soap>|<!\[CDATA\[|<!--/g
  const cdataEnd = /\0|\]\]>/g
  const commentEnd = /\0|-->/g
  let scan = headerEnd
  let opening = null
  let pending = null
  let queue = Promise.resolve()
  let closed = false
  let closeError = null

  function fail(error) {
    if (closed) return
    closed = true
    closeError = error
    buffer = tail = ''
    for (const request of [opening, pending]) {
      if (!request) continue
      clearTimeout(request.timer)
      request.reject(error)
    }
    opening = pending = null
    socket?.destroy()
    onClose?.(error)
  }

  function socketFailed(error) {
    fail(Object.assign(new Error(socketMessage(error, host, port)), { code: error.code }))
  }

  function dispatch(message) {
    if (!pending || !message) return
    const header = /<c4soap\b[^>]*>/.exec(message)?.[0]
    if (!header || headerAttribute(header, 'async') === '1' || headerAttribute(header, 'name') !== pending.method) return
    const { method, resolve, reject, timer } = pending
    pending = null
    clearTimeout(timer)
    try {
      resolve(readReply(method, message))
    } catch (error) {
      reject(error)
    }
  }

  function tooLarge() {
    fail(Object.assign(new Error('The Control4 controller sent a reply that is too large.'), { code: 'CONTROL4_PROTOCOL' }))
  }

  // Some Directors omit the NUL. TCP can split or combine documents, and
  // closing tags in CDATA or comments are not message boundaries.
  function receive(chunk) {
    if (closed) return
    const data = tail + chunk
    let start = 0
    let cursor = 0
    while (cursor < data.length) {
      scan.lastIndex = cursor
      const match = scan.exec(data)
      if (!match) break
      cursor = scan.lastIndex
      const marker = match[0]
      if (marker === '>' && data[match.index - 1] === '?') continue
      const selfClosing = marker === '>' && data[match.index - 1] === '/'
      if (marker !== '\0' && marker !== CLOSING_TAG && !selfClosing) {
        scan = marker === '<![CDATA[' ? cdataEnd : marker === '<!--' ? commentEnd : bodyMarker
        continue
      }
      const end = marker === '\0' ? match.index : cursor
      if (buffer.length + end - start > maxMessageLength) return tooLarge()
      dispatch(buffer + data.slice(start, end))
      buffer = ''
      start = cursor
      scan = headerEnd
    }
    if (buffer.length + data.length - start > maxMessageLength) return tooLarge()
    // Retain at most one partial marker; never rescan the accumulated project.
    const split = Math.max(cursor, data.length - (CLOSING_TAG.length - 1))
    buffer += data.slice(start, split)
    tail = data.slice(split)
  }

  function open() {
    if (closed) return Promise.reject(closeError)
    if (socket) return Promise.reject(new Error('The Control4 connection is already open.'))
    const result = new Promise((resolve, reject) => {
      const timer = setTimeout(() => socketFailed({ code: 'ETIMEDOUT' }), timeout)
      opening = { reject, timer }
      try {
        socket = connect({ host, port })
        socket.on('error', socketFailed)
        socket.on('close', () => fail(Object.assign(new Error('The Control4 controller closed the connection.'), { code: 'CONTROL4_CLOSED' })))
        socket.setEncoding('utf8')
        socket.setNoDelay?.(true)
        socket.once('connect', () => {
          if (closed) return
          opening = null
          clearTimeout(timer)
          resolve()
        })
        socket.on('data', receive)
      } catch (error) {
        socketFailed(error)
      }
    })
    queue = result.catch(() => {})
    return result
  }

  function call(method, params = [], { timeout: callTimeout = timeout } = {}) {
    const run = () => new Promise((resolve, reject) => {
      if (closed || !socket) {
        reject(closeError ?? new Error('The Control4 connection is not open.'))
        return
      }
      const message = `${encodeCall(method, params)}\0`
      const timer = setTimeout(() => {
        fail(Object.assign(new Error(`The Control4 controller did not answer ${method} in time.`), { code: 'ETIMEDOUT' }))
      }, callTimeout)
      pending = { method, resolve, reject, timer }
      try {
        socket.write(message)
      } catch (error) {
        socketFailed(error)
      }
    })
    const result = queue.then(run)
    queue = result.catch(() => {})
    return result
  }

  function sendToDevice(deviceId, command, params = [], options) {
    return call('SendToDevice', [
      { name: 'iddevice', type: 'number', value: deviceId },
      { name: 'data', type: 'xml', value: encodeDeviceCommand(command, params) }
    ], options)
  }

  function close() {
    fail(Object.assign(new Error('The Control4 connection was closed.'), { code: 'CONTROL4_CLOSED' }))
  }

  return { open, call, sendToDevice, close, get isOpen() { return Boolean(socket) && !opening && !closed } }
}

module.exports = { DEFAULT_PORT, createSoapConnection, encodeCall, encodeDeviceCommand, readReply }
