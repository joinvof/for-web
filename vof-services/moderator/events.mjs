// VOF's live events connection. Uses Node's built-in WebSocket (Node 22+).
// Reconnects on its own, including when the connection goes quiet without closing.

export class Events {
  constructor({ wsUrl, token, onEvent, log = console, WebSocketImpl = globalThis.WebSocket, pingMs = 20_000 }) {
    Object.assign(this, { wsUrl, token, onEvent, log, WebSocketImpl, pingMs });
    this.backoff = 1000;
    this.stopped = false;
  }

  start() {
    if (this.stopped) return;
    const ws = new this.WebSocketImpl(this.wsUrl);
    this.ws = ws;
    let lastHeard = Date.now();
    let pinger = null;
    let ended = false;

    // Runs once per connection, on close or when we give up on a silent one.
    const end = why => {
      if (ended) return;
      ended = true;
      clearInterval(pinger);
      if (this.stopped) return;
      this.log.warn(`Events connection ${why}; reconnecting in ${Math.round(this.backoff / 1000)}s`);
      this.timer = setTimeout(() => this.start(), this.backoff);
      this.backoff = Math.min(this.backoff * 2, 60_000);
    };

    ws.addEventListener('open', () => {
      ws.send(JSON.stringify({ type: 'Authenticate', token: this.token }));
    });
    pinger = setInterval(() => {
      if (Date.now() - lastHeard > this.pingMs * 3) {
        end('went quiet');
        try { ws.close(); } catch { /* already gone */ }
        return;
      }
      try { ws.send(JSON.stringify({ type: 'Ping', data: Date.now() })); } catch { /* not open */ }
    }, this.pingMs);
    ws.addEventListener('message', ev => {
      if (ended) return;
      lastHeard = Date.now();
      let e;
      try { e = JSON.parse(typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString()); } catch { return; }
      this.#dispatch(e);
    });
    ws.addEventListener('close', () => end('closed'));
    ws.addEventListener('error', () => { /* close follows */ });
  }

  #dispatch(e) {
    if (e.type === 'Bulk') { for (const x of e.v ?? []) this.#dispatch(x); return; }
    if (e.type === 'Authenticated') { this.backoff = 1000; this.log.info('Connected to VOF events.'); }
    if (e.type === 'Error') this.log.warn(`Events connection error: ${JSON.stringify(e.error ?? e.data ?? e)}`);
    Promise.resolve().then(() => this.onEvent(e))
      .catch(err => this.log.error(`${e.type} event failed: ${err.stack ?? err.message}`));
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    this.ws?.close();
  }
}
