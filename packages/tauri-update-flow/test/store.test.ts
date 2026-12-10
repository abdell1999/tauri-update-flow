import { describe, expect, it, vi } from 'vitest'
import { createStore } from '../src/core/store'

describe('createStore', () => {
  it('getState devuelve el estado inicial', () => {
    const initial = { n: 1 }
    expect(createStore(initial).getState()).toBe(initial)
  })

  it('subscribe recibe (next, prev)', () => {
    const a = { n: 1 }
    const b = { n: 2 }
    const store = createStore(a)
    const listener = vi.fn()
    store.subscribe(listener)
    store.setState(b)
    expect(listener).toHaveBeenCalledTimes(1)
    expect(listener).toHaveBeenCalledWith(b, a)
    expect(store.getState()).toBe(b)
  })

  it('un suscriptor que lanza no rompe setState ni salta a los demás', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const store = createStore({ n: 1 })
    const boom = new Error('listener')
    store.subscribe(() => {
      throw boom
    })
    const other = vi.fn()
    store.subscribe(other)
    const next = { n: 2 }
    expect(() => store.setState(next)).not.toThrow()
    expect(store.getState()).toBe(next)
    expect(other).toHaveBeenCalledTimes(1)
    expect(error).toHaveBeenCalledWith('[tauri-update-flow] state listener failed', boom)
    error.mockRestore()
  })

  it('no notifica si se asigna el mismo objeto', () => {
    const a = { n: 1 }
    const store = createStore(a)
    const listener = vi.fn()
    store.subscribe(listener)
    store.setState(a)
    expect(listener).not.toHaveBeenCalled()
  })

  it('la función devuelta deja de notificar', () => {
    const store = createStore({ n: 1 })
    const listener = vi.fn()
    const unsubscribe = store.subscribe(listener)
    unsubscribe()
    store.setState({ n: 2 })
    expect(listener).not.toHaveBeenCalled()
  })
})
