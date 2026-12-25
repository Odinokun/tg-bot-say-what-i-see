const TIMEOUT = 15_000;

/** Where the bot receives updates. */
export const WEBHOOK_PATH = '/telegram';

/** Calls a method of the Bot API and returns its result. */
export type Telegram = <Result>(method: string, parameters: object) => Promise<Result>;

export class TelegramError extends Error {
  readonly code: number;

  constructor(method: string, code: number, description: string) {
    super(`${method} failed: ${code} ${description}`);
    this.code = code;
  }

  /** The user has blocked the bot or deleted their account. */
  get isUserGone(): boolean {
    return this.code === 403;
  }
}

export interface Update {
  message?: Message;
  callback_query?: CallbackQuery;
}

export interface Message {
  message_id: number;
  chat: { id: number; type: string };
  text?: string;
  /** The same photo in several sizes. */
  photo?: { file_id: string }[];
  video_note?: RecordedFile;
  voice?: RecordedFile;
}

interface RecordedFile {
  file_id: string;
  /** In seconds. */
  duration: number;
}

export interface CallbackQuery {
  id: string;
  from: { id: number };
  /** The message with the button. */
  message?: { message_id: number };
  data?: string;
}

interface ApiResponse<Result> {
  ok: boolean;
  result: Result;
  error_code: number;
  description: string;
}

export function connectTelegram(token: string): Telegram {
  return async <Result>(method: string, parameters: object) => {
    const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(parameters),
      signal: AbortSignal.timeout(TIMEOUT),
    });

    const answer = (await response.json()) as ApiResponse<Result>;
    if (!answer.ok) throw new TelegramError(method, answer.error_code, answer.description);
    return answer.result;
  };
}

export function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

/**
 * The secret Telegram sends with every update. It is derived from the token,
 * so there is one key less to keep.
 */
export async function webhookSecret(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`webhook:${token}`));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
