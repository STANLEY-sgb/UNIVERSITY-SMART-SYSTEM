import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module';
import { ReadersModule } from '../readers/readers.module';
import { AssistantController } from './assistant.controller';
import { AssistantService } from './assistant.service';
import { GeminiClient } from './gemini.client';

@Module({
  imports: [AccessModule, ReadersModule],
  controllers: [AssistantController],
  providers: [AssistantService, GeminiClient],
})
export class AssistantModule {}
