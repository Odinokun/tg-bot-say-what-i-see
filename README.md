<img src="assets/icon.svg" alt="Bot icon: half a brain and a sound wave" width="120">

# Say What I See

A Telegram bot for practising spoken English. It sends you random images at the times you choose, and you describe each one out loud in a video or voice message.

Bot: [@SayWhatISeeBot](https://t.me/SayWhatISeeBot) (in development, not live yet)

## How it works

1. Tell the bot what time it is where you are, so it knows your time zone, and choose the times of day when you want an image. Both `19:45` and `7:45 PM` work.
2. When an image arrives, record a video message or a voice message describing it. The first recording has to be at least 30 seconds long.
3. Answer at least one image a day to keep your streak.

The bot does not correct your speech. It gives you something to talk about and keeps count of your days, answers and minutes.

## Rules of the streak

- A day ends at 03:00 local time, so an answer before bed still counts for the same day.
- Every 7 days of a streak earn one freeze, up to 5 in reserve. A freeze covers one missed day.

## Stack

TypeScript on Cloudflare Workers with a D1 database. Images come from [Pixabay](https://pixabay.com/).

There is no bot framework: the Worker calls the Telegram Bot API directly. It runs within the free plan of Cloudflare, which is why the number of users is limited to 50.

## Development

Needs Node.js 24 or newer.

```sh
npm install
npm test
npm run typecheck
```

## Run your own copy

1. Create a bot with [@BotFather](https://t.me/BotFather) and get a [Pixabay API key](https://pixabay.com/api/docs/).
2. Copy `.env.example` to `.env` and fill it in.
3. Create a database and put its ID into `wrangler.jsonc`:

   ```sh
   npx wrangler d1 create say-what-i-see
   ```

4. Create the tables, deploy the Worker and tell Telegram its address:

   ```sh
   npx wrangler d1 migrations apply say-what-i-see --remote
   npx wrangler deploy --secrets-file .env
   node --env-file=.env scripts/set-webhook.ts https://say-what-i-see-bot.<subdomain>.workers.dev
   ```

5. Send `/start` to the bot, then keep your own place outside the limit of users:

   ```sh
   npx wrangler d1 execute say-what-i-see --remote --command "UPDATE users SET is_owner = 1 WHERE id = <your Telegram ID>"
   ```

The bot adds a few images to its pool every minute, so the first ones appear shortly after the deploy.

## License

[MIT](LICENSE)
