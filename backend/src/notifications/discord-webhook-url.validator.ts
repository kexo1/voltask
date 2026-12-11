import {
  registerDecorator,
  type ValidationOptions,
} from 'class-validator';

const MAX_DISCORD_WEBHOOK_URL_LENGTH = 2048;

export function isValidDiscordWebhookUrl(value: unknown): value is string {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > MAX_DISCORD_WEBHOOK_URL_LENGTH
  ) {
    return false;
  }

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }

  if (
    url.protocol !== 'https:' ||
    !['discord.com', 'discordapp.com'].includes(url.hostname) ||
    url.username !== '' ||
    url.password !== '' ||
    (url.port !== '' && url.port !== '443') ||
    url.search !== '' ||
    url.hash !== ''
  ) {
    return false;
  }

  const pathSegments = url.pathname.split('/');
  return (
    pathSegments.length === 5 &&
    pathSegments[0] === '' &&
    pathSegments[1] === 'api' &&
    pathSegments[2] === 'webhooks' &&
    /^[0-9]+$/.test(pathSegments[3]) &&
    /^[A-Za-z0-9_-]+$/.test(pathSegments[4])
  );
}

export function IsDiscordWebhookUrl(
  validationOptions?: ValidationOptions,
): PropertyDecorator {
  return (object: object, propertyName: string | symbol) => {
    registerDecorator({
      name: 'isDiscordWebhookUrl',
      target: object.constructor,
      propertyName: String(propertyName),
      options: validationOptions,
      validator: {
        validate: isValidDiscordWebhookUrl,
      },
    });
  };
}
