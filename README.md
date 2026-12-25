<img src="assets/icon.svg" alt="Bot icon: half a brain and a sound wave" width="120">

# Say What I See

A Telegram bot for practising spoken English. It sends you random images at the times you choose, and you describe each one out loud in a video or voice message.

Bot: [@SayWhatISeeBot](https://t.me/SayWhatISeeBot) (in development, not live yet)

## How it works

1. Choose your time zone and the times of day when you want an image.
2. When an image arrives, record a video message or a voice message describing it. The first recording has to be at least 30 seconds long.
3. Answer at least one image a day to keep your streak.

The bot does not correct your speech. It gives you something to talk about and keeps count of your days, answers and minutes.

## Rules of the streak

- A day ends at 03:00 local time, so an answer before bed still counts for the same day.
- Every 7 days of a streak earn one freeze, up to 5 in reserve. A freeze covers one missed day.

## Stack

TypeScript on Cloudflare Workers with a D1 database. Images come from [Pixabay](https://pixabay.com/).

## License

[MIT](LICENSE)
