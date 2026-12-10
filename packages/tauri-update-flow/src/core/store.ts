export type ReadonlyStore<T> = {
  getState(): T
  subscribe(listener: (state: T, prev: T) => void): () => void
}

/** Minimal store: notifies subscribers only when the state object changes. */
export function createStore<T>(initial: T): ReadonlyStore<T> & { setState(next: T): void } {
  let state = initial
  const listeners = new Set<(state: T, prev: T) => void>()
  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    setState(next) {
      if (next === state) return
      const prev = state
      state = next
      for (const listener of [...listeners]) {
        // One broken listener must not leave the others with a stale state.
        try {
          listener(next, prev)
        } catch (error) {
          console.error('[tauri-update-flow] state listener failed', error)
        }
      }
    },
  }
}
