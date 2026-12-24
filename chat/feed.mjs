#!/usr/bin/env node
// Everything the chat window knows. Speaks JSON lines: requests on stdin, {type:'state'} on stdout.
//   {type:'open', context:{session, socket, cwd}}   which Claude session the window was opened from
//   {type:'pick', id}   {type:'say', id, text}   {type:'stop', id}      id null in 'say' starts a new chat
//
// Runs only while the window is open: it exits when the window closes its stdin, after sending what the user had
// already queued (each answer is stopped by server.mjs after 25 minutes at the latest). Every 600 ms it checks the size of
// a few local files. It calls no model by itself; only a message the user sends does.

import { spawn } from 'node:child_process'
import { closeSync, existsSync, fstatSync, openSync, readdirSync, readFileSync, readSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

const HOME = homedir()
const SERVER = join(dirname(dirname(fileURLToPath(import.meta.url))), 'server/server.mjs')
const THREADS = join(process.env.PRODUCT_AGENT_HOME || join(HOME, '.claude/product-agent'), 'threads')
const BRAIN = process.env.PRODUCT_AGENT_BRAIN ?? join(HOME, '.gemini/antigravity-cli/brain')
const PROJECTS = process.env.PRODUCT_AGENT_PROJECTS ?? join(HOME, '.claude/projects')
const SESSIONS = join(HOME, '.claude/sessions')

const json = (path) => { try { return JSON.parse(readFileSync(path, 'utf8')) } catch { return null } }
const list = (path) => { try { return readdirSync(path) } catch { return [] } }

// Reads the whole new lines of a growing file.
class Tail {
  constructor(path) { this.path = path; this.at = 0 }
  read() {
    let fd
    try { fd = openSync(this.path) } catch { return { lines: [], fresh: false } }
    try {
      const size = fstatSync(fd).size
      const fresh = size < this.at // rewritten from the start
      if (fresh) this.at = 0
      if (size === this.at) return { lines: [], fresh }
      const bytes = Buffer.alloc(size - this.at)
      readSync(fd, bytes, 0, bytes.length, this.at)
      const end = bytes.lastIndexOf(10) + 1
      this.at += end
      return { lines: bytes.subarray(0, end).toString('utf8').split('\n').filter(Boolean), fresh }
    } finally { closeSync(fd) }
  }
}

// ---- Antigravity's transcript -> chat messages

const FROM_CLAUDE = /^\[From the engineering agent[^\]]*\]\s*/
const FROM_USER = /^\[From the user[^\]]*\]\s*/
const str = (v) => (typeof v === 'string' ? v : '')
const file = (p) => p.split('/').filter(Boolean).pop() ?? p

function did(name, args = {}) {
  const values = Object.values(args).map(str)
  const path = str(args.Path) || str(args.AbsolutePath) || values.find((v) => v.startsWith('/')) || ''
  const query = str(args.query) || str(args.Query) || str(args.Pattern) || values.find(Boolean) || ''
  if (/message_engineering_agent$/.test(name)) return 'Telling Claude'
  if (/read_file|view_file/.test(name)) return `Read ${file(path)}`
  if (/list_dir/.test(name)) return `Looked in ${file(path)}`
  if (/search_web/.test(name)) return `Searched the web for “${query}”`
  if (/grep|find/.test(name)) return `Searched the files for “${query}”`
  return name.replace(/^mcp_/, '').replaceAll('_', ' ')
}

