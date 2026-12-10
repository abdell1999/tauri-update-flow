const CORE = /^\d+\.\d+\.\d+$/
const PRE = /^[0-9A-Za-z]+(\.[0-9A-Za-z]+)*$/

/** Strict semver for URLs: `X.Y.Z` or `X.Y.Z-pre` (non-empty alphanumeric segments split by dots). */
export function isStrictSemver(version: string): boolean {
  const i = version.indexOf('-')
  const core = i === -1 ? version : version.slice(0, i)
  if (!CORE.test(core)) return false
  return i === -1 || PRE.test(version.slice(i + 1))
}

/** Builds the release URL, or `undefined` without a template or with a non-strict version. */
export function releaseUrlFrom(
  template: string | ((version: string) => string) | undefined,
  version: string,
): string | undefined {
  if (!template || !isStrictSemver(version)) return undefined
  return typeof template === 'function' ? template(version) : template.split('{version}').join(version)
}

/**
 * Whether to show the update notice. Only the exact skipped version is hidden,
 * so a newer one is offered again; a manual check always shows what it found.
 */
export function shouldNotify(o: { version: string; skippedVersion: string | null; manual: boolean }): boolean {
  return o.manual || o.version !== o.skippedVersion
}
