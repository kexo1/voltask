import { Matches, ValidateIf } from 'class-validator';

export class UpdateTeamAvatarColorDto {
  @ValidateIf((_object, value: unknown) => value !== null)
  @Matches(/^#[0-9a-f]{6}$/i, { message: 'Zadajte farbu vo formáte #RRGGBB.' })
  avatarColor!: string | null;
}
