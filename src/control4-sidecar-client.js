const { spawn } = require('node:child_process')

function createSidecarClient({ executable, args = [], spawnProcess = spawn, timeout = 30000 }) {
  let child
  let sequence = 0
  let buffer = ''
  const pending = new Map()

  function close(error) {
    const process = child
    child = null
    buffer = ''
    if (process && !process.killed) process.kill()
    for (const { reject, timer } of pending.values()) {
      clearTimeout(timer)
      reject(error)
    }
    pending.clear()
  }

  function start() {
    if (child) return child
    const process = spawnProcess(executable, args, { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true })
    child = process
    process.stdout.setEncoding('utf8')
    process.stdout.on('data', data => {
      if (child !== process) return
      buffer += data
      if (buffer.length > 4 * 1024 * 1024) return close(new Error('Control4 helper returned an oversized response.'))
      let end
      while ((end = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, end)
        buffer = buffer.slice(end + 1)
        let response
        try { response = JSON.parse(line) } catch {
          return close(new Error('Control4 helper returned an invalid response.'))
        }
        if (!response || typeof response !== 'object' || Array.isArray(response)) {
          return close(new Error('Control4 helper returned an invalid response.'))
        }
        const request = pending.get(response.id)
        if (!request) return close(new Error('Control4 helper returned an unexpected response.'))
        pending.delete(response.id)
        clearTimeout(request.timer)
        if (typeof response.error === 'string') request.reject(new Error(response.error))
        else if (Object.hasOwn(response, 'result')) request.resolve(response.result)
        else {
          request.reject(new Error('Control4 helper returned an invalid response.'))
          return close(new Error('Control4 helper returned an invalid response.'))
        }
      }
    })
    process.on('error', () => {
      if (child === process) close(new Error('Unable to start the Control4 helper.'))
    })
    process.on('exit', () => {
      if (child === process) close(new Error('The Control4 helper stopped unexpectedly.'))
    })
    process.stdin.on('error', () => {
      if (child === process) close(new Error('Unable to communicate with the Control4 helper.'))
    })
    return process
  }

  function request(method, params = {}) {
    return new Promise((resolve, reject) => {
      let process
      try { process = start() } catch {
        reject(new Error('Unable to start the Control4 helper.'))
        return
      }
      const id = ++sequence
      const timer = setTimeout(() => close(new Error('Control4 request timed out.')), timeout)
      pending.set(id, { resolve, reject, timer })
      try {
        process.stdin.write(`${JSON.stringify({ id, method, params })}\n`)
      } catch {
        close(new Error('Unable to communicate with the Control4 helper.'))
      }
    })
  }

  return {
    request,
    close() { close(new Error('Control4 session was closed.')) }
  }
}

module.exports = { createSidecarClient }
