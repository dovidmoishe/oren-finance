import {
  BadGatewayException,
  BadRequestException,
  Controller,
  Injectable,
  Post,
  ServiceUnavailableException,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { toFile } from 'openai';
import { CurrentSession } from '../auth/current-session.decorator';
import type { AuthSession } from '../auth/auth-session';
import { SlidingWindowLimiter, tooManyRequests } from '../common/rate-limit';
import { InjectOpenAIClient, type OpenAIClient } from './openai.provider';
import { AGENT_MESSAGE_MAX_LENGTH } from './agent.controller';

@Injectable()
export class VoiceService {
  private readonly hourly = new SlidingWindowLimiter(30, 3600000);

  constructor(@InjectOpenAIClient() private readonly client: OpenAIClient) {}

  async transcribe(userId: string, audio?: Buffer) {
    if (
      !audio ||
      audio.length < 12 ||
      audio.toString('latin1', 4, 8) !== 'ftyp'
    ) {
      throw new BadRequestException('Expected an M4A recording');
    }
    if (!this.client)
      throw new ServiceUnavailableException('Voice unavailable');
    const wait = this.hourly.hit(userId);
    if (wait) throw tooManyRequests(wait);
    const file = await toFile(audio, 'voice.m4a', { type: 'audio/mp4' });
    const result = await this.client.audio.transcriptions
      .create(
        { model: 'gpt-transcribe', file },
        { timeout: 25000, maxRetries: 0 },
      )
      .catch(() => {
        throw new BadGatewayException('Transcription failed');
      });
    const text = result.text?.trim();
    if (!text || text.length > AGENT_MESSAGE_MAX_LENGTH) {
      throw new BadRequestException('Try a shorter, clearer recording');
    }
    return { text };
  }
}

@Controller('agent')
export class VoiceController {
  constructor(private readonly voice: VoiceService) {}

  @Post('transcribe')
  @UseInterceptors(
    FileInterceptor('audio', {
      limits: { fileSize: 1500000, files: 1, fields: 0, parts: 2 },
    }),
  )
  transcribe(
    @CurrentSession() session: AuthSession,
    @UploadedFile() file?: { buffer: Buffer },
  ) {
    return this.voice.transcribe(session.userId, file?.buffer);
  }
}
