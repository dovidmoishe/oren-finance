import type { Provider } from '@nestjs/common';
import { AgentsCommand } from './agents.command';
import { HelpCommand } from './help.command';
import { NewCommand } from './new.command';
import { PauseCommand } from './pause.command';
import { ResumeCommand } from './resume.command';
import { StartCommand } from './start.command';
import { TELEGRAM_COMMANDS, type TelegramCommand } from './telegram-command';
import { UnlinkCommand } from './unlink.command';

/** Every bot command, in /help order. Adding one is one file and one line here. */
const COMMAND_TYPES = [
  AgentsCommand,
  PauseCommand,
  ResumeCommand,
  NewCommand,
  UnlinkCommand,
  HelpCommand,
  StartCommand,
];

export const telegramCommandProviders: Provider[] = [
  ...COMMAND_TYPES,
  {
    provide: TELEGRAM_COMMANDS,
    inject: [...COMMAND_TYPES],
    useFactory: (...commands: TelegramCommand[]): readonly TelegramCommand[] =>
      commands,
  },
];
