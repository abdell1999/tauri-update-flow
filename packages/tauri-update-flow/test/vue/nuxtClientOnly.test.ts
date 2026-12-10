import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import { cloneVNode, h, ref, type Component, type VNode } from 'vue'
import type { UpdateState } from '../../src/core/types'
import { UPDATE_FLOW_KEY, UpdateBanner, UpdateCheckButton, UpdateConfirmDialog, type UseUpdateFlow } from '../../src/vue'

/**
 * What Nuxt's `createClientOnly` (components registered with `mode: 'client'`) does to a
 * component whose setup returns a render function: it reads `res.children` and calls
 * `h(res)`, so the render must return one VNode, never null or an array.
 */
function clientOnly(component: Component): Component {
  const c = component as { setup(props: unknown, ctx: unknown): (...args: unknown[]) => VNode }
  return {
    ...c,
    setup(props: unknown, ctx: unknown) {
      const render = c.setup(props, ctx)
      return (...args: unknown[]) => {
        const res = render(...args)
        return res.children === null || typeof res.children === 'string' ? cloneVNode(res) : h(res)
      }
    },
  } as Component
}

function mountClientOnly(component: Component, state: UpdateState, slots?: Record<string, unknown>) {
  const flow = {
    supported: true,
    bannerState: ref(state),
    state: ref(state),
    confirm: ref(null),
    checkFromSettings: vi.fn(async () => ({ kind: 'upToDate' })),
  }
  return mount(clientOnly(component), {
    slots: slots as never,
    global: { provide: { [UPDATE_FLOW_KEY as symbol]: flow as unknown as UseUpdateFlow } },
  })
}

const available: UpdateState = {
  kind: 'available',
  info: { version: '1.10.0', currentVersion: '1.9.0' },
  installKind: 'self',
}

describe('components under Nuxt client-only wrapping', () => {
  it('UpdateBanner idle renders nothing visible without throwing', () => {
    const wrapper = mountClientOnly(UpdateBanner, { kind: 'idle' })
    expect(wrapper.find('.tuf-banner').exists()).toBe(false)
  })

  it('UpdateBanner renders the banner and a default slot', () => {
    expect(mountClientOnly(UpdateBanner, available).find('.tuf-banner').exists()).toBe(true)
    const slotted = mountClientOnly(UpdateBanner, available, { default: () => [h('i', 'a'), h('i', 'b')] })
    expect(slotted.findAll('i')).toHaveLength(2)
  })

  it('UpdateCheckButton renders its button and status', () => {
    const wrapper = mountClientOnly(UpdateCheckButton, { kind: 'idle' })
    expect(wrapper.find('button.tuf-check').exists()).toBe(true)
    expect(wrapper.find('.tuf-check__result').exists()).toBe(true)
  })

  it('UpdateConfirmDialog renders its dialog', () => {
    expect(mountClientOnly(UpdateConfirmDialog, { kind: 'idle' }).find('dialog').exists()).toBe(true)
  })
})
