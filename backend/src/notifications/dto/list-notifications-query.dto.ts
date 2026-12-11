import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsInt, IsOptional, Max, Min } from 'class-validator';

export class ListNotificationsQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Číslo strany musí byť celé číslo.' })
  @Min(1, { message: 'Číslo strany musí byť aspoň 1.' })
  @Max(1000, { message: 'Číslo strany môže byť najviac 1000.' })
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Limit musí byť celé číslo.' })
  @Min(1, { message: 'Limit musí byť aspoň 1.' })
  @Max(100, { message: 'Limit môže byť najviac 100.' })
  limit?: number;

  @IsOptional()
  @Transform(({ value }) => {
    if (value === 'true' || value === true) {
      return true;
    }
    if (value === 'false' || value === false) {
      return false;
    }
    return value;
  })
  @IsBoolean({ message: 'Parameter unreadOnly musí byť pravdivostná hodnota.' })
  unreadOnly?: boolean;
}
