import { inject, shallowReadonly, shallowRef, type App, type InjectionKey, type Plugin, type Ref } from 'vue'
import { createUpdateFlow, type ConfirmReason, type UpdateFlow, type UpdateFlowOptions } from '../core/flow'
import type { ReadonlyStore } from '../core/store'
import type { UpdateState } from '../core/types'

export type UseUpdateFlow = Omit<UpdateFlow, 'state' | 'bannerState' | 'confirm'> & {
  state: Readonly<Ref<UpdateState>>
  bannerState: Readonly<Ref<UpdateState>>
  confirm: Readonly<Ref<{ reason: ConfirmReason } | null>>
  /** The framework-free flow underneath. */
  flow: UpdateFlow
}

export const UPDATE_FLOW_KEY: InjectionKey<UseUpdateFlow> = Symbol('tauri-update-flow')

/** A read-only ref kept in sync with a store; the returned function stops the sync. */
function bind<T>(store: ReadonlyStore<T>): { ref: Readonly<Ref<T>>; stop: () => void } {
  const source = shallowRef(store.getState()) as Ref<T>
  const stop = store.subscribe((next) => {
    source.value = next
  })
  return { ref: shallowReadonly(source) as Readonly<Ref<T>>, stop }
}

/** Runs `fn` when the app unmounts. `app.onUnmount` needs Vue 3.5; older versions wrap `app.unmount`. */
function onAppUnmount(app: App, fn: () => void) {
  if (typeof app.onUnmount === 'function') {
    app.onUnmount(fn)
    return
  }
  const unmount = app.unmount.bind(app)
  let done = false
  app.unmount = () => {
    if (!done) {
      done = true
      fn()
    }
    unmount()
  }
}

/**
 * Creates one update flow, provides it to the app and, unless `autoStart` is false, starts it.
 * The flow is disposed when the app unmounts.
 */
export function createUpdateFlowPlugin(options: UpdateFlowOptions & { autoStart?: boolean } = {}): Plugin {
  const { autoStart, ...flowOptions } = options
  return {
    install(app) {
      const flow = createUpdateFlow(flowOptions)
      const state = bind(flow.state)
      const bannerState = bind(flow.bannerState)
      const confirm = bind(flow.confirm)
      const api: UseUpdateFlow = {
        ...flow,
        state: state.ref,
        bannerState: bannerState.ref,
        confirm: confirm.ref,
        flow,
      }
      app.provide(UPDATE_FLOW_KEY, api)
      const stopStart = autoStart !== false && flow.supported ? flow.start() : null
      onAppUnmount(app, () => {
        stopStart?.()
        flow.dispose()
        state.stop()
        bannerState.stop()
        confirm.stop()
      })
    },
  }
}

export function useUpdateFlow(): UseUpdateFlow {
  const api = inject(UPDATE_FLOW_KEY, null)
  if (!api) throw new Error('tauri-update-flow: install createUpdateFlowPlugin first')
  return api
}
