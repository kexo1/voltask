import { Transform } from 'class-transformer';
import { IsEmail, MaxLength } from 'class-validator';

export class CreateTeamInvitationDto {
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail({}, { message: 'Zadajte platnú e-mailovú adresu.' })
  @MaxLength(254, {
    message: 'E-mailová adresa môže mať najviac 254 znakov.',
  })
  email!: string;
}
