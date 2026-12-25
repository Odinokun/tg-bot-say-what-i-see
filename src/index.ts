import { handleUpdate } from './conversation.ts';
import { refillPool } from './image-pool.ts';
import { checkInactiveUsers } from './inactivity.ts';
import { logError } from './log.ts';
import { type Services, sendDueImages } from './sending.ts';
import { type Update, WEBHOOK_PATH, connectTelegram, webhookSecret } from './telegram.ts';

function servicesFrom(env: Env): Services {
  return { db: env.DB, telegram: connectTelegram(env.BOT_TOKEN), pixabayKey: env.PIXABAY_KEY };
}

async function isFromTelegram(request: Request, env: Env): Promise<boolean> {
  const encoder = new TextEncoder();
  const given = encoder.encode(request.headers.get('x-telegram-bot-api-secret-token') ?? '');
  const expected = encoder.encode(await webhookSecret(env.BOT_TOKEN));
  return (
    given.byteLength === expected.byteLength && crypto.subtle.timingSafeEqual(given, expected)
  );
}

export default {
  async fetch(request, env) {
    if (request.method !== 'POST' || new URL(request.url).pathname !== WEBHOOK_PATH) {
      return new Response('Not found', { status: 404 });
    }
    if (!(await isFromTelegram(request, env))) return new Response('Forbidden', { status: 403 });

    try {
      await handleUpdate(servicesFrom(env), await request.json<Update>(), new Date());
    } catch (error) {
      // Telegram repeats an update that was not accepted, and the reply with it.
      logError('Could not handle an update', error);
    }
    return new Response('OK');
  },

  async scheduled(_controller, env) {
    const now = new Date();
    const services = servicesFrom(env);

    // A run has a limit on queries, so only the images are always on time.
    if ((await sendDueImages(services, now)) > 0) return;
    if ((await checkInactiveUsers(services, now)) > 0) return;
    await refillPool(env.DB, env.PIXABAY_KEY, now);
  },
} satisfies ExportedHandler<Env>;
