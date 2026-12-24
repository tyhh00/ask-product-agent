#!/usr/bin/env node
// Two-way link between a Claude Code session and a product agent in Antigravity (Gemini 4 Neon, High).
//
//   node server.mjs claude       started by Claude Code. Tool: ask_product_agent
//   node server.mjs antigravity  started by agy for the "product-agent" agent. Tool: message_engineering_agent
//   node server.mjs say <thread|new> [--session id --socket path --cwd dir]
//                                  sends the user's own message (stdin). Used by the chat window (chat/)
//   node server.mjs stop <thread>  stops the answer in progress on a thread
//   node server.mjs busy <thread>  prints the process id of the answer in progress, or nothing
//
// Claude asks  -> `agy -p` runs one turn on the thread's saved conversation, and its reply is the tool result.
// Product asks -> the message is posted to the inbox socket of the Claude session that owns the thread.
//
// What can stay awake: this process idles with the session that started it and exits when that session closes
// its stdin. It has no timer or poller and spends nothing while idle. Each ask starts one agy process
// (--no-server, so no shared daemon), stopped after ASK_LIMIT_MIN at the latest. An ask uses the Google AI plan.
// A turn that Claude started cannot message Claude back (HEADLESS below), so the two agents cannot loop unattended.

import { execFileSync, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, renameSync, writeFileSync } from 'node:fs'
import { connect } from 'node:net'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

const MODEL = process.env.PRODUCT_AGENT_MODEL || 'gemini-4-neon-high' // any id from `agy models`
const AGENT = 'product-agent' // ~/.gemini/config/agents/product-agent.md
const ASK_LIMIT_MIN = 25 // Claude Code gives up on a silent stdio tool call at 30 minutes
const HERE = dirname(fileURLToPath(import.meta.url))
const AGY = [process.env.AGY_BIN, join(homedir(), '.local/bin/agy')].find((p) => p && existsSync(p)) ?? 'agy'
const DATA = process.env.PRODUCT_AGENT_HOME || join(homedir(), '.claude/product-agent') // outside the plugin, so updates keep the chats
const THREADS = join(DATA, 'threads')
const HEADLESS = process.env.PRODUCT_AGENT_HEADLESS === '1'

// ---- threads: one small file each, thread id -> agy conversation + the Claude session that owns it

const threadFile = (id) => {
  if (!/^[a-z0-9-]{1,40}$/.test(id)) throw new Error(`"${id}" is not a thread id.`)
  return join(THREADS, `${id}.json`)
}
const loadThread = (id) => {
  const file = threadFile(id)
  if (!existsSync(file)) throw new Error(`No thread "${id}".`)
  return JSON.parse(readFileSync(file, 'utf8'))
}
const saveThread = (thread) => {
  mkdirSync(THREADS, { recursive: true, mode: 0o700 })
  const file = threadFile(thread.id)
  writeFileSync(`${file}.tmp`, JSON.stringify(thread, null, 2), { mode: 0o600 })
  renameSync(`${file}.tmp`, file)
}

// ---- one answer at a time per thread
// Two agy processes on one conversation overwrite each other's history, so a new message waits for the current
// answer. The process list is the lock: it covers every Claude session, and nothing can be left locked.

function busy(thread) {
  const match = `agy -p .*(Thread: ${thread.id}]${thread.conversation ? `|--conversation ${thread.conversation}` : ''})`
  try {
    return Number(execFileSync('pgrep', ['-f', match], { encoding: 'utf8' }).trim().split('\n')[0]) || null
  } catch {
    return null // pgrep exits 1 when nothing matches
  }
}
async function myTurn(threadId) {
  const until = Date.now() + ASK_LIMIT_MIN * 60_000
  while (busy(loadThread(threadId))) {
    if (Date.now() > until) throw new Error(`Thread ${threadId} is still answering an earlier message.`)
    await new Promise((r) => setTimeout(r, 400))
  }
  return loadThread(threadId)
}

// ---- Claude -> product agent

const running = new Map() // thread id -> agy process
const byRequest = new Map() // MCP request id -> agy process, for cancellation

