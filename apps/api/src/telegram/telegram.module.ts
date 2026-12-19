import { Module } from '@nestjs/common';
import { AgentModule } from '../agent/agent.module';
import { AuthModule } from '../auth/auth.module';
import { McpModule } from '../mcp/mcp.module';
import { StrategiesModule } from '../strategies/strategies.module';
import { telegramCommandProviders } from './commands';
import { TelegramAgents } from './telegram-agents';
import { TelegramBot } from './telegram-bot.service';
import { TelegramChat } from './telegram-chat.service';
import { TelegramClient } from './telegram.client';
import { TelegramLinkController } from './telegram-link.controller';
import { TelegramLinkRepository } from './telegram-link.repository';
import { TelegramLinkService } from './telegram-link.service';
import { TelegramTrading } from './telegram-trading.service';
import { TelegramWebhookController } from './telegram-webhook.controller';

/**
 * Telegram: link a chat to an Oren account, then list, pause and resume
 * agents from it, and chat with Oren as in the app, trades included. Off (404, hidden in Settings) until the bot is configured.
 * TelegramClient is exported for delivering messages to linked chats.
 */
@Module({
  imports: [StrategiesModule, AgentModule, AuthModule, McpModule],
  controllers: [TelegramWebhookController, TelegramLinkController],
  providers: [
    TelegramLinkRepository,
    TelegramLinkService,
    TelegramClient,
    TelegramAgents,
    TelegramBot,
    TelegramChat,
    TelegramTrading,
    ...telegramCommandProviders,
  ],
  exports: [TelegramClient, TelegramLinkRepository],
})
export class TelegramModule {}