export class Chat {
  constructor(path) { this.tail = new Tail(path); this.clear() }
  clear() { this.messages = []; this.answered = true; this.step = '' }
  note(text) {
    const last = this.messages.at(-1)
    if (last?.from === 'note') {
      if (!last.items.includes(text)) last.items.push(text)
    } else this.messages.push({ from: 'note', items: [text] })
  }
  refresh() {
    const { lines, fresh } = this.tail.read()
    if (fresh) this.clear()
    for (const line of lines) {
      let row
      try { row = JSON.parse(line) } catch { continue }
      this.add(row)
    }
    return lines.length > 0 || fresh
  }
  add(row) {
    const text = str(row.content)
    const at = row.created_at
    if (row.type === 'USER_INPUT') {
      const said = (/<USER_REQUEST>\n?([\s\S]*?)\n?<\/USER_REQUEST>/.exec(text)?.[1] ?? text).trim()
      this.messages.push({ from: FROM_CLAUDE.test(said) ? 'claude' : 'you', text: said.replace(FROM_CLAUDE, '').replace(FROM_USER, ''), at })
      this.answered = false
      this.step = 'Thinking'
    } else if (row.type === 'PLANNER_RESPONSE') {
      const calls = row.tool_calls ?? []
      if (text.trim()) this.messages.push({ from: 'agent', text: text.trim(), at })
      for (const c of calls) {
        if (c.name.endsWith('message_engineering_agent')) this.messages.push({ from: 'agent', toClaude: true, text: str(c.args?.message), at })
        else this.note(did(c.name, c.args))
      }
      this.answered = calls.length === 0
      this.step = calls.length ? did(calls.at(-1).name, calls.at(-1).args).replace(/^Read /, 'Reading ').replace(/^Searched/, 'Searching').replace(/^Looked/, 'Looking') : ''
    } else if (row.error) {
      const path = /permission check failed for \w+ "([^"]+)"/.exec(str(row.error))?.[1]
      this.note(path ? `Could not open ${file(path)}, it is outside the project` : 'A step failed')
    } else if (row.type === 'CHECKPOINT') this.note('Earlier messages were summarised to save space')
  }
}

// ---- which chats exist, and which belong to the session the window was opened from

let context = {}
let picked // undefined: choose for the user. null: a new chat
let chose = false // the user picked it
const outbox = [] // the user's messages on their way, oldest first: { id, text, shown }
let error = null // { id, text }
let busyNow // undefined until checked
let isClosed = false
const chats = new Map() // thread id -> Chat
const found = new Map() // thread id -> conversation, for a first answer still in progress
let mine = new Set()
let own = null // tail of this session's own Claude transcript

function setContext(next) {
  context = next ?? {}
  picked = undefined
  chose = false
  busyNow = undefined
  mine = new Set()
  own = null
  const dir = context.session && list(PROJECTS).find((d) => existsSync(join(PROJECTS, d, `${context.session}.jsonl`)))
  if (dir) own = new Tail(join(PROJECTS, dir, `${context.session}.jsonl`))
}

function conversationOf(t) {
  if (t.conversation) return t.conversation
  if (found.has(t.id)) return found.get(t.id)
  for (const id of list(BRAIN)) {
    try {
      const fd = openSync(join(BRAIN, id, '.system_generated/logs/transcript_full.jsonl'))
      const start = Buffer.alloc(700)
      readSync(fd, start)
      closeSync(fd)
      if (start.includes(`Thread: ${t.id}`)) { found.set(t.id, id); return id }
    } catch { /* not a conversation */ }
  }
  return null
}

function chatOf(t) {
  const c = conversationOf(t)
  if (!c) return null
  const path = join(BRAIN, c, '.system_generated/logs/transcript_full.jsonl')
  if (chats.get(t.id)?.tail.path !== path) chats.set(t.id, new Chat(path))
  const chat = chats.get(t.id)
  chat.refresh()
  return chat
}

// A resumed or forked session gets a new id and process but keeps its history, and every answer it received ends
// with its thread and the line after it (see askProductAgent). So the conversation itself says which chats are its
// own. Both lines have to be there: a thread id on its own may be Claude talking about someone else's chat.
const REPLY = /thread: (p-[0-9a-f]+) \(pass it to reply or follow up\)\\nThe user can /g
function refreshMine(threads) {
  for (const line of own?.read().lines ?? []) for (const m of line.matchAll(REPLY)) mine.add(m[1])
  for (const t of threads) if (context.session && t.session === context.session) mine.add(t.id)
}

