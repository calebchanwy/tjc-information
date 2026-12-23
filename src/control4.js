const tls = require('node:tls')
const net = require('node:net')
const { createHash } = require('node:crypto')

function validateHost(host) {
  if (typeof host !== 'string' || !net.isIP(host)) throw new Error('Director address must be a valid IPv4 or IPv6 address.')
  return host
}

function createControl4({ connectTLS = tls.connect, createClient } = {}) {
  let generation = 0
  let trusted = null
  let client = null
  async function inspectCertificate(host) {
    validateHost(host)
    const request = ++generation
    trusted = null
    return new Promise((resolve, reject) => {
      let done = false
      let socket
      function finish(error, certificate) {
        if (done) return
        done = true
        if (socket) socket.destroy()
        if (error) reject(error)
        else if (request !== generation) reject(new Error('Certificate inspection was cancelled.'))
        else {
          trusted = { host, fingerprint: certificate.fingerprint }
          resolve(certificate)
        }
      }
      try {
        socket = connectTLS({ host, port: 443, rejectUnauthorized: false }, () => {
          const cert = socket.getPeerCertificate()
          if (!cert?.raw?.length) return finish(new Error('Director did not provide a certificate.'))
          const fingerprint = createHash('sha256').update(cert.raw).digest('hex').toUpperCase().match(/../g).join(':')
          finish(null, { fingerprint })
        })
        socket.setTimeout(10000, () => finish(new Error('Director certificate inspection timed out.')))
        socket.once('error', () => finish(new Error('Unable to inspect the director certificate.')))
      } catch {
        finish(new Error('Unable to inspect the director certificate.'))
      }
    })
  }
  async function connect({ host, username, password, fingerprint }) {
    validateHost(host)
    const normalized = value => value.replaceAll(':', '').toUpperCase()
    if (!trusted || host !== trusted.host || normalized(fingerprint) !== normalized(trusted.fingerprint)) {
      throw new Error('Inspect and confirm this director certificate before connecting.')
    }
    if (!createClient) throw new Error('The Control4 helper is unavailable.')
    client?.close()
    const active = createClient()
    client = active
    const request = generation
    try {
      const inventory = await active.request('connect', { host, username, password, fingerprint })
      if (request !== generation || client !== active) throw new Error('Control4 sign-in was cancelled.')
      return inventory
    } catch (error) {
      active.close()
      if (client === active) client = null
      throw error
    }
  }
  function perform(method, params) {
    if (!client) throw new Error('Control4 is not connected.')
    return client.request(method, params)
  }
  function disconnect() {
    generation++
    trusted = null
    client?.close()
    client = null
  }
  return {
    inspectCertificate, connect, disconnect,
    activateScene: sceneId => perform('activateScene', { sceneId }),
    getRoomSources: roomId => perform('getRoomSources', { roomId }),
    setRoomSources: options => perform('setRoomSources', options)
  }
}

module.exports = { createControl4 }
