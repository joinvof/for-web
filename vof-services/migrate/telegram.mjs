// A small Telegram Bot API client. No dependencies (Node 22 fetch).

export class TgError extends Error {
  constructor(method, body) {
    super(`Telegram ${method}: ${body?.description ?? 'request failed'}`);
    this.name = 'TgError';
    this.code = body?.error_code ?? 0;
    this.description = body?.description ?? '';
  }
}

const sleepMs = ms => new Promise(r => setTimeout(r, ms));

export class Telegram {
  constructor({ token, fetchImpl = globalThis.fetch, sleep = sleepMs, log = console, apiBase = 'https://api.telegram.org' }) {
    Object.assign(this, { token, fetchImpl, sleep, log, apiBase });
  }

  async call(method, params = {}, { timeoutMs = 30_000 } = {}) {
    if (!this.token) throw new TgError(method, { description: 'No Telegram bot token (TG_BOT_TOKEN).' });
    for (let attempt = 1; ; attempt++) {
      let body;
      try {
        const res = await this.fetchImpl(`${this.apiBase}/bot${this.token}/${method}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(params),
          signal: AbortSignal.timeout(timeoutMs),
        });
        body = await res.json().catch(() => ({ ok: false, error_code: res.status, description: `HTTP ${res.status}` }));
      } catch (e) {
        if (attempt < 4) { await this.sleep(1000 * attempt * attempt); continue; }
        throw new TgError(method, { description: `can't reach Telegram (${e.message})` });
      }
      if (body.ok) return body.result;
      // Flood control: Telegram says how long to wait.
      const wait = body.parameters?.retry_after;
      if (body.error_code === 429 && wait && attempt < 6) { await this.sleep((wait + 1) * 1000); continue; }
      if (body.error_code >= 500 && attempt < 4) { await this.sleep(2000 * attempt); continue; }
      throw new TgError(method, body);
    }
  }

  getMe() { return this.call('getMe'); }

  getUpdates(offset, timeout = 50) {
    return this.call('getUpdates', { offset, timeout, allowed_updates: ['message', 'my_chat_member'] },
      { timeoutMs: (timeout + 15) * 1000 });
  }

  /** opts.buttons: [[{text, url}]] -> inline keyboard */
  sendMessage(chatId, text, { buttons, ...opts } = {}) {
    return this.call('sendMessage', {
      chat_id: chatId, text, parse_mode: 'HTML', link_preview_options: { is_disabled: true },
      ...(buttons ? { reply_markup: { inline_keyboard: buttons } } : {}), ...opts,
    });
  }

  editMessageText(chatId, messageId, text, { buttons } = {}) {
    return this.call('editMessageText', {
      chat_id: chatId, message_id: messageId, text, parse_mode: 'HTML', link_preview_options: { is_disabled: true },
      ...(buttons ? { reply_markup: { inline_keyboard: buttons } } : {}),
    });
  }

  deleteMessage(chatId, messageId) { return this.call('deleteMessage', { chat_id: chatId, message_id: messageId }); }
  pinChatMessage(chatId, messageId) { return this.call('pinChatMessage', { chat_id: chatId, message_id: messageId, disable_notification: true }); }
  getChat(chatId) { return this.call('getChat', { chat_id: chatId }); }
  getChatMember(chatId, userId) { return this.call('getChatMember', { chat_id: chatId, user_id: Number(userId) }); }
  getChatMemberCount(chatId) { return this.call('getChatMemberCount', { chat_id: chatId }); }
  getChatAdministrators(chatId) { return this.call('getChatAdministrators', { chat_id: chatId }); }
}

/** Escape text for Telegram's HTML parse mode. */
export function esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** "First Last" of a Telegram user. */
export function fullName(u) {
  return [u?.first_name, u?.last_name].filter(Boolean).join(' ').trim();
}

/** Is a getChatMember result someone currently in the group? */
export function inGroup(m) {
  if (!m) return false;
  if (['creator', 'administrator', 'member'].includes(m.status)) return true;
  return m.status === 'restricted' && m.is_member === true;
}

export function isTgStaff(m) {
  return m?.status === 'creator' || m?.status === 'administrator';
}