const firstWords = (text) => {
  const line = text.replace(/[#*_`>]/g, '').split(/\n|(?<=[.?!])\s/).map((s) => s.trim()).find((s) => s.length > 14) ?? text.trim()
  return line.length > 64 ? `${line.slice(0, 62).replace(/\s+\S*$/, '')}…` : line
}

function state() {
  const threads = list(THREADS).filter((f) => /^p-[0-9a-f]+\.json$/.test(f)).map((f) => ({ ...json(join(THREADS, f)), at: statSync(join(THREADS, f)).mtimeMs })).filter((t) => t.id)
  refreshMine(threads)
  const names = Object.fromEntries(list(SESSIONS).filter((f) => f.endsWith('.json')).map((f) => json(join(SESSIONS, f))).filter(Boolean).map((s) => [s.messagingSocketPath, s.name]))
  const rows = threads.map((t) => {
    const chat = chatOf(t)
    const last = chat?.messages.findLast((m) => m.at)
    return { id: t.id, title: t.title || firstWords(chat?.messages.find((m) => m.text)?.text ?? 'New chat'), folder: basename(t.cwd ?? ''), owner: names[t.socket] ?? '', mine: mine.has(t.id), at: last ? Date.parse(last.at) : t.at }
  }).sort((a, b) => b.at - a.at)

  // Opened before Claude has asked anything: move to its chat as soon as there is one, unless the user chose "New chat".
  if (picked === undefined || (picked === null && !chose && !outbox.length) || (picked && !rows.some((r) => r.id === picked))) picked = rows.find((r) => r.mine)?.id ?? null
  const chat = picked ? chats.get(picked) : null
  const going = outbox.filter((m) => m.id === picked)
  if (outbox[0]?.id === picked && chat?.messages.findLast((m) => m.from === 'you')?.text === outbox[0].text) outbox[0].shown = true
  return {
    type: 'state', rows, id: picked, messages: chat?.messages ?? [],
    busy: going.length > 0 || (!!picked && !!busyNow),
    stopped: !!chat && !chat.answered && busyNow === false && !going.length,
    step: chat && !chat.answered ? chat.step : 'Thinking',
    sending: going.filter((m) => !m.shown).map((m) => m.text),
    error: error && error.id === picked ? { text: error.text, words: error.words } : null,
    linked: !!context.session,
  }
}

let before = ''
function push() {
  const now = JSON.stringify(state())
  if (now !== before) process.stdout.write(`${(before = now)}\n`)
}

const run = (args, input) => new Promise((done) => {
  const child = spawn(process.execPath, [SERVER, ...args], { stdio: ['pipe', 'pipe', 'pipe'] })
  let out = '', err = ''
  child.stdout.on('data', (d) => (out += d))
  child.stderr.on('data', (d) => (err += d))
  child.on('close', (code) => done({ code, out: out.trim(), err: err.trim() }))
  child.stdin.end(input ?? '')
})

let checking = false
async function checkBusy() {
  const id = picked
  const chat = id && chats.get(id)
  if (checking || !id) return void (id || (busyNow = false))
  if (chat?.answered) return void (busyNow = false)
  checking = true
  const { out } = await run(['busy', id])
  if (picked === id) busyNow = !!out
  checking = false
}

// Messages go out one after another, so what the user writes during an answer follows it.
async function say(id, text) {
  text = text.trim()
  if (!text) return
  outbox.push({ id, text, shown: false })
  error = null
  push()
  if (outbox.length > 1) return
  while (outbox.length) {
    await deliver(outbox[0])
    outbox.shift()
    push()
  }
  if (isClosed) process.exit(0)
}
async function deliver(m) {
  // A chat of this session also gets this session's address, so the agent's messages to Claude arrive here.
  const link = !m.id || mine.has(m.id) ? ['--session', context.session ?? '', '--socket', context.socket ?? '', '--cwd', context.cwd ?? HOME] : []
  const started = Date.now()
  const watch = m.id ? null : setInterval(() => {
    const t = list(THREADS).map((f) => json(join(THREADS, f))).find((x) => x?.startedBy === 'user' && x.startedAt >= started)
    if (!t || m.id) return
    m.id = t.id
    mine.add(t.id)
    if (picked === null) picked = t.id
    clearInterval(watch)
  }, 150)
  const { code, err } = await run(['say', m.id ?? 'new', ...link], m.text)
  clearInterval(watch)
  if (code !== 0) error = { id: m.id, text: err || 'It did not go through. Try again.', words: m.text }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  createInterface({ input: process.stdin }).on('line', (line) => {
    const m = JSON.parse(line)
    if (m.type === 'open') setContext(m.context)
    if (m.type === 'pick') { picked = m.id; chose = true; busyNow = undefined }
    if (m.type === 'say') return void say(m.id, m.text)
    if (m.type === 'stop') void run(['stop', m.id]).then(push)
    before = ''
    push()
    void checkBusy().then(push)
  }).on('close', () => { isClosed = true; if (!outbox.length) process.exit(0) })
  process.stdout.on('error', () => {}) // the window is gone
  setInterval(() => { push(); void checkBusy() }, 600)
}
