import { computed, type PropType } from 'vue'
import { en, type Labels } from '../../locales'

/** The `labels` prop shared by every component: partial, merged over English. */
export const labelsProp = {
  type: Object as PropType<Partial<Labels>>,
  default: undefined,
}

export function useLabels(props: { labels?: Partial<Labels> }) {
  return computed<Labels>(() => ({ ...en, ...props.labels }))
}
