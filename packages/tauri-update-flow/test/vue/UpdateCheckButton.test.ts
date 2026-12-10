import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import type { SettingsCheckResult } from '../../src/core/flow'
import { UPDATE_FLOW_KEY, UpdateCheckButton, type UseUpdateFlow } from '../../src/vue'

function mountButton(
  check: () => Promise<SettingsCheckResult>,
  props: Record<string, unknown> = {},
  supported = true,
) {
  const flow = { supported, checkFromSettings: vi.fn(check), state: ref({ kind: 'idle' }) }
  const wrapper = mount(UpdateCheckButton, {
    props,
    global: { provide: { [UPDATE_FLOW_KEY as symbol]: flow as unknown as UseUpdateFlow } },
  })
  return { wrapper, flow }
}

const flush = async (wrapper: { vm: { $nextTick(): Promise<void> } }) => {
  await Promise.resolve()
  await wrapper.vm.$nextTick()
}

describe('UpdateCheckButton', () => {
  it('muestra el texto inicial y un resultado vacío', () => {
    const { wrapper } = mountButton(async () => ({ kind: 'found' }))
    expect(wrapper.get('button.tuf-check').text()).toBe('Check for updates')
    expect(wrapper.get('.tuf-check__result').attributes('role')).toBe('status')
    expect(wrapper.get('.tuf-check__result').text()).toBe('')
  })

  it('el botón muestra upToDate', async () => {
    const { wrapper, flow } = mountButton(async () => ({ kind: 'upToDate' }))
    await wrapper.get('button').trigger('click')
    await flush(wrapper)
    expect(flow.checkFromSettings).toHaveBeenCalledTimes(1)
    expect(wrapper.get('.tuf-check__result').text()).toBe('You’re up to date')
  })

  it('el botón muestra el error con su mensaje', async () => {
    const { wrapper } = mountButton(async () => ({ kind: 'error', message: 'offline' }))
    await wrapper.get('button').trigger('click')
    await flush(wrapper)
    expect(wrapper.get('.tuf-check__result').text()).toBe('Could not check for updates: offline')
  })

  it('con found no muestra nada', async () => {
    const { wrapper } = mountButton(async () => ({ kind: 'found' }))
    await wrapper.get('button').trigger('click')
    await flush(wrapper)
    expect(wrapper.get('.tuf-check__result').text()).toBe('')
  })

  it('el botón está disabled mientras busca', async () => {
    let finish!: (result: SettingsCheckResult) => void
    const { wrapper, flow } = mountButton(() => new Promise<SettingsCheckResult>((resolve) => (finish = resolve)))
    await wrapper.get('button').trigger('click')
    const button = wrapper.get('button')
    expect(button.attributes('disabled')).toBeDefined()
    expect(button.text()).toBe('Checking…')
    await button.trigger('click')
    expect(flow.checkFromSettings).toHaveBeenCalledTimes(1)
    finish({ kind: 'upToDate' })
    await flush(wrapper)
    expect(wrapper.get('button').attributes('disabled')).toBeUndefined()
    expect(wrapper.get('button').text()).toBe('Check for updates')
  })

  it('el botón emite result', async () => {
    const { wrapper } = mountButton(async () => ({ kind: 'error', message: 'x' }))
    await wrapper.get('button').trigger('click')
    await flush(wrapper)
    expect(wrapper.emitted('result')).toEqual([[{ kind: 'error', message: 'x' }]])
  })

  it('labels parciales sustituyen solo esas claves', () => {
    const { wrapper } = mountButton(async () => ({ kind: 'found' }), { labels: { checkNow: 'Buscar' } })
    expect(wrapper.get('button').text()).toBe('Buscar')
  })

  it('una clave undefined en labels no borra el texto por defecto', () => {
    const { wrapper } = mountButton(async () => ({ kind: 'found' }), { labels: { checkNow: undefined } })
    expect(wrapper.get('button').text()).toBe('Check for updates')
  })

  it('fuera de la app empaquetada muestra el texto unsupported traducible', async () => {
    const { wrapper } = mountButton(
      async () => ({ kind: 'error', message: 'Updates are only available in the packaged app.' }),
      { labels: { unsupported: 'Solo en la app instalada' } },
      false,
    )
    await wrapper.get('button').trigger('click')
    await flush(wrapper)
    expect(wrapper.get('.tuf-check__result').text()).toBe('Solo en la app instalada')
  })
})
