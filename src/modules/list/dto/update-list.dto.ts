import { IsNotEmpty, IsString, ValidateIf } from 'class-validator';

export class UpdateListDto {
  @ValidateIf((_, value) => value !== undefined)
  @IsNotEmpty()
  @IsString()
  name?: string;
}
