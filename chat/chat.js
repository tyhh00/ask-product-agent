// Draws what feed.mjs reports, and hands back what the user does. The window calls receive() with each state.
const $ = (id) => document.getElementById(id)
const tell = (message) => window.webkit?.messageHandlers.app.postMessage(JSON.stringify(message))
const esc = (s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const el = (tag, cls, text) => {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text !== undefined) e.textContent = text
  return e
}

// Messages are markdown written by the agents. HTML in them is shown as text, and links only ask the window to open them.
marked.use({
  gfm: true, breaks: true,
  renderer: {
    html: ({ text }) => esc(text),
    image: ({ text, href }) => esc(text || href),
    link({ href, tokens }) { return `<a data-href="${esc(href)}">${this.parser.parseInline(tokens)}</a>` },
  },
})
document.addEventListener('click', (e) => {
  const link = e.target.closest?.('a[data-href]')
  if (link) tell({ type: 'link', href: link.dataset.href })
})

let now = null
let drawn = [] // one key per message on screen
const drafts = {} // unsent words, kept per chat
const key = () => now?.id ?? 'new'
const clock = (at) => {
  const d = new Date(at)
  const today = d.toDateString() === new Date().toDateString()
  return d.toLocaleString([], today ? { hour: 'numeric', minute: '2-digit' } : { month: 'short', day: 'numeric' })
}

function message(m) {
  if (m.from === 'note') {
    // Files opened in a row read as one line.
    const files = m.items.filter((i) => i.startsWith('Read ')).map((i) => i.slice(5))
    const rest = m.items.filter((i) => !i.startsWith('Read '))
    return el('p', 'note', [files.length && `Read ${files.join(', ')}`, ...rest].filter(Boolean).join('. '))
  }
  const box = el('article', m.toClaude ? 'agent tell' : m.from)
  if (m.from !== 'you') {
    const who = el('div', 'who', m.toClaude ? 'Told Claude' : m.from === 'claude' ? 'Claude' : 'Product agent')
    if (m.at) who.append(el('time', '', clock(m.at)))
    box.append(who)
  }
  const body = el('div', 'body')
  body.innerHTML = marked.parse(m.text)
  box.append(body)
  if (m.from === 'claude' && m.text.length > 420) {
    box.classList.add('long')
    const more = el('button', 'more', 'Show all')
    more.onclick = () => { more.textContent = box.classList.toggle('open') ? 'Show less' : 'Show all' }
    box.append(more)
  }
  return box
}

function row(r) {
  const b = el('button', `row${r.id === now.id ? ' on' : ''}`)
  b.append(el('b', '', r.title), el('span', '', `${r.folder}, ${clock(r.at)}`))
  b.title = r.title
  b.onclick = () => pick(r.id)
  return b
}
function pick(id) {
  if (id === now?.id && drawn.length) return
  tell({ type: 'pick', id })
}

const log = $('log')
const isAtEnd = () => log.scrollHeight - log.scrollTop - log.clientHeight < 90
// A long answer is read from its first line, so bring its top into view, not its end.
function showLast() {
  const last = [...log.children].findLast((c) => c.matches('.agent, .you, .fail'))
  if (last && last.offsetHeight > log.clientHeight * 0.7) log.scrollTop = last.offsetTop - log.offsetTop - 14
  else log.scrollTop = log.scrollHeight
  $('latest').hidden = true
}
$('latest').onclick = showLast
log.onscroll = () => { if (isAtEnd()) $('latest').hidden = true }

window.receive = (state) => {
  const isOther = !now || now.id !== state.id
  const wasNew = now && now.id === null && state.id !== null && now.sending.length // the chat just got its id
  const atEnd = isAtEnd()
  if (isOther && now) drafts[key()] = wasNew ? '' : $('text').value
  now = state

  const mine = state.rows.filter((r) => r.mine), others = state.rows.filter((r) => !r.mine)
  $('mine').replaceChildren(...(mine.length ? [el('h2', '', 'This Claude chat'), ...mine.map(row)] : []))
  $('others').replaceChildren(...(others.length ? [el('h2', '', mine.length ? 'Other Claude chats' : 'From other Claude chats'), ...others.map(row)] : []))
  $('new').classList.toggle('on', state.id === null)

  const r = state.rows.find((x) => x.id === state.id)
  $('title').textContent = r?.title ?? 'New chat'
  $('about').textContent = !r ? (state.linked ? 'Linked to the Claude chat you opened this from' : '') : r.mine ? 'Linked to the Claude chat you opened this from' : r.owner ? `Belongs to the Claude chat “${r.owner}”` : 'Belongs to another Claude chat'
  document.title = r?.title ?? 'Product agent'

  const items = [...state.messages]
  for (const text of state.sending) items.push({ from: 'you', text, wait: true })
  if (state.stopped) items.push({ from: 'note', items: ['Stopped before it answered'] })
  const keys = items.map((m) => JSON.stringify(m))
  if (isOther) { drawn = []; log.replaceChildren() }
  $('empty')?.remove()
  let added = 0
  keys.forEach((k, i) => {
    if (drawn[i] === k) return
    const node = message(items[i])
    if (items[i].wait) node.classList.add('wait')
    if (log.children[i] && i < drawn.length) log.children[i].replaceWith(node)
    else log.insertBefore(node, log.children[i] ?? null)
    if (items[i].from !== 'note') added++
  })
  while (log.children.length > keys.length) log.lastChild.remove()
  drawn = keys
  if (state.error) {
    log.append(el('p', 'fail', state.error.text))
    if (!$('text').value) { $('text').value = state.error.words; grow() }
  }
  if (!items.length) {
    const box = el('div')
    box.id = 'empty'
    box.append(el('h2', '', state.id === null ? 'Ask the product agent' : 'Starting'), el('p', '', state.id === null ? 'It reads this project and answers here. It can also pass things on to Claude when you ask it to.' : 'The first message is on its way.'))
    log.append(box)
  }

  $('busy').hidden = !state.busy
  $('step').textContent = state.step
  if (isOther) {
    $('text').value = drafts[key()] ?? ''
    grow()
    showLast()
    $('text').focus()
  } else if (added) {
    if (atEnd || items.at(-1)?.from === 'you') showLast()
    else $('latest').hidden = false
  }
  $('text').placeholder = state.busy ? 'Sent after this answer' : 'Message the product agent'
  ready()
}

// A new chat takes one message until it exists; after that they queue.
function ready() { $('send').disabled = !now || !$('text').value.trim() || (now.id === null && now.sending.length > 0) }

function grow() {
  const t = $('text')
  t.style.height = 'auto'
  t.style.height = `${t.scrollHeight + 2}px`
  ready()
}
function send() {
  const text = $('text').value.trim()
  if ($('send').disabled) return
  $('text').value = drafts[key()] = ''
  grow()
  tell({ type: 'say', id: now.id, text })
}
$('text').oninput = grow
$('text').onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send() } }
$('form').onsubmit = (e) => { e.preventDefault(); send() }
$('stop').onclick = () => tell({ type: 'stop', id: now.id })
$('new').onclick = () => pick(null)
tell({ type: 'ready' })