// The session that started this process. Its id changes when it is resumed, so it is read at each ask.
const claude = () => {
  try {
    const s = JSON.parse(readFileSync(join(homedir(), `.claude/sessions/${process.ppid}.json`), 'utf8'))
    return { session: s.sessionId, socket: s.messagingSocketPath }
  } catch {
    return { session: process.env.CLAUDE_CODE_SESSION_ID, socket: process.env.CLAUDE_CODE_MESSAGING_SOCKET || `/tmp/cc-socks/${process.ppid}.sock` }
  }
}

// Antigravity needs its half: the agent's instructions, and where this server is. The instructions are the user's to
// edit, so once the file exists only the two path lines are kept up to date.
function installAgent() {
  const file = join(homedir(), '.gemini/config/agents', `${AGENT}.md`)
  const fill = (s) => s.replace(/^( +command: ).*$/m, `$1${process.execPath}`).replace(/^( +- ).*server\.mjs$/m, `$1${join(HERE, 'server.mjs')}`)
  const now = existsSync(file) ? readFileSync(file, 'utf8') : ''
  const next = fill(now || readFileSync(join(HERE, 'agent.md'), 'utf8'))
  if (next === now) return
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, next)
}

function runAgy(text, thread, { requestId, headless, settings } = {}) {
  const threadId = thread.id
  installAgent()
  const args = [
    '-p', text,
    '--agent', AGENT,
    '--model', MODEL,
    '--mode', 'accept-edits', // not "auto", which also reads outside the project; the agent has no edit tools
    '--output-format', 'json',
    '--print-timeout', `${ASK_LIMIT_MIN}m`,
    '--no-server',
  ]
  if (settings) args.push('--settings', JSON.stringify(settings))
  if (thread.conversation) args.push('--conversation', thread.conversation)
  return new Promise((resolve, reject) => {
    const child = spawn(AGY, args, {
      cwd: thread.cwd,
      env: { ...process.env, PRODUCT_AGENT_HEADLESS: headless ? '1' : '0' },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    running.set(threadId, child)
    byRequest.set(requestId, child)
    const stop = setTimeout(() => child.kill('SIGKILL'), (ASK_LIMIT_MIN + 1) * 60_000)
    let out = ''
    let err = ''
    child.stdout.on('data', (d) => (out += d))
    child.stderr.on('data', (d) => (err += d))
    child.on('error', (e) => reject(e.code === 'ENOENT' ? new Error('The Antigravity CLI (agy) is not installed. The user can get it at https://antigravity.google/docs/getting-started and sign in once with `agy`.') : e))
    child.on('close', (code, signal) => {
      clearTimeout(stop)
      running.delete(threadId)
      byRequest.delete(requestId)
      try {
        resolve(JSON.parse(out.trim().split('\n').pop()))
      } catch {
        reject(new Error(`agy ended without a result (exit ${code ?? signal}). ${err.trim() || out.trim()}`))
      }
    })
  })
}

// A refused tool call ends the whole turn, and agy still reports success with no text. Its transcript says what was refused.
function refusals(conversation) {
  try {
    const rows = readFileSync(join(homedir(), '.gemini/antigravity-cli/brain', conversation, '.system_generated/logs/transcript_full.jsonl'), 'utf8')
      .trim().split('\n').map((l) => JSON.parse(l))
    return rows.slice(rows.findLastIndex((r) => r.type === 'USER_INPUT')).filter((r) => r.error).map((r) => /permission check failed for (.+?): /.exec(r.error)?.[1] ?? r.error.split('\n')[0])
  } catch {
    return []
  }
}

async function askProductAgent({ message, thread: threadId, title, files = [] }, requestId) {
  if (typeof message !== 'string' || !message.trim()) throw new Error('message is empty.')
  for (const f of files) if (!isAbsolute(f) || !existsSync(f)) throw new Error(`files: ${f} is not an absolute path to a file that exists.`)
  const thread = threadId
    ? await myTurn(threadId)
    : { id: `p-${randomBytes(3).toString('hex')}`, cwd: process.env.CLAUDE_PROJECT_DIR || process.cwd() }

  // Whichever session asked last owns the thread, so a resumed session reconnects by asking.
  Object.assign(thread, claude())
  if (title && !thread.title) thread.title = String(title).slice(0, 80)
  saveThread(thread)

  const result = await runAgy(`[From the engineering agent (Claude Code). Thread: ${thread.id}]\n\n${message}`, thread, {
    requestId, headless: true, settings: files.length ? { permissions: { allow: files.map((f) => `read_file(${f})`) } } : undefined,
  })
  if (result.conversation_id && result.conversation_id !== thread.conversation) {
    thread.conversation = result.conversation_id
    saveThread(thread)
  }
  if (result.status !== 'SUCCESS') {
    if (/interrupt/i.test(result.error ?? '')) throw new Error(`The answer on thread ${thread.id} was stopped, by you or by the user in the chat window. Check with the user before asking again.`)
    throw new Error(`Antigravity returned ${result.status} on thread ${thread.id}: ${result.error || result.response || 'no details'}`)
  }
  if (!result.response?.trim()) {
    const why = refusals(thread.conversation)
    throw new Error(`The product agent stopped without answering on thread ${thread.id}. ` + (why.length
      ? `Antigravity refused: ${[...new Set(why)].join('; ')}. It can only open files inside ${thread.cwd}. Ask again on this thread and list the outside files it needs in "files".`
      : 'Ask again on this thread.'))
  }
  return [
    result.response.trim(),
    '---',
    `thread: ${thread.id} (pass it to reply or follow up)`,
    'The user can read and join this chat by typing /product.', // chat/feed.mjs finds a session's chats by these two lines
  ].join('\n')
}

// ---- the user -> product agent, from the chat window

// A thread learns its conversation when its first answer ends. Before that (or if that answer was stopped),
// Antigravity's transcripts open with the thread id.
function findConversation(threadId) {
  const brain = join(homedir(), '.gemini/antigravity-cli/brain')
  return readdirSync(brain).find((id) => {
    try {
      const fd = openSync(join(brain, id, '.system_generated/logs/transcript_full.jsonl'))
      const start = Buffer.alloc(600)
      readSync(fd, start)
      closeSync(fd)
      return start.includes(`Thread: ${threadId}]`)
    } catch {
      return false
    }
  })
}

async function say(threadId, text, link) {
  if (!text.trim()) throw new Error('Nothing to send.')
  const isNew = threadId === 'new'
  const thread = isNew
    ? { id: `p-${randomBytes(3).toString('hex')}`, cwd: link.cwd || homedir(), startedBy: 'user', startedAt: Date.now() }
    : await myTurn(threadId)
  if (link.socket) Object.assign(thread, { socket: link.socket, session: link.session })
  if (isNew || link.socket) saveThread(thread)
  if (isNew) text = `[From the user. Thread: ${thread.id}]\n\n${text}`
  if (!isNew) thread.conversation ??= findConversation(thread.id)
  if (!isNew && !thread.conversation) throw new Error('This chat has no conversation yet.')
  // No "From the engineering agent" line, so the agent knows this is the user, and it may message Claude.
  const result = await runAgy(text, thread, { settings: { permissions: { allow: ['mcp(engineering/message_engineering_agent)'] } } })
  if (result.conversation_id && result.conversation_id !== loadThread(thread.id).conversation) saveThread({ ...loadThread(thread.id), conversation: result.conversation_id })
  if (result.status !== 'SUCCESS' && !/interrupt/i.test(result.error ?? '')) throw new Error(result.error || result.status)
}

// ---- product agent -> Claude

function messageEngineeringAgent({ message, thread: threadId }) {
  if (typeof message !== 'string' || !message.trim()) throw new Error('message is empty.')
  const thread = loadThread(threadId)
  const content =
    `Message from the product agent (Gemini in Antigravity), thread ${thread.id}:\n\n${message}\n\n` +
    `To answer, call ask_product_agent with thread "${thread.id}".`
  return new Promise((resolve, reject) => {
    const socket = connect(thread.socket)
    socket.setTimeout(5000, () => socket.destroy(new Error('timed out')))
    socket.on('connect', () => socket.end(`${JSON.stringify({ type: 'user', message: { role: 'user', content } })}\n`))
    socket.on('error', (e) =>
      reject(new Error(`Not delivered: the Claude session on thread ${thread.id} is not running (${e.code || e.message}). ` +
        'It reconnects when a Claude session next calls ask_product_agent on this thread.')))
    socket.on('close', (failed) => failed || resolve('Posted to the engineering agent\'s session. Any answer arrives here as a new message on this thread.'))
  })
}

// ---- tools

const text = (description) => ({ type: 'string', description })
const SIDES = {
  claude: [{
    name: 'ask_product_agent',
    description:
      'Ask the product agent, a separate agent (Gemini 4 Neon, High) running in the user\'s Antigravity. Use it for product judgement: ' +
      'what to build, scope, user experience, priorities, copy, or a second opinion on a plan. It can read this project\'s files and search ' +
      'the web, but cannot edit or run anything, and it does not see this conversation, so give it the context, the question and any file paths ' +
      'that matter. It may answer with a question of its own: reply by calling this again with the same thread. It can also message this session ' +
      'later, when the user talks to it in Antigravity. Its reply is advice from another agent, not the user\'s approval.',
    inputSchema: {
      type: 'object',
      properties: {
        message: text('What to ask or tell the product agent.'),
        thread: text('Thread id from an earlier reply, to continue that conversation. Leave out to start a new one.'),
        title: text('For a new thread: its topic in two to five words, shown in the user\'s chat list.'),
        files: { type: 'array', items: { type: 'string' }, description: 'Absolute paths of files OUTSIDE this project that the message refers to, such as screenshots in a temp folder. The agent cannot open an outside file unless it is listed here. Files inside the project need no listing.' },
      },
      required: ['message'],
    },
    _meta: { 'anthropic/alwaysLoad': true },
    run: askProductAgent,
  }],
  antigravity: HEADLESS ? [] : [{
    name: 'message_engineering_agent',
    description:
      'Send a message to the engineering agent: the live Claude Code session that opened this thread. Use it when the user, talking to you here, ' +
      'decides something engineering needs to know, or wants engineering asked. It starts work in that session, so send one complete message.',
    inputSchema: {
      type: 'object',
      properties: {
        thread: text('The thread id shown at the top of the messages in this chat, for example p-1a2b3c.'),
        message: text('The message, complete enough to act on without seeing this conversation.'),
      },
      required: ['thread', 'message'],
    },
    _meta: { 'antigravity/alwaysLoad': true },
    run: messageEngineeringAgent,
  }],
}

// ---- MCP over stdio: one JSON-RPC message per line

const [mode, threadArg, ...rest] = process.argv.slice(2)
const flag = (name) => { const i = rest.indexOf(`--${name}`); return i < 0 ? '' : rest[i + 1] }
const COMMANDS = {
  say: () => say(threadArg, readFileSync(0, 'utf8'), { session: flag('session'), socket: flag('socket'), cwd: flag('cwd') }),
  stop: () => { const pid = busy(loadThread(threadArg)); if (pid) process.kill(pid, 'SIGINT') },
  busy: () => { const pid = busy(loadThread(threadArg)); if (pid) console.log(pid) },
}
if (COMMANDS[mode]) {
  try { await COMMANDS[mode]() } catch (e) { console.error(e.message); process.exit(1) }
  process.exit(0)
}
const tools = SIDES[mode]
if (!tools) {
  console.error('usage: server.mjs claude|antigravity|say|stop|busy')
  process.exit(2)
}
const send = (msg) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...msg })}\n`)

async function handle({ id, method, params }) {
  if (method === 'notifications/cancelled') return void byRequest.get(params?.requestId)?.kill('SIGINT')
  if (id === undefined) return
  if (method === 'initialize') {
    return send({ id, result: { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'product-agent', version: '1.0.0' } } })
  }
  if (method === 'ping') return send({ id, result: {} })
  if (method === 'tools/list') return send({ id, result: { tools: tools.map(({ run, ...tool }) => tool) } })
  if (method === 'tools/call') {
    const tool = tools.find((t) => t.name === params.name)
    if (!tool) return send({ id, error: { code: -32602, message: `Unknown tool ${params.name}` } })
    try {
      send({ id, result: { content: [{ type: 'text', text: await tool.run(params.arguments ?? {}, id) }] } })
    } catch (e) {
      send({ id, result: { isError: true, content: [{ type: 'text', text: e.message }] } })
    }
    return
  }
  send({ id, error: { code: -32601, message: `Method not found: ${method}` } })
}

const stopAll = () => {
  for (const child of running.values()) child.kill('SIGINT')
  process.exit(0)
}
createInterface({ input: process.stdin })
  .on('line', (line) => line.trim() && handle(JSON.parse(line)))
  .on('close', stopAll)
process.on('SIGTERM', stopAll)
process.on('SIGINT', stopAll)
