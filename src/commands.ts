interface Command {
  command: string;
  button: string;
}

const USER_COMMANDS: Command[] = [
  { command: 'stats', button: '📊 My stats' },
  { command: 'times', button: '⏰ Picture times' },
  { command: 'timezone', button: '🌍 Time zone' },
  { command: 'delete', button: '🧹 Delete my data' },
];

const OWNER_COMMANDS: Command[] = [
  { command: 'admin', button: '👑 Admin' },
  { command: 'invite', button: '🎫 Invite a VIP' },
];

const ALL_COMMANDS = [...USER_COMMANDS, ...OWNER_COMMANDS];

const BUTTONS_IN_ROW = 2;

/**
 * The commands as buttons under the input field, to send along with a message.
 * They are not registered with setMyCommands: Telegram would add a second menu.
 */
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
