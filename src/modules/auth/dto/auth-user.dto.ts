import { IsNotEmpty, IsString } from 'class-validator';

import { UserDto } from 'src/modules/user/dto';

export class AuthUserDto extends UserDto {
  /** Id of the session the access token belongs to. */
  @IsString()
  @IsNotEmpty()
  sessionId: string;
}
