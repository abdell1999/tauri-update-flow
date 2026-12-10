import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { h, ref } from 'vue'
import { UPDATE_FLOW_KEY, UpdateConfirmDialog, type UseUpdateFlow } from '../../src/vue'
import type { ConfirmReason } from '../../src/core/flow'

const proto = HTMLDialogElement.prototype
const original = { showModal: proto.showModal, close: proto.close }

beforeEach(() => {
  proto.showModal = vi.fn(function (this: HTMLDialogElement) {
    this.setAttribute('open', '')
  })
  proto.close = vi.fn(function (this: HTMLDialogElement) {
    this.removeAttribute('open')
  })
})
afterEach(() => {
  proto.showModal = original.showModal
  proto.close = original.close
  document.body.innerHTML = ''
})

function mountDialog(initial: { reason: ConfirmReason } | null, slots?: Record<string, unknown>, labels?: Record<string, string>) {
  const confirm = ref(initial)
  const answerConfirm = vi.fn()
  const wrapper = mount(UpdateConfirmDialog, {
    attachTo: document.body,
    props: { labels },
    slots: slots as never,
    global: { provide: { [UPDATE_FLOW_KEY as symbol]: { confirm, answerConfirm } as unknown as UseUpdateFlow } },
  })
  return { wrapper, confirm, answerConfirm }
}

describe('UpdateConfirmDialog', () => {
  it('abre con confirm y responde true y false', async () => {
    const { wrapper, confirm, answerConfirm } = mountDialog(null)
    expect(proto.showModal).not.toHaveBeenCalled()
    expect(wrapper.find('.tuf-dialog__title').exists()).toBe(false)

    confirm.value = { reason: 'restart' }
    await wrapper.vm.$nextTick()
    await wrapper.vm.$nextTick()
    expect(proto.showModal).toHaveBeenCalledTimes(1)
    expect(wrapper.get('.tuf-dialog__title').text()).toBe('Restart now?')
    expect(wrapper.get('.tuf-dialog__body').text()).toBe('Work in progress will be interrupted.')

    await wrapper.get('[data-action=continue]').trigger('click')
    await wrapper.get('[data-action=cancel]').trigger('click')
    expect(answerConfirm.mock.calls).toEqual([[true], [false]])

    confirm.value = null
    await wrapper.vm.$nextTick()
    expect(proto.close).toHaveBeenCalledTimes(1)
  })

  it('usa el título de salida con reason quit', async () => {
    const { wrapper } = mountDialog({ reason: 'quit' })
    expect(wrapper.get('.tuf-dialog__title').text()).toBe('Quit now?')
    expect(wrapper.get('dialog').attributes('aria-modal')).toBe('true')
    const labelledBy = wrapper.get('dialog').attributes('aria-labelledby')!
    expect(wrapper.get(`#${labelledBy}`).text()).toBe('Quit now?')
  })

  it('Escape responde false', async () => {
    const { wrapper, answerConfirm } = mountDialog({ reason: 'restart' })
    const event = new Event('cancel', { cancelable: true })
    wrapper.get('dialog').element.dispatchEvent(event)
    expect(answerConfirm).toHaveBeenCalledExactlyOnceWith(false)
    expect(event.defaultPrevented).toBe(true)
  })

  it('el foco empieza en Cancel', async () => {
    const { wrapper } = mountDialog({ reason: 'restart' })
    await wrapper.vm.$nextTick()
    await wrapper.vm.$nextTick()
    expect(document.activeElement).toBe(wrapper.get('[data-action=cancel]').element)
  })

  it('el slot por defecto sustituye el contenido y recibe reason y answer', async () => {
    const { wrapper, answerConfirm } = mountDialog(
      { reason: 'quit' },
      {
        default: ({ reason, answer }: { reason: string; answer: (ok: boolean) => void }) =>
          h('button', { class: 'mine', onClick: () => answer(true) }, reason),
      },
    )
    expect(wrapper.find('.tuf-dialog__title').exists()).toBe(false)
    await wrapper.get('.mine').trigger('click')
    expect(wrapper.get('.mine').text()).toBe('quit')
    expect(answerConfirm).toHaveBeenCalledExactlyOnceWith(true)
  })

  it('dos diálogos no comparten ids de título y cuerpo', () => {
    const a = mountDialog({ reason: 'restart' })
    const b = mountDialog({ reason: 'restart' })
    const ids = [a.wrapper, b.wrapper].map((w) => w.get('dialog').attributes('aria-labelledby'))
    expect(ids[0]).toBeTruthy()
    expect(ids[0]).not.toBe(ids[1])
    expect(a.wrapper.get('.tuf-dialog__title').attributes('id')).toBe(ids[0])
    expect(a.wrapper.get('dialog').attributes('aria-describedby')).toBe(a.wrapper.get('.tuf-dialog__body').attributes('id'))
  })

  it('labels parciales sustituyen solo esas claves', () => {
    const { wrapper } = mountDialog({ reason: 'restart' }, undefined, { confirmCancel: 'No' })
    expect(wrapper.get('[data-action=cancel]').text()).toBe('No')
    expect(wrapper.get('[data-action=continue]').text()).toBe('Continue')
  })
})
