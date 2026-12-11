import { Injectable, Logger } from '@nestjs/common';
import { isValidDiscordWebhookUrl } from './discord-webhook-url.validator';

export interface DiscordEmbed {
  title?: string;
  description?: string;
  color?: number;
  fields?: Array<{
    name: string;
    value: string;
    inline?: boolean;
  }>;
}

@Injectable()
export class DiscordService {
  private readonly logger = new Logger(DiscordService.name);

  async sendToWebhook(url: string, embed: DiscordEmbed): Promise<void> {
    await this.sendToWebhookWithResult(url, embed);
  }

  async sendToWebhookWithResult(
    url: string,
    embed: DiscordEmbed,
    waitForConfirmation = false,
  ): Promise<boolean> {
    if (!isValidDiscordWebhookUrl(url)) {
      this.logger.warn('Discord webhook URL was rejected by validation');
      return false;
    }

    try {
      const endpoint = new URL(url);
      if (waitForConfirmation) endpoint.searchParams.set('wait', 'true');
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ embeds: [embed] }),
        redirect: 'manual',
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) {
        this.logger.error(
          `Discord webhook returned status ${response.status}`,
        );
        return false;
      }

      await response.body?.cancel();
      return true;
    } catch {
      this.logger.error('Discord webhook request failed');
      return false;
    }
  }
}
