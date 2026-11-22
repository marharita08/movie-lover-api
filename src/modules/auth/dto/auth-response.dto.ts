import { Language } from 'src/entities';

export class MessageResponseDto {
  /** Human-readable result in the user's language. */
  message: string;
}

export class AccessTokenResponseDto {
  /** JWT for the `Authorization: Bearer` header; the refresh token is set as an HTTP-only cookie. */
  accessToken: string;
}

export class LoginResponseDto extends AccessTokenResponseDto {
  /** Interface language saved for the user. */
  language: Language;
}

export class ResetPasswordTokenResponseDto {
  /** One-time token to pass to `POST /auth/reset-password`. */
  token: string;
}
