import { IsString, ValidateIf } from 'class-validator';
import { IsDiscordWebhookUrl } from '../../notifications/discord-webhook-url.validator';

export class UpdateProjectWebhookDto {
  @ValidateIf((_object, value: unknown) => value !== null)
  @IsString()
  @IsDiscordWebhookUrl({
    message: 'Zadajte platnú HTTPS URL Discord webhooku.',
  })
  discordWebhookUrl!: string | null;
}
