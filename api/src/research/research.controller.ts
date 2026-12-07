import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { IsString } from 'class-validator';
import type { AuthSession } from '../auth/auth-session';
import { CurrentSession } from '../auth/current-session.decorator';
import { ResearchService } from './research.service';

class SavedNoteDto {
  /** Trimmed and length-checked by `requiredNote`. */
  @IsString({ message: 'note is required' })
  note!: string;
}

@Controller('research')
export class ResearchController {
  constructor(private readonly research: ResearchService) {}

  @Get('stocks/:assetId')
  getStock(
    @CurrentSession() session: AuthSession,
    @Param('assetId') assetId: string,
    @Query('walletAddress') walletAddress: string,
  ) {
    const identity = session.research(requiredWallet(walletAddress));
    return this.research.getStock(assetId, identity);
  }

  @Get('saved')
  list(
    @CurrentSession() session: AuthSession,
    @Query('walletAddress') walletAddress: string,
  ) {
    const identity = session.research(requiredWallet(walletAddress));
    return this.research.listSaved(identity.userId);
  }

  @Post('source-open/:assetId')
  async sourceOpen(
    @CurrentSession() session: AuthSession,
    @Param('assetId') assetId: string,
    @Query('walletAddress') walletAddress: string,
  ) {
    if (!/^[a-zA-Z0-9._-]{1,80}$/.test(assetId)) {
      throw new BadRequestException('Invalid assetId');
    }
    const identity = session.research(requiredWallet(walletAddress));
    await this.research.recordSourceOpen(identity.userId, assetId);
    return { recorded: true };
  }

  @Put('saved/:assetId')
  async save(
    @CurrentSession() session: AuthSession,
    @Param('assetId') assetId: string,
    @Query('walletAddress') walletAddress: string,
    @Body() body: SavedNoteDto,
  ) {
    const identity = session.research(requiredWallet(walletAddress));
    const note = requiredNote(body.note);
    const report = await this.research.getStock(assetId, identity);
    return this.research.save(report, identity.userId, note);
  }

  @Patch('saved/:assetId')
  async update(
    @CurrentSession() session: AuthSession,
    @Param('assetId') assetId: string,
    @Query('walletAddress') walletAddress: string,
    @Body() body: SavedNoteDto,
  ) {
    const identity = session.research(requiredWallet(walletAddress));
    const saved = await this.research.updateNote(
      identity.userId,
      assetId,
      requiredNote(body.note),
    );
    if (!saved) throw new BadRequestException('Saved thesis not found');
    return saved;
  }

  @Delete('saved/:assetId')
  async remove(
    @CurrentSession() session: AuthSession,
    @Param('assetId') assetId: string,
    @Query('walletAddress') walletAddress: string,
  ) {
    const identity = session.research(requiredWallet(walletAddress));
    await this.research.remove(identity.userId, assetId);
    return { removed: true };
  }
}

function requiredWallet(value: string | undefined): string {
  if (typeof value !== 'string' || !value.trim())
    throw new BadRequestException('walletAddress is required');
  return value.trim();
}

function requiredNote(value: string): string {
  const note = value.trim();
  if (!note || note.length > 2000)
    throw new BadRequestException('note must be 1–2000 characters');
  return note;
}
