// Server-sent events over fetch(), so the session token travels in the Authorization header and never in a URL
// (EventSource can't send headers, and URLs end up in access logs). Shared by the Naval, Arcade and Fishing
// browser clients. Reconnects after a dropped stream; stops for good once the server refuses the session.

/** Incremental text/event-stream parser (WHATWG SSE subset: event, data, comments; id/retry ignored). */
export class SseParser {
  constructor(onEvent) { this.onEvent = onEvent; this.buffer = ''; this.event = ''; this.data = []; }
  push(text) {
    this.buffer += text;
    let match;
    while ((match = /\r\n|\r(?!$)|\n/.exec(this.buffer))) {
      const line = this.buffer.slice(0, match.index); this.buffer = this.buffer.slice(match.index + match[0].length);
      this.line(line);
    }
  }
  line(line) {
    if (line === '') {
      if (this.data.length) this.onEvent(this.event || 'message', this.data.join('\n'));
      this.event = ''; this.data = []; return;
    }
    if (line.startsWith(':')) return;
    const colon = line.indexOf(':'), field = colon < 0 ? line : line.slice(0, colon);
    let value = colon < 0 ? '' : line.slice(colon + 1); if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'event') this.event = value; else if (field === 'data') this.data.push(value);
  }
}

/**
 * Opens an SSE stream with `Authorization: Bearer <token>`.
 * onEvent(name, data), onConnection(bool), onRefused(status) for 401/403/404 (no more retries).
 */
export function openEventStream(url, { token, headers = {}, credentials = 'omit', onEvent = () => {}, onConnection = () => {}, onRefused = () => {}, retryMs = 1000, maxRetryMs = 10000, staleTimeoutMs = 250, idleTimeoutMs = 1000, fetchImpl = globalThis.fetch } = {}) {
  let closed = false, controller = null, reader = null, timer = null, staleTimer = null, idleTimer = null, delay = retryMs;
  const clearActivity = () => { clearTimeout(staleTimer); clearTimeout(idleTimer); };
  const watchActivity = () => {
    clearActivity();
    staleTimer = setTimeout(() => { if (!closed) onConnection(false); }, staleTimeoutMs);
    idleTimer = setTimeout(() => { controller?.abort(); void reader?.cancel().catch(() => {}); }, idleTimeoutMs);
  };
  const retry = () => { if (closed) return; onConnection(false); timer = setTimeout(run, delay); delay = Math.min(delay * 2, maxRetryMs); };
  async function run() {
    timer = null; if (closed) return;
    controller = new AbortController();
    watchActivity();
    try {
      const response = await fetchImpl(url, { method: 'GET', credentials, redirect: 'error', cache: 'no-store', signal: controller.signal, headers: { ...headers, Accept: 'text/event-stream', Authorization: 'Bearer ' + token } });
      if (closed) { await response.body?.cancel().catch(() => {}); return; }
      if ([401, 403, 404].includes(response.status)) { await response.body?.cancel().catch(() => {}); closed = true; onConnection(false); onRefused(response.status); return; }
      if (!response.ok || !response.body) { await response.body?.cancel().catch(() => {}); return retry(); }
      reader = response.body.getReader();
      const decoder = new TextDecoder(), parser = new SseParser((name, data) => {
        if (closed) return;
        const assembled = onEvent(name, data);
        if ((['snapshot','snapshot-keyframe','snapshot-delta'].includes(name) || (name === 'snapshot-fragment' && assembled === true)) && !closed) { delay = retryMs; watchActivity(); onConnection(true); }
      });
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        parser.push(decoder.decode(value, { stream: true }));
      }
    } catch {
      // A failed decoder or read must release the old socket before a fresh keyframe stream.
    } finally {
      clearActivity();
      await reader?.cancel().catch(() => {}); reader?.releaseLock(); reader = null;
    }
    if (!closed) retry();
  }
  run();
  return { close() { closed = true; clearTimeout(timer); clearActivity(); controller?.abort(); void reader?.cancel().catch(() => {}); } };
}
