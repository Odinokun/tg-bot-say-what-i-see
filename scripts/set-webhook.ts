// Tells Telegram where the bot lives.
// Usage: node --env-file=.env scripts/set-webhook.ts https://<worker>.workers.dev

import { WEBHOOK_PATH, connectTelegram, webhookSecret } from '../src/telegram.ts';

const token = process.env.BOT_TOKEN;
const address = process.argv[2];
if (!token || !address?.startsWith('https://')) {
  throw new Error('Set BOT_TOKEN in .env and pass the https:// address of the Worker');
}

const telegram = connectTelegram(token);
const url = new URL(WEBHOOK_PATH, address).href;

await telegram('setWebhook', {
  url,
  secret_token: await webhookSecret(token),
  allowed_updates: ['message', 'callback_query'],
});

console.log(`Telegram now sends updates to ${url}`);
