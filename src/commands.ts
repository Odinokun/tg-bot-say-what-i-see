import type { Telegram } from './telegram.ts';

interface Command {
  command: string;
  description: string;
  button: string;
}

const USER_COMMANDS: Command[] = [
  { command: 'stats', description: 'See your streak and totals', button: '📊 My stats' },
  { command: 'times', description: 'Choose when pictures come', button: '⏰ Picture times' },
  { command: 'timezone', description: 'Change your time zone', button: '🌍 Time zone' },
  { command: 'delete', description: 'Delete all your data', button: '🧹 Delete my data' },
];

const OWNER_COMMANDS: Command[] = [
  { command: 'admin', description: 'See how many people use the bot', button: '👑 Admin' },
  { command: 'invite', description: 'Get a link for a VIP user', button: '🎫 Invite a VIP' },
];

const ALL_COMMANDS = [...USER_COMMANDS, ...OWNER_COMMANDS];

const BUTTONS_IN_ROW = 2;

/** Fills the menu that everyone sees. */
export async function showCommands(telegram: Telegram): Promise<void> {
  await telegram('setMyCommands', { commands: USER_COMMANDS.map(menuItem) });
}

/** Adds the commands of the owner to the menu in their own chat. */
export async function showOwnerCommands(telegram: Telegram, ownerId: number): Promise<void> {
  await telegram('setMyCommands', {
    commands: ALL_COMMANDS.map(menuItem),
    scope: { type: 'chat', chat_id: ownerId },
  });
}

/** The same commands as buttons under the input field, to send along with a message. */
export function buttonMenu(isOwner: boolean): object {
  const buttons = (isOwner ? ALL_COMMANDS : USER_COMMANDS).map(({ button }) => ({ text: button }));

  const keyboard: { text: string }[][] = [];
  for (let first = 0; first < buttons.length; first += BUTTONS_IN_ROW) {
    keyboard.push(buttons.slice(first, first + BUTTONS_IN_ROW));
  }
  return { keyboard, resize_keyboard: true };
}

/** A pressed button arrives as an ordinary message with the text of the button. */
export function commandBehind(text: string): string | undefined {
  return ALL_COMMANDS.find(({ button }) => button === text)?.command;
}

function menuItem({ command, description }: Command) {
  return { command, description };
}
