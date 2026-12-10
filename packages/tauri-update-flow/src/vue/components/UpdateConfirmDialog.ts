import { defineComponent, h, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { ConfirmReason } from '../../core/flow'
import { useUpdateFlow } from '../plugin'
import { labelsProp, useLabels } from './labels'

/** Per-instance ids (Vue 3.4 has no `useId`); the components only render on the client. */
let instances = 0

export const UpdateConfirmDialog = defineComponent({
  name: 'UpdateConfirmDialog',
  props: { labels: labelsProp },
  setup(props, { slots }) {
    const flow = useUpdateFlow()
    const labels = useLabels(props)
    const dialog = ref<HTMLDialogElement | null>(null)
    const cancelButton = ref<HTMLButtonElement | null>(null)
    const id = ++instances
    const titleId = `tuf-dialog-title-${id}`
    const bodyId = `tuf-dialog-body-${id}`

    const answer = (ok: boolean) => flow.answerConfirm(ok)

    async function sync() {
      const el = dialog.value
      if (!el) return
      if (flow.confirm.value) {
        if (!el.open) el.showModal()
        await nextTick()
        cancelButton.value?.focus()
      } else if (el.open) {
        el.close()
      }
    }

    onMounted(sync)
    watch(() => flow.confirm.value, sync, { flush: 'post' })
    onBeforeUnmount(() => {
      if (dialog.value?.open) dialog.value.close()
    })

    return () => {
      const pending = flow.confirm.value
      const l = labels.value
      const reason: ConfirmReason | null = pending?.reason ?? null
      const content = !reason
        ? []
        : slots.default
          ? slots.default({ reason, answer })
          : [
              h('h2', { id: titleId, class: 'tuf-dialog__title' }, reason === 'quit' ? l.confirmQuitTitle : l.confirmRestartTitle),
              h('p', { id: bodyId, class: 'tuf-dialog__body' }, l.confirmBody),
              h('div', { class: 'tuf-dialog__actions' }, [
                h(
                  'button',
                  { type: 'button', class: 'tuf-button', 'data-action': 'cancel', ref: cancelButton, onClick: () => answer(false) },
                  l.confirmCancel,
                ),
                h(
                  'button',
                  { type: 'button', class: 'tuf-button tuf-button--primary', 'data-action': 'continue', onClick: () => answer(true) },
                  l.confirmContinue,
                ),
              ]),
            ]
      return h(
        'dialog',
        {
          ref: dialog,
          class: 'tuf-dialog',
          role: 'dialog',
          'aria-modal': 'true',
          'aria-labelledby': slots.default ? undefined : titleId,
          'aria-describedby': slots.default ? undefined : bodyId,
          onCancel: (event: Event) => {
            event.preventDefault()
            answer(false)
          },
        },
        content,
      )
    }
  },
})
