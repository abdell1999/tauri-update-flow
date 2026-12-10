// Builds 0.1.0 and 0.2.0 of the example, signs them with a throwaway key,
// writes latest.json pointing at 0.2.0 and serves it on http://localhost:8787.
// Run by hand: `pnpm -C examples/vue-app e2e`. Needs a Rust toolchain; the first build is slow.
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const keysDir = join(root, '.keys')
const outDir = join(root, 'e2e-out')
const keyPath = join(keysDir, 'update.key')
const PORT = 8787
const VERSIONS = ['0.1.0', '0.2.0']
// `--dry-run` prints every tauri command (argv and extra env) without running anything.
const dryRun = process.argv.includes('--dry-run')

const targets = {
  win32: { bundle: 'nsis', dir: 'nsis', ext: '.exe', os: 'windows' },
  linux: { bundle: 'appimage', dir: 'appimage', ext: '.AppImage', os: 'linux' },
}
const target = targets[process.platform]
if (!target) {
  console.error('The end-to-end test supports Windows and Linux only.')
  process.exit(1)
}
const arch = process.arch === 'arm64' ? 'aarch64' : 'x86_64'

function tauri(args, env = {}) {
  // With `shell: true` on Windows cmd.exe re-parses the line: empty or JSON arguments would break.
  for (const arg of args) {
    if (arg === '' || /["{}]/.test(arg)) throw new Error(`Unsafe argument for the shell: ${JSON.stringify(arg)}`)
  }
  if (dryRun) {
    console.log(`pnpm exec tauri ${args.join(' ')}`, Object.keys(env).length ? JSON.stringify(env) : '')
    return
  }
  const result = spawnSync('pnpm', ['exec', 'tauri', ...args], {
    cwd: root,
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: { ...process.env, ...env },
  })
  if (result.status !== 0) {
    console.error(`tauri ${args[0]} failed`)
    process.exit(result.status ?? 1)
  }
}

// 1. Keys (never committed: .keys/ is in .gitignore).
if (dryRun || !existsSync(keyPath)) {
  mkdirSync(keysDir, { recursive: true })
  // `--ci` skips the prompt and leaves the key without a password.
  tauri(['signer', 'generate', '--ci', '-w', keyPath])
}
const pubkey = dryRun ? 'DRY_RUN_PUBKEY' : readFileSync(`${keyPath}.pub`, 'utf8').trim()

// 2. Build both versions. The version and the public key are passed as a config
// override, so the files in the repo stay as they are.
mkdirSync(outDir, { recursive: true })
const artifacts = {}
for (const version of VERSIONS) {
  // A file, not inline JSON: quotes do not survive the Windows shell.
  const configPath = join(outDir, `config-${version}.json`)
  writeFileSync(configPath, JSON.stringify({ version, plugins: { updater: { pubkey } } }))
  tauri(['build', '--bundles', target.bundle, '--config', configPath], {
    TAURI_SIGNING_PRIVATE_KEY_PATH: keyPath,
    TAURI_SIGNING_PRIVATE_KEY_PASSWORD: '',
  })
  if (dryRun) continue
  const bundleDir = join(root, '..', '..', 'target', 'release', 'bundle', target.dir)
  const file = readdirSync(bundleDir).find((f) => f.includes(`_${version}_`) && f.endsWith(target.ext))
  if (!file) {
    console.error(`No ${target.ext} for ${version} in ${bundleDir}`)
    process.exit(1)
  }
  const versionDir = join(outDir, version)
  mkdirSync(versionDir, { recursive: true })
  copyFileSync(join(bundleDir, file), join(versionDir, file))
  copyFileSync(join(bundleDir, `${file}.sig`), join(versionDir, `${file}.sig`))
  artifacts[version] = { file, versionDir }
}

if (dryRun) process.exit(0)

// 3. latest.json pointing at 0.2.0.
const next = artifacts['0.2.0']
const latest = {
  version: '0.2.0',
  notes: 'End-to-end test release.',
  pub_date: new Date().toISOString(),
  platforms: {
    [`${target.os}-${arch}`]: {
      signature: readFileSync(join(next.versionDir, `${next.file}.sig`), 'utf8').trim(),
      url: `http://localhost:${PORT}/${encodeURIComponent(next.file)}`,
    },
  },
}
writeFileSync(join(outDir, 'latest.json'), JSON.stringify(latest, null, 2))
copyFileSync(join(next.versionDir, next.file), join(outDir, next.file))

// 4. Serve it.
const types = { '.json': 'application/json' }
const handler = (req, res) => {
  const name = decodeURIComponent((req.url ?? '/').split('?')[0]).replace(/^\/+/, '')
  const path = join(outDir, name)
  if (!name || name.includes('..') || !existsSync(path) || !path.startsWith(outDir)) {
    res.writeHead(404).end()
    return
  }
  const ext = name.slice(name.lastIndexOf('.'))
  const body = readFileSync(path)
  res.writeHead(200, { 'content-type': types[ext] ?? 'application/octet-stream', 'content-length': body.length })
  res.end(body)
}
// Loopback only, never the LAN. `localhost` may resolve to either address, so bind both.
createServer(handler).listen(PORT, '127.0.0.1', () => {
  const old = artifacts['0.1.0']
  console.log(`
Serving ${outDir} on http://localhost:${PORT}

Manual steps:
  1. Install 0.1.0: ${join(old.versionDir, old.file)}
  2. Open the app. About 2 seconds later the banner offers 0.2.0.
  3. Go through the checklist in examples/vue-app/README.md.
  4. Press Ctrl+C here when you are done.
`)
})
createServer(handler)
  .on('error', () => {}) // no IPv6 loopback on this machine: 127.0.0.1 is enough
  .listen(PORT, '::1')
