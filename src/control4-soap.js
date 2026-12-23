const net = require('node:net')
const { escapeXML, parseXML, children, descendants, textOf } = require('./control4-xml')

const DEFAULT_PORT = 5020
const DEFAULT_TIMEOUT = 15000
const MAX_MESSAGE_LENGTH = 32 * 1024 * 1024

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

function headerAttribute(message, name) {
  const end = message.indexOf('>')
  const head = message.slice(0, end === -1 ? message.length : end)
  return new RegExp(`\\s${name}\\s*=\\s*"([^"]*)"`).exec(head)?.[1]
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
  const body = textOf(root).trim()
  if (body === 'Access denied') throw directorError(method, 'access denied')
  if (root.attributes.result !== '1') throw directorError(method, body || 'request failed')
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
      const reason = textOf(failure).trim()
      if (reason) throw directorError(method, reason)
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
function createSoapConnection({ host, port = DEFAULT_PORT, connect = net.connect, timeout = DEFAULT_TIMEOUT, maxMessageLength = MAX_MESSAGE_LENGTH } = {}) {
  if (typeof host !== 'string' || !host.trim()) throw new Error('A Control4 controller address is required.')
  let socket = null
  let buffer = ''
  let pending = null
  let queue = Promise.resolve()
  let closed = false
  let closeError = null

  function fail(error) {
    if (closed) return
    closed = true
    closeError = error
    socket?.destroy()
    if (pending) {
      const { reject, timer } = pending
      pending = null
      clearTimeout(timer)
      reject(error)
    }
  }

  function dispatch(message) {
    if (!message.trim()) return
    if (headerAttribute(message, 'async') === '1') return
    if (!pending || headerAttribute(message, 'name') !== pending.method) return
    const { method, resolve, reject, timer } = pending
    pending = null
    clearTimeout(timer)
    try {
      resolve(readReply(method, message))
    } catch (error) {
      reject(error)
    }
  }

  function receive(chunk) {
    buffer += chunk
    let end
    while ((end = buffer.indexOf('\0')) !== -1) {
      const message = buffer.slice(0, end)
      buffer = buffer.slice(end + 1)
      dispatch(message)
    }
    // Some Directors end replies with the closing tag alone, so accept a complete document too.
    const trimmed = buffer.trim()
    if (trimmed.endsWith('</c4soap>') || (/^<c4soap\b[^>]*\/>$/.test(trimmed))) {
      buffer = ''
      dispatch(trimmed)
    }
    if (buffer.length > maxMessageLength) {
      fail(Object.assign(new Error('The Control4 controller sent a reply that is too large.'), { code: 'CONTROL4_PROTOCOL' }))
    }
  }

  function open() {
    if (socket) return Promise.reject(new Error('The Control4 connection is already open.'))
    return new Promise((resolve, reject) => {
      let connected = false
      socket = connect({ host, port })
      socket.setEncoding('utf8')
      socket.setNoDelay?.(true)
      const timer = setTimeout(() => {
        const error = Object.assign(new Error(socketMessage({ code: 'ETIMEDOUT' }, host, port)), { code: 'ETIMEDOUT' })
        fail(error)
        reject(error)
      }, timeout)
      socket.once('connect', () => {
        connected = true
        clearTimeout(timer)
        resolve()
      })
      socket.on('data', receive)
      socket.on('error', error => {
        clearTimeout(timer)
        const wrapped = Object.assign(new Error(socketMessage(error, host, port)), { code: error.code })
        fail(wrapped)
        if (!connected) reject(wrapped)
      })
      socket.on('close', () => {
        clearTimeout(timer)
        const error = Object.assign(new Error('The Control4 controller closed the connection.'), { code: 'CONTROL4_CLOSED' })
        fail(error)
        if (!connected) reject(error)
      })
    })
  }

  function call(method, params = [], { timeout: callTimeout = timeout } = {}) {
    const run = () => new Promise((resolve, reject) => {
      if (closed || !socket) {
        reject(closeError ?? new Error('The Control4 connection is not open.'))
        return
      }
      const timer = setTimeout(() => {
        fail(Object.assign(new Error(`The Control4 controller did not answer ${method} in time.`), { code: 'ETIMEDOUT' }))
      }, callTimeout)
      pending = { method, resolve, reject, timer }
      socket.write(`${encodeCall(method, params)}\0`)
    })
    const result = queue.then(run, run)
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

  return { open, call, sendToDevice, close, get isOpen() { return Boolean(socket) && !closed } }
}

module.exports = { DEFAULT_PORT, createSoapConnection, encodeCall, encodeDeviceCommand, readReply }
