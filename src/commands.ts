import type { Telegram } from './telegram.ts';

const USER_COMMANDS = [
  { command: 'stats', description: 'See your streak and totals' },
  { command: 'times', description: 'Choose when pictures come' },
  { command: 'timezone', description: 'Change your time zone' },
  { command: 'delete', description: 'Delete all your data' },
];

const OWNER_COMMANDS = [
  { command: 'admin', description: 'See how many people use the bot' },
  { command: 'invite', description: 'Get a link for a VIP user' },
];

/** Fills the menu that everyone sees. */
export async function showCommands(telegram: Telegram): Promise<void> {
  await telegram('setMyCommands', { commands: USER_COMMANDS });
}

/** Adds the commands of the owner to the menu in their own chat. */
export async function showOwnerCommands(telegram: Telegram, ownerId: number): Promise<void> {
  await telegram('setMyCommands', {
    commands: [...USER_COMMANDS, ...OWNER_COMMANDS],
    scope: { type: 'chat', chat_id: ownerId },
  });
}
