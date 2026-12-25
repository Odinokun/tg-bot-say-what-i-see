<img src="assets/icon.svg" alt="Bot icon: half a brain and a sound wave" width="120">

# Say What I See

A Telegram bot for practising spoken English. It sends you random images at the times you choose, and you describe each one out loud in a video or voice message.

Bot: [@SayWhatISeeBot](https://t.me/SayWhatISeeBot) (in development)

## How it works

1. Tell the bot what time it is where you are, so it knows your time zone, and choose the times of day when you want an image. Both `19:45` and `7:45 PM` work.
2. When an image arrives, record a video message or a voice message describing it. The first recording has to be at least 30 seconds long.
3. If you have nothing to say about an image, press "Another image" under it before you answer. Each image can be swapped up to 3 times.
4. Record more about the same image if you like: everything before the next image is one answer. Telegram stops a video message after a minute, so a longer answer takes several.
5. Answer at least one image a day to keep your streak. `/stats` shows the streak and the totals.

Once you have a schedule, a menu of buttons appears under the input field. If it goes missing, send `/start`.

The bot does not correct your speech. It gives you something to talk about and keeps count of your days, answers and minutes.

## Rules of the streak

- A day ends at 03:00 local time, so an answer before bed still counts for the same day.
- Every 7 days of a streak earn one freeze, up to 5 in reserve. A freeze covers one missed day.

## Places

The bot runs within the free plan of Cloudflare, so the number of users is limited: 50 regular places, open to anyone, and 50 VIP places for those who have an invite link from the owner. Each link works once.

A regular place is freed after 30 days without a message or a pressed button, and the data of its user is deleted. The bot warns 7 days and 1 day before that. VIP places are kept.

## What the bot stores

- Your Telegram ID, time zone and clock format, and the times you chose.
- When you joined, when you last used the bot and whether you have a VIP place.
- Which images you have received, when, and how many times you swapped them.
- For each recording that counts: its length, its day and the ID of the file in Telegram. The bot does not download or listen to the recordings, they stay in Telegram.

It does not save your name, username or the text of your messages. The bot reports only totals to the owner, such as how many places are taken.

`/delete` erases all of this at once, after you confirm it, and frees your place. Cloudflare keeps [backups of the database](https://developers.cloudflare.com/d1/reference/time-travel/) for 7 days, so the data disappears from them a week later. The bot does not delete the messages in the chat. You can clear them in Telegram.

## Stack

TypeScript on Cloudflare Workers with a D1 database. Images come from [Pixabay](https://pixabay.com/). There is no bot framework: the Worker calls the Telegram Bot API directly.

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

5. Send `/start` to the bot, then make yourself the owner:

   ```sh
   npx wrangler d1 execute say-what-i-see --remote --command "UPDATE users SET is_owner = 1 WHERE id = <your Telegram ID>"
   ```

6. Choose your times, or send `/start` again if you already have. Your menu has two more buttons, and the bot answers them only to you: `/admin` shows how many people use the bot, `/invite` creates a link for a VIP user.

The bot adds a few images to its pool every minute, so the first ones appear shortly after the deploy.

## License

[MIT](LICENSE)
