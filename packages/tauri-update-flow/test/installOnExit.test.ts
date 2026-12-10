import { describe, expect, it, vi } from 'vitest'
import { createStore } from '../src/core/store'
import { createInstallOnExit } from '../src/core/installOnExit'
import type { UpdateState } from '../src/core/types'

const info = { version: '1.10.0', currentVersion: '1.9.0' }

function setup(o: { busyAnswer?: boolean; installFails?: boolean; initial?: UpdateState } = {}) {
  const store = createStore<UpdateState>(o.initial ?? { kind: 'idle' })
  const order: string[] = []
  let handler: (() => Promise<void>) | null = null
  const stops: Array<ReturnType<typeof vi.fn>> = []
  const deps = {
    store,
    setPending: vi.fn(async (pending: boolean) => {
      order.push(`pending:${pending}`)
    }),
    onQuitRequested: vi.fn(async (h: () => Promise<void>) => {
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
    confirmExit: vi.fn(async () => {
      order.push('exit')
    }),
    cancelExit: vi.fn(async () => {
      order.push('cancel')
    }),
  }
  const gate = createInstallOnExit(deps)
  const quit = async () => {
    await handler?.()
  }
  return { deps, store, order, stops, gate, quit, hasHandler: () => handler !== null }
}

async function settle() {
  for (let i = 0; i < 5; i++) await Promise.resolve()
}

describe('createInstallOnExit', () => {
  it('does nothing while no update is downloaded', async () => {
    const s = setup()
    s.store.setState({ kind: 'available', info, installKind: 'self' })
    await settle()
    expect(s.deps.onQuitRequested).not.toHaveBeenCalled()
    expect(s.deps.setPending).not.toHaveBeenCalled()
  })

  it('listens before telling Rust an update is pending', async () => {
    const s = setup()
    s.store.setState({ kind: 'ready', info })
    await settle()
    expect(s.order).toEqual(['listen', 'pending:true'])
    expect(s.hasHandler()).toBe(true)
  })

  it('arms immediately when created already in ready', async () => {
    const s = setup({ initial: { kind: 'ready', info } })
    await settle()
    expect(s.order).toEqual(['listen', 'pending:true'])
    expect(s.hasHandler()).toBe(true)
  })

  it('installs without reopening and then lets the app exit', async () => {
    const s = setup()
    s.store.setState({ kind: 'ready', info })
    await settle()
    await s.quit()
    expect(s.deps.confirmBusy).toHaveBeenCalled()
    expect(s.order.slice(-2)).toEqual(['install', 'exit'])
  })

  it('exits even if the install fails', async () => {
    const s = setup({ installFails: true })
    s.store.setState({ kind: 'ready', info })
    await settle()
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    await s.quit()
    err.mockRestore()
    expect(s.order.slice(-2)).toEqual(['install', 'exit'])
  })

  it('stays open when the user cancels the transfer warning', async () => {
    const s = setup({ busyAnswer: false })
    s.store.setState({ kind: 'ready', info })
    await settle()
    await s.quit()
    expect(s.deps.installOnExit).not.toHaveBeenCalled()
    expect(s.deps.confirmExit).not.toHaveBeenCalled()
    expect(s.deps.cancelExit).toHaveBeenCalled()
  })

  it('handles one quit at a time', async () => {
    const s = setup()
    let answer: (v: boolean) => void = () => {}
    s.deps.confirmBusy.mockImplementation(() => new Promise<boolean>((r) => (answer = r)))
    s.store.setState({ kind: 'ready', info })
    await settle()
    const first = s.quit()
    const second = s.quit()
    answer(true)
    await Promise.all([first, second])
    expect(s.deps.installOnExit).toHaveBeenCalledTimes(1)
    expect(s.deps.confirmExit).toHaveBeenCalledTimes(1)
  })

  it('dos quit-requested seguidos instalan una sola vez', async () => {
    const s = setup()
    s.store.setState({ kind: 'ready', info })
    await settle()
    const first = s.quit()
    const second = s.quit()
    await Promise.all([first, second])
    expect(s.deps.installOnExit).toHaveBeenCalledTimes(1)
    expect(s.deps.confirmExit).toHaveBeenCalledTimes(1)
  })

  it('stays armed while installing and disarms when the update is gone', async () => {
    const s = setup()
    s.store.setState({ kind: 'ready', info })
    await settle()
    s.store.setState({ kind: 'installing', info })
    await settle()
    expect(s.deps.onQuitRequested).toHaveBeenCalledTimes(1)
    s.store.setState({ kind: 'error', message: 'x', info })
    await settle()
    expect(s.stops[0]).toHaveBeenCalled()
    expect(s.deps.setPending).toHaveBeenLastCalledWith(false)
  })

  it('dispose stops listening and clears the pending flag', async () => {
    const s = setup()
    s.store.setState({ kind: 'ready', info })
    await settle()
    s.gate.dispose()
    await settle()
    expect(s.stops[0]).toHaveBeenCalled()
    expect(s.deps.setPending).toHaveBeenLastCalledWith(false)
    s.store.setState({ kind: 'idle' })
    s.store.setState({ kind: 'ready', info })
    await settle()
    expect(s.deps.onQuitRequested).toHaveBeenCalledTimes(1)
  })

  it('a listener that arrives after disarming is dropped', async () => {
    const s = setup()
    let resolveListen: (stop: any) => void = () => {}
    const lateStop = vi.fn()
    s.deps.onQuitRequested.mockImplementationOnce(() => new Promise((r) => (resolveListen = r)) as any)
    s.store.setState({ kind: 'ready', info })
    await settle()
    s.store.setState({ kind: 'idle' })
    await settle()
    resolveListen(lateStop)
    await settle()
    expect(lateStop).toHaveBeenCalled()
    expect(s.deps.setPending).not.toHaveBeenCalledWith(true)
  })
})
