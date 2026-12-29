import { Body, Controller, Get, Header, HttpCode, Param, Post, Put } from '@nestjs/common';
import { IsInt, IsObject, Max, Min } from 'class-validator';
import { PromptStore } from './prompt-store';
import { PublisherPolicies } from './publisher-policies';

class PromptRevision {
  @IsInt() @Min(0) @Max(2_147_483_646) version!: number;
}

class UpdatePrompt extends PromptRevision {
  @IsObject() sections!: Record<string, string>;
}

@Controller('news/admin-reference')
export class NewsAdminController {
  constructor(private readonly prompts: PromptStore, private readonly policies: PublisherPolicies) {}

  @Get('prompts')
  @Header('Cache-Control', 'no-store')
  listPrompts() { return this.prompts.list(); }

  @Put('prompts/:id')
  savePrompt(@Param('id') id: string, @Body() body: UpdatePrompt) {
    return this.prompts.save(id, body.version, body.sections);
  }

  @Post('prompts/:id/reset')
  @HttpCode(200)
  resetPrompt(@Param('id') id: string, @Body() body: PromptRevision) {
    return this.prompts.reset(id, body.version);
  }

  @Get('policies')
  @Header('Cache-Control', 'no-store')
  sharedPolicies() { return this.policies.shared(); }

  @Get('publishers')
  @Header('Cache-Control', 'no-store')
  publisherDirectory() { return this.policies.directory(); }

  @Get('publishers/:id')
  @Header('Cache-Control', 'no-store')
  publisher(@Param('id') id: string) { return this.policies.publisher(id); }
}
