(function (root) {
  function createSettingsSaveQueue(write) {
    let pending = null
    let scheduled = false
    let writing = false

    function scheduleDrain() {
      if (!pending || scheduled || writing) return
      scheduled = true
      queueMicrotask(drain)
    }

    async function drain() {
      scheduled = false
      if (writing) return
      writing = true
      try {
        while (pending) {
          const batch = pending
          pending = null
          try {
            const result = await write(batch.value)
            if (result === false || result?.ok === false) {
              throw new Error(result?.error || 'Unable to write settings')
            }
            batch.waiters.forEach(({ resolve }) => resolve(result))
          } catch (error) {
            batch.waiters.forEach(({ reject }) => reject(error))
          }
        }
      } finally {
        writing = false
        scheduleDrain()
      }
    }

    return {
      enqueue(value) {
        if (!pending) pending = { value, waiters: [] }
        pending.value = value
        const promise = new Promise((resolve, reject) => pending.waiters.push({ resolve, reject }))
        scheduleDrain()
        return promise
      },
      cancelPending() {
        const batch = pending
        pending = null
        batch?.waiters.forEach(({ resolve }) => resolve({ ok: true, flushed: true }))
      }
    }
  }

  root.createSettingsSaveQueue = createSettingsSaveQueue
  if (typeof module !== 'undefined') module.exports = { createSettingsSaveQueue }
})(typeof window === 'undefined' ? globalThis : window)
