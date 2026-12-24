#!/usr/bin/env node
// Opens the chat window on one Claude session's chats: node open.mjs <session id> <process id> <project folder>
// The window is a small Mac app, built here from main.swift the first time and whenever this folder changes.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const DATA = process.env.PRODUCT_AGENT_HOME || join(homedir(), '.claude/product-agent')
const APP = join(DATA, 'Product Agent.app')
const [session, pid, cwd] = process.argv.slice(2)
// Where that session receives messages, so the product agent can reach it.
const inbox = () => {
  try { return JSON.parse(readFileSync(join(homedir(), `.claude/sessions/${pid}.json`), 'utf8')).messagingSocketPath } catch { return `/tmp/cc-socks/${pid}.sock` }
}
const xml = (s) => s.replace(/[&<>]/g, (c) => `&#${c.charCodeAt(0)};`)

function build() {
  const source = join(HERE, 'main.swift')
  const stamp = createHash('sha256').update(readFileSync(source)).update(HERE).update(process.execPath).digest('hex').slice(0, 16)
  const plist = join(APP, 'Contents/Info.plist')
  try { if (readFileSync(plist, 'utf8').includes(stamp)) return } catch { /* not built yet */ }
  mkdirSync(join(APP, 'Contents/MacOS'), { recursive: true })
  try {
    execFileSync('swiftc', ['-O', source, '-o', join(APP, 'Contents/MacOS/Product Agent')], { stdio: ['ignore', 'ignore', 'pipe'] })
  } catch (e) {
    throw new Error(e.code === 'ENOENT' || /xcode-select|developer tools/i.test(String(e.stderr)) ? 'Building the window needs Apple\'s command line tools. Run: xcode-select --install' : `The window did not build. ${e.stderr ?? e.message}`)
  }
  const values = {
    CFBundleIdentifier: 'com.github.tyhh00.ask-product-agent', CFBundleName: 'Product Agent', CFBundleExecutable: 'Product Agent', CFBundlePackageType: 'APPL',
    CFBundleShortVersionString: '1.0', ChatFolder: HERE, NodePath: process.execPath, BuildStamp: stamp,
  }
  writeFileSync(plist, `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
${Object.entries(values).map(([k, v]) => `<key>${k}</key><string>${xml(v)}</string>`).join('\n')}
<key>NSHighResolutionCapable</key><true/>
<key>CFBundleDocumentTypes</key><array><dict><key>CFBundleTypeName</key><string>Chat context</string><key>CFBundleTypeRole</key><string>Viewer</string><key>LSItemContentTypes</key><array><string>public.json</string></array><key>LSHandlerRank</key><string>None</string></dict></array>
</dict></plist>
`)
  execFileSync('codesign', ['--force', '-s', '-', APP], { stdio: 'ignore' })
}

try {
  if (process.platform !== 'darwin') throw new Error('The chat window is Mac only for now. Claude can still use ask_product_agent.')
  mkdirSync(DATA, { recursive: true, mode: 0o700 })
  build()
  writeFileSync(join(DATA, 'context.json'), JSON.stringify({ session, socket: inbox(), cwd }))
  if (!process.argv.includes('--build-only')) execFileSync('open', ['-a', APP, join(DATA, 'context.json')])
} catch (e) {
  console.error(e.message)
  process.exit(1)
}
