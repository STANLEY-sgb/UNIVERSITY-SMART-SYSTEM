import { BadRequestException, Body, Controller, Get, HttpCode, Post, Query, Req, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiBearerAuth, ApiCookieAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsOptional, IsString, MaxLength, MinLength, ValidateNested } from 'class-validator';
import { AuthUser, Authenticated, CurrentUser, Public } from '../../common/decorators';
import { ReaderAuthGuard, ReaderContext } from '../readers/reader-auth.guard';
import { AssistantService, ChatTurn } from './assistant.service';

class TurnDto {
  @ApiProperty({ enum: ['user', 'model'] }) @IsIn(['user', 'model']) role!: 'user' | 'model';
  @ApiProperty() @IsString() @MinLength(1) @MaxLength(2000) text!: string;
}
class ChatDto {
  @ApiProperty({ type: [TurnDto], description: 'The conversation so far, oldest first; the last turn is the new question. Nothing is stored on the server.' })
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => TurnDto) messages!: TurnDto[];
}
class ReaderChatDto extends ChatDto {
  @ApiPropertyOptional({ description: 'Name the operator typed, used only to greet them.' }) @IsOptional() @IsString() @MaxLength(60) operatorName?: string;
}
class ReaderIntroQuery {
  @IsOptional() @IsString() @MaxLength(60) operatorName?: string;
}

const checked = (messages: ChatTurn[]): ChatTurn[] => {
  if (messages[messages.length - 1]!.role !== 'user') throw new BadRequestException({ code: 'LAST_TURN_NOT_USER', message: 'The last message must be the question' });
  return messages.map((m) => ({ role: m.role, text: m.text.trim() })).filter((m) => m.text);
};

/** Model calls cost money and time: a person may ask about one question every 3 seconds. */
const CHAT_LIMIT = { default: { limit: 20, ttl: 60_000 } };

@ApiTags('assistant')
@Controller('assistant')
export class AssistantController {
  constructor(private readonly assistant: AssistantService) {}

  /** Greeting by name and suggested questions for the signed-in student or staff member. */
  @Authenticated() @ApiBearerAuth() @ApiCookieAuth()
  @Get('intro')
  intro(@CurrentUser() u: AuthUser) { return this.assistant.intro(this.assistant.asker(u)); }

  @Authenticated() @ApiBearerAuth() @ApiCookieAuth() @Throttle(CHAT_LIMIT)
  @Post('chat') @HttpCode(200)
  chat(@CurrentUser() u: AuthUser, @Body() dto: ChatDto) { return this.assistant.chat(this.assistant.asker(u), checked(dto.messages)); }

  /** Reader devices: authenticated by the device signature; the assistant sees only this reader, never student records. */
  @Public() @UseGuards(ReaderAuthGuard)
  @Get('reader/intro')
  readerIntro(@Req() req: { reader: ReaderContext }, @Query() q: ReaderIntroQuery) {
    return this.assistant.intro({ kind: 'reader', reader: req.reader, operatorName: q.operatorName?.trim() || undefined });
  }

  @Public() @UseGuards(ReaderAuthGuard) @Throttle({ reader: { limit: 20, ttl: 60_000 } })
  @Post('reader/chat') @HttpCode(200)
  readerChat(@Req() req: { reader: ReaderContext }, @Body() dto: ReaderChatDto) {
    return this.assistant.chat({ kind: 'reader', reader: req.reader, operatorName: dto.operatorName?.trim() || undefined }, checked(dto.messages));
  }
}
