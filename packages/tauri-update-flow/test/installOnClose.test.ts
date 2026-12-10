import { describe, expect, it, vi } from 'vitest'
import { createStore } from '../src/core/store'
import { createInstallOnClose, type CloseEvent } from '../src/core/installOnClose'
import type { UpdateState } from '../src/core/types'

const info = { version: '1.10.0', currentVersion: '1.9.0' }

function setup(o: { busyAnswer?: boolean; installFails?: boolean; initial?: UpdateState } = {}) {
  const store = createStore<UpdateState>(o.initial ?? { kind: 'idle' })
  const order: string[] = []
  let handler: ((event: CloseEvent) => Promise<void>) | null = null
  const stops: Array<ReturnType<typeof vi.fn>> = []
  const deps = {
    store,
    onCloseRequested: vi.fn(async (h: (event: CloseEvent) => Promise<void>) => {
      order.push('listen')
      handler = h
      const stop = vi.fn(() => {
        if (handler === h) handler = null
      })
      stops.push(stop)
      return stop
    }),
    confirmBusy: vi.fn(async () => o.busyAnswer ?? true),
    installOnExit: vi.fn(async () => {
      order.push('install')
      if (o.installFails) throw new Error('installer failed')
      return true
    }),
    destroy: vi.fn(async () => {
      order.push('destroy')
    }),
  }
  const closer = createInstallOnClose(deps)
  /** Closes the window; returns whether the close was stopped. */
  const close = async () => {
    const event = { preventDefault: vi.fn() }
    await handler?.(event)
    return event.preventDefault.mock.calls.length > 0
  }
  return { deps, store, order, stops, closer, close, hasHandler: () => handler !== null }
}

async function settle() {
  for (let i = 0; i < 5; i++) await Promise.resolve()
}

describe('createInstallOnClose', () => {
  it('does not listen to closes without a downloaded update', async () => {
    const s = setup()
    await settle()
    expect(s.deps.onCloseRequested).not.toHaveBeenCalled()
  })

  it('listens once an update is ready and stops when it no longer is', async () => {
    const s = setup()
    s.store.setState({ kind: 'ready', info })
    await settle()
    expect(s.hasHandler()).toBe(true)
    s.store.setState({ kind: 'idle' })
    await settle()
    expect(s.stops[0]).toHaveBeenCalled()
    expect(s.hasHandler()).toBe(false)
  })

  it('listens right away when created with an update already ready', async () => {
    const s = setup({ initial: { kind: 'ready', info } })
    await settle()
    expect(s.hasHandler()).toBe(true)
  })

  it('closing installs without reopening, then destroys the window', async () => {
    const s = setup()
    s.store.setState({ kind: 'ready', info })
    await settle()
    expect(await s.close()).toBe(true)
    expect(s.order).toEqual(['listen', 'install', 'destroy'])
  })

  it('still closes the window when the install fails', async () => {
    const s = setup({ installFails: true })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    s.store.setState({ kind: 'ready', info })
    await settle()
    await s.close()
    expect(s.order).toEqual(['listen', 'install', 'destroy'])
  })

  it('asks about work in progress and keeps the window open on cancel', async () => {
    const s = setup({ busyAnswer: false })
    s.store.setState({ kind: 'ready', info })
    await settle()
    expect(await s.close()).toBe(true)
    expect(s.deps.confirmBusy).toHaveBeenCalled()
    expect(s.order).toEqual(['listen'])
    // Still listening: the next close asks again.
    expect(s.hasHandler()).toBe(true)
  })

  it('a second close while the first is installing does not install twice', async () => {
    const s = setup()
    s.store.setState({ kind: 'ready', info })
    await settle()
    await Promise.all([s.close(), s.close()])
    expect(s.deps.installOnExit).toHaveBeenCalledTimes(1)
  })

  it('a listener that arrives after the update went away is dropped', async () => {
    const s = setup()
    let release: (stop: () => void) => void = () => {}
    s.deps.onCloseRequested.mockImplementationOnce((() => new Promise<() => void>((resolve) => (release = resolve))) as never)
    s.store.setState({ kind: 'ready', info })
    s.store.setState({ kind: 'idle' })
    const late = vi.fn()
    release(late)
    await settle()
    expect(late).toHaveBeenCalled()
  })

  it('dispose stops listening', async () => {
    const s = setup({ initial: { kind: 'ready', info } })
    await settle()
    s.closer.dispose()
    expect(s.stops[0]).toHaveBeenCalled()
  })
})
