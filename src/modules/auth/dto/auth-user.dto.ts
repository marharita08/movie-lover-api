import { UserDto } from 'src/modules/user/dto';

export type AuthUserDto = UserDto & {
  sessionId: string;
};
