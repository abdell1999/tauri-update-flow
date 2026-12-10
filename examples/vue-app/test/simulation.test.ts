import { createUpdateFlow, type UpdateState } from 'tauri-update-flow'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { simulationDeps } from '../src/simulation'

describe('simulation mode', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    ;(window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {}
  })
  afterEach(() => {
    vi.useRealTimers()
    delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__
  })

  function make(isBusy?: () => boolean) {
    const flow = createUpdateFlow({ deps: simulationDeps(), dev: false, startupDelayMs: 100, isBusy, skippedVersion: { get: () => null, set: () => {} } })
    const kinds: UpdateState['kind'][] = []
    flow.state.subscribe((s) => {
      if (kinds.at(-1) !== s.kind) kinds.push(s.kind)
    })
    return { flow, kinds }
  }

  it('goes available -> downloading -> ready', async () => {
    const { flow, kinds } = make()
    expect(flow.supported).toBe(true)
    const stop = flow.start()
    await vi.advanceTimersByTimeAsync(100)
    expect(flow.state.getState()).toMatchObject({ kind: 'available', info: { version: '0.2.0' } })

    const done = flow.download()
    await vi.advanceTimersByTimeAsync(3500)
    await done
    expect(flow.state.getState().kind).toBe('ready')
    expect(kinds).toEqual(['checking', 'available', 'downloading', 'ready'])
    stop()
    flow.dispose()
  })

  it('asks for confirmation before restarting when work is in progress', async () => {
    const { flow } = make(() => true)
    const stop = flow.start()
    await vi.advanceTimersByTimeAsync(100)
    const done = flow.download()
    await vi.advanceTimersByTimeAsync(3500)
    await done

    const restarting = flow.restart()
    await vi.advanceTimersByTimeAsync(0)
    expect(flow.confirm.getState()).toEqual({ reason: 'restart' })
    expect(flow.state.getState().kind).toBe('ready')

    flow.answerConfirm(false)
    await restarting
    expect(flow.state.getState().kind).toBe('ready')
    stop()
    flow.dispose()
  })

  it('restarts without asking when nothing is busy', async () => {
    const { flow } = make(() => false)
    const stop = flow.start()
    await vi.advanceTimersByTimeAsync(100)
    const done = flow.download()
    await vi.advanceTimersByTimeAsync(3500)
    await done
    await flow.restart()
    expect(flow.confirm.getState()).toBeNull()
    stop()
    flow.dispose()
  })
})
