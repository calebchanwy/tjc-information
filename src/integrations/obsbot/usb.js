const { spawn } = require('node:child_process')
const path = require('node:path')
const { createInterface } = require('node:readline')

let developmentHelper
async function executable(signal) {
  if (require('electron').app.isPackaged) {
    return path.join(process.resourcesPath, process.platform === 'win32' ? 'obsbot-usb.exe' : 'obsbot-usb')
  }
  return developmentHelper ??= await require('./native/build.cjs').build(process.arch, signal)
}

// One process owns the enumerated handles and the selected camera until disconnect.
function createDriver(resolveHelper = executable) {
  const controller = new AbortController()
  const { signal } = controller
  let child
  let closed
  let starting = false
  let pending

  function stop(error) {
    if (signal.aborted) return closed
    controller.abort(error)
    if (pending) {
      clearTimeout(pending.timer)
      pending.reject(error)
      pending = null
    }
    if (child && child.exitCode === null && child.signalCode === null) {
      child.stdin.end()
      const timer = setTimeout(() => child.kill('SIGKILL'), 750)
      closed.then(() => clearTimeout(timer))
    }
    return closed
  }

  function start(file) {
    child = spawn(file, [], { windowsHide: true, stdio: ['pipe', 'pipe', 'inherit'] })
    closed = new Promise(resolve => child.once('close', code => {
      stop(new Error(`OBSBOT camera helper stopped (${code}). Reconnect the camera.`))
      resolve()
    }))
    child.on('error', stop)
    child.stdin.on('error', stop)
    const responses = createInterface({ input: child.stdout })
    responses.on('error', stop)
    responses.on('line', line => {
      if (signal.aborted) return
      if (!pending) return stop(new Error('Unexpected OBSBOT response.'))
      try {
        const result = JSON.parse(line)
        if (result?.error) return stop(new Error(result.error))
        clearTimeout(pending.timer)
        pending.resolve(result)
        pending = null
      } catch (error) {
        stop(error)
      }
    })
  }

  return {
    get running() { return Boolean(child) && !signal.aborted },
    async request(action, ...args) {
      signal.throwIfAborted()
      if (starting || pending) throw new Error('Camera request already pending.')
      if (typeof action !== 'string' || !/^[a-zA-Z]+$/.test(action) || !args.every(Number.isSafeInteger)) {
        throw new Error('Invalid OBSBOT command.')
      }
      if (!child) {
        starting = true
        try {
          const file = await resolveHelper(signal)
          signal.throwIfAborted()
          start(file)
        } finally {
          starting = false
        }
      }
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => stop(new Error('USB camera timed out. Reconnect the camera.')), 5000)
        pending = { resolve, reject, timer }
        child.stdin.write([action, ...args].join(' ') + '\n')
      })
    },
    close: () => stop(new Error('OBSBOT disconnected.'))
  }
}

module.exports = { createDriver }
