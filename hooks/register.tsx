// /product opens the product agent chat in its own window, on the chats of the session it was typed in.
import type { Register } from 'claude-code'

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'product', description: 'Open the chat with the product agent in a window', immediate: true })
    return next(e)
  })

  on('command.run', { command: 'product' }, async $ => {
    const env = await $.process.hookEnv()
    const opened = await $.process.run(
      ['node', `${$.plugin.root}/chat/open.mjs`, env.CLAUDE_CODE_SESSION_ID ?? '', env.CLAUDE_PID ?? '', env.CLAUDE_PROJECT_DIR ?? ''],
      { timeoutMs: 120_000 }, // the first time, it builds the window
    )
    return { text: opened.exitCode === 0 ? 'Product agent chat opened in its own window.' : opened.stderr.trim() }
  })

  // While Claude waits for an answer, say where it can be watched.
  on('tool.call', { tool: /ask_product_agent$/ }, async ($, e, next) => {
    $.ui.status('Asking the product agent. /product to watch')
    try {
      return await next(e)
    } finally {
      $.ui.status(undefined)
    }
  })
}
