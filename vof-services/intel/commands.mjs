// Chat commands (/metals, /news) over VOF's live events connection.
// Uses Node's built-in WebSocket (Node 22+). Reconnects on its own.

export class Commands {
  /**
   * @param {object} o
   * @param {string} o.wsUrl     wss://chat.joinvof.com/ws
   * @param {string} o.token     bot token
   * @param {string} o.botId     the bot's own user id (its messages are ignored)
   * @param {Record<string, (msg) => Promise<string|null>>} o.handlers  "/metals" -> reply text
   */
  constructor({ wsUrl, token, botId, handlers, log = console, WebSocketImpl = globalThis.WebSocket, cooldownMs = 30000 }) {
    Object.assign(this, { wsUrl, token, botId, handlers, log, WebSocketImpl, cooldownMs });
    this.lastUse = new Map();
    this.backoff = 1000;
    this.stopped = false;
  }

  start(reply) {
    this.reply = reply;
    if (!this.WebSocketImpl) {
      this.log.warn('No WebSocket in this Node version; chat commands are off (needs Node 22+).');
      return;
    }
    this.connect();
  }

  stop() {
    this.stopped = true;
    clearInterval(this.pinger);
    this.ws?.close();
  }

  connect() {
    if (this.stopped) return;
    const ws = new this.WebSocketImpl(this.wsUrl);
    this.ws = ws;
    ws.addEventListener('open', () => {
      ws.send(JSON.stringify({ type: 'Authenticate', token: this.token }));
      clearInterval(this.pinger);
      this.pinger = setInterval(() => { try { ws.send(JSON.stringify({ type: 'Ping', data: Date.now() })); } catch { /* closed */ } }, 20000);
    });
    ws.addEventListener('message', ev => {
      let e;
      try { e = JSON.parse(typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString()); } catch { return; }
      if (e.type === 'Authenticated') { this.backoff = 1000; this.log.info('Chat commands connected.'); }
      if (e.type === 'Error') this.log.warn(`Events connection error: ${e.error}`);
      if (e.type === 'Message') this.onMessage(e).catch(err => this.log.warn(`Command failed: ${err.message}`));
    });
    ws.addEventListener('close', () => {
      clearInterval(this.pinger);
      if (this.stopped) return;
      this.log.warn(`Events connection closed; reconnecting in ${Math.round(this.backoff / 1000)}s`);
      setTimeout(() => this.connect(), this.backoff);
      this.backoff = Math.min(this.backoff * 2, 60000);
    });
    ws.addEventListener('error', () => { /* close follows */ });
  }

  /** Handle one message event. Returns the reply text, or null. */
  async onMessage(m) {
    if (!m.content || m.author === this.botId) return null;
    const cmd = m.content.trim().split(/\s+/)[0].toLowerCase();
    const handler = this.handlers[cmd];
    if (!handler) return null;
    const key = `${m.channel}:${cmd}`;
    const last = this.lastUse.get(key) ?? 0;
    if (Date.now() - last < this.cooldownMs) return null; // one answer per channel per 30 s
    this.lastUse.set(key, Date.now());
    const text = await handler(m);
    if (text && this.reply) await this.reply(m.channel, m._id, text);
    return text;
  }
}
