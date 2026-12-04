import { IsString, ValidateIf } from 'class-validator';
import { IsDiscordWebhookUrl } from '../../notifications/discord-webhook-url.validator';

export class UpdateProjectWebhookDto {
  @ValidateIf((_object, value: unknown) => value !== null)
  @IsString()
  @IsDiscordWebhookUrl({
    message:
      'discordWebhookUrl must be a valid HTTPS Discord webhook URL',
  })
  discordWebhookUrl!: string | null;
}
