// App-wide limit on concurrent upload transfers, shared by every upload batch.
// Small and large files queue in separate lanes, so a few long video uploads
// never hold the slots a small file needs: the small file starts at once.
// Waiters are served first come, first served within their lane.

export type TransferLane = 'small' | 'large'

export type ReleaseSlot = () => void

export interface TransferSlots {
  /** Resolves with a release function once a slot in `lane` is free; rejects with an AbortError when `signal` aborts first. */
  acquire(lane: TransferLane, signal?: AbortSignal): Promise<ReleaseSlot>
}

export function createTransferSlots(limits: Record<TransferLane, number>): TransferSlots {
  const active: Record<TransferLane, number> = { small: 0, large: 0 }
  const waiting: Record<TransferLane, Array<(release: ReleaseSlot) => void>> = { small: [], large: [] }

  const slot = (lane: TransferLane): ReleaseSlot => {
    let released = false
    return () => {
      if (released) return
      released = true
      const next = waiting[lane].shift()
      if (next) next(slot(lane))
      else active[lane]--
    }
  }

  return {
    acquire(lane, signal) {
      if (signal?.aborted) return Promise.reject(new DOMException('Upload aborted', 'AbortError'))
      if (active[lane] < limits[lane]) {
        active[lane]++
        return Promise.resolve(slot(lane))
      }
      return new Promise((resolve, reject) => {
        const grant = (release: ReleaseSlot) => {
          signal?.removeEventListener('abort', onAbort)
          resolve(release)
        }
        const onAbort = () => {
          waiting[lane] = waiting[lane].filter(waiter => waiter !== grant)
          reject(new DOMException('Upload aborted', 'AbortError'))
        }
        signal?.addEventListener('abort', onAbort, { once: true })
        waiting[lane].push(grant)
      })
    },
  }
}

/**
 * The browser keeps 6 connections per origin over HTTP/1.1; 3 + 2 transfers
 * leave one for the API calls the app makes meanwhile. HTTP/2 multiplexes them all.
 */
export const transferSlots = createTransferSlots({ small: 3, large: 2 })
