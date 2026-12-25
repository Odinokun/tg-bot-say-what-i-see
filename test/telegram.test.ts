import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';

import { TelegramError, connectTelegram, escapeHtml, webhookSecret } from '../src/telegram.ts';

const TOKEN = '1:secret-token';

describe('connectTelegram', () => {
  afterEach(() => mock.restoreAll());

  it('returns the result of a method', async () => {
    const fetchStub = mock.method(globalThis, 'fetch', async () =>
      Response.json({ ok: true, result: { message_id: 5 } }),
    );

    const message = await connectTelegram(TOKEN)('sendMessage', { chat_id: 1, text: 'Hi' });

    assert.deepEqual(message, { message_id: 5 });
    const [url, options] = fetchStub.mock.calls[0]?.arguments as unknown as [string, RequestInit];
    assert.equal(url, `https://api.telegram.org/bot${TOKEN}/sendMessage`);
    assert.deepEqual(JSON.parse(String(options.body)), { chat_id: 1, text: 'Hi' });
  });

  it('reports a refusal without the token', async () => {
    mock.method(globalThis, 'fetch', async () =>
      Response.json(
        { ok: false, error_code: 403, description: 'Forbidden: bot was blocked by the user' },
        { status: 403 },
      ),
    );

    await assert.rejects(connectTelegram(TOKEN)('sendMessage', {}), (error: unknown) => {
      assert.ok(error instanceof TelegramError);
      assert.ok(error.isUserGone);
      assert.match(error.message, /blocked by the user/);
      assert.doesNotMatch(error.message, /secret-token/);
      return true;
    });
  });
});

describe('webhookSecret', () => {
  it('fits the format of Telegram and does not show the token', async () => {
    const secret = await webhookSecret(TOKEN);

    assert.match(secret, /^[\w-]{1,256}$/);
    assert.doesNotMatch(secret, /secret-token/);
    assert.notEqual(secret, await webhookSecret('2:another-token'));
  });
});

describe('escapeHtml', () => {
  it('keeps text from turning into markup', () => {
    assert.equal(escapeHtml('<b>"A" & B</b>'), '&lt;b&gt;&quot;A&quot; &amp; B&lt;/b&gt;');
  });
});
