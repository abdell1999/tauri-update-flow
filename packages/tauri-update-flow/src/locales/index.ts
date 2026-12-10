export type Labels = {
  available: string
  notes: string
  later: string
  skip: string
  install: string
  download: string
  downloading: string
  downloadingUnknown: string
  ready: string
  restartNow: string
  restartLater: string
  installing: string
  error: string
  retry: string
  checkNow: string
  checking: string
  upToDate: string
  checkFailed: string
  confirmRestartTitle: string
  confirmQuitTitle: string
  confirmBody: string
  confirmContinue: string
  confirmCancel: string
  /** «Check now» in dev, a plain browser or Tauri mobile, where the app cannot update itself. */
  unsupported: string
}

export { en } from './en'
export { es } from './es'

/** Replaces `{name}` placeholders whose name is in `vars`; any other placeholder stays as written. */
export function formatLabel(label: string, vars: Record<string, string | number>): string {
  return label.replace(/\{(\w+)\}/g, (placeholder, name: string) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : placeholder,
  )
}
