import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Ip,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { CookieOptions, Request, Response } from 'express';

import {
  AUTH_THROTTLE,
  OTP_SEND_THROTTLE,
  OTP_VERIFY_THROTTLE,
} from 'src/const/throttle-limits';
import {
  ACCESS_TOKEN_AUTH,
  REFRESH_TOKEN_AUTH,
} from 'src/swagger/setup-swagger';
import { TraceCalls } from 'src/tracing/trace-calls.decorator';

import { UserDto } from '../user/dto';

import { REFRESH_TOKEN_COOKIE } from './const';
import { GetUser, Public } from './decorators';
import type { AuthUserDto } from './dto';
import {
  AccessTokenResponseDto,
  ChangePasswordDto,
  ForgotPasswordDto,
  GoogleLoginDto,
  LoginDto,
  LoginResponseDto,
  MessageResponseDto,
  ResetPasswordDto,
  ResetPasswordTokenResponseDto,
  SendOtpDto,
  SignUpDto,
  UpdateUserDto,
  VerifyEmailDto,
  VerifyResetPasswordOtpDto,
} from './dto';
import { AuthService } from './services';

const COOKIE_EXPIRE_TIME = 15 * 24 * 60 * 60 * 1000; // 15 days
const COOKIE_OPTIONS: CookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: 'none',
  maxAge: COOKIE_EXPIRE_TIME,
};

@ApiTags('auth')
@Controller('auth')
@TraceCalls()
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  /** Registers a user with email and password and emails a verification code. */
  @Post('signup')
  @Public()
  @Throttle(AUTH_THROTTLE)
  async signup(@Body() signupDto: SignUpDto): Promise<MessageResponseDto> {
    return this.authService.signUp(signupDto);
  }

  /** Logs in with email and password and sets the refresh token cookie. */
  @Post('login')
  @Public()
  @Throttle(AUTH_THROTTLE)
  async login(
    @Body() loginDto: LoginDto,
    @Headers('user-agent') userAgent: string,
    @Ip() ip: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<LoginResponseDto> {
    const { refreshToken, ...rest } = await this.authService.login(
      loginDto,
      ip,
      userAgent,
    );

    response.cookie(REFRESH_TOKEN_COOKIE, refreshToken, COOKIE_OPTIONS);

    return rest;
  }

  /** Confirms the email with the emailed code, logs in and sets the refresh token cookie. */
  @Post('verify-email')
  @Public()
  @Throttle(OTP_VERIFY_THROTTLE)
  async verifyEmail(
    @Body() verifyEmailDto: VerifyEmailDto,
    @Headers('user-agent') userAgent: string,
    @Ip() ip: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AccessTokenResponseDto> {
    const { accessToken, refreshToken } =
      await this.authService.verifyEmailAndLogin(verifyEmailDto, ip, userAgent);

    response.cookie(REFRESH_TOKEN_COOKIE, refreshToken, COOKIE_OPTIONS);

    return { accessToken };
  }

  /** Deletes the session of the refresh token cookie and clears the cookie. */
  @ApiCookieAuth(REFRESH_TOKEN_AUTH)
  @Delete('logout')
  @Public()
  public async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.authService.logout((req.cookies.refreshToken as string) || '');

    res.cookie(REFRESH_TOKEN_COOKIE, '', {
      ...COOKIE_OPTIONS,
      maxAge: 0,
    });
  }

  /** Issues a new token pair for the refresh token cookie and rotates the cookie. */
  @ApiCookieAuth(REFRESH_TOKEN_AUTH)
  @Get('refresh')
  @Public()
  public async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AccessTokenResponseDto> {
    const refreshTokenFromCookie = req.cookies.refreshToken || '';
    const { accessToken, refreshToken } = await this.authService.refresh(
      refreshTokenFromCookie as string,
    );

    res.cookie(REFRESH_TOKEN_COOKIE, refreshToken, COOKIE_OPTIONS);

    return { accessToken };
  }

  /** Returns the current user. */
  @ApiBearerAuth(ACCESS_TOKEN_AUTH)
  @Get('user')
  public async getUser(@GetUser('id') userId: string): Promise<UserDto> {
    return this.authService.getUser(userId);
  }

  /** Emails a new one-time code for the given purpose. */
  @Public()
  @Post('send-otp')
  @Throttle(OTP_SEND_THROTTLE)
  public async sendOtp(
    @Body() sendOtpDto: SendOtpDto,
  ): Promise<MessageResponseDto> {
    return this.authService.sendOtp(sendOtpDto);
  }

  /** Updates the current user's profile fields. */
  @ApiBearerAuth(ACCESS_TOKEN_AUTH)
  @Patch('user')
  public async updateUser(
    @Body() updateUserDto: UpdateUserDto,
    @GetUser('id') id: string,
  ): Promise<UserDto> {
    return this.authService.updateUser(id, updateUserDto);
  }

  /** Deletes the current user; the id must match the authenticated user. */
  @ApiBearerAuth(ACCESS_TOKEN_AUTH)
  @Delete('user/:id')
  public async deleteUser(
    @Param('id', ParseUUIDPipe) id: string,
    @GetUser('id') currentUserId: string,
  ): Promise<void> {
    return this.authService.deleteUser(id, currentUserId);
  }

  /** Emails a password reset code if the email is registered. */
  @Post('forgot-password')
  @Public()
  @Throttle(OTP_SEND_THROTTLE)
  public async forgotPassword(
    @Body() forgotPasswordDto: ForgotPasswordDto,
  ): Promise<MessageResponseDto> {
    return this.authService.forgotPassword(forgotPasswordDto);
  }

  /** Exchanges the emailed reset code for a one-time reset token. */
  @Post('verify-reset-password')
  @Public()
  @Throttle(OTP_VERIFY_THROTTLE)
  public async verifyResetPasswordOtp(
    @Body() verifyResetPasswordOtpDto: VerifyResetPasswordOtpDto,
  ): Promise<ResetPasswordTokenResponseDto> {
    return this.authService.verifyResetPasswordOtp(verifyResetPasswordOtpDto);
  }

  /** Sets a new password with a reset token and ends all sessions of the user. */
  @Public()
  @Post('reset-password')
  @Throttle(OTP_VERIFY_THROTTLE)
  public async resetPassword(
    @Body() resetPasswordDto: ResetPasswordDto,
  ): Promise<void> {
    return this.authService.resetPassword(resetPasswordDto);
  }

  /** Sets a new password and ends the user's other sessions. */
  @ApiBearerAuth(ACCESS_TOKEN_AUTH)
  @Post('change-password')
  public async changePassword(
    @Body() changePasswordDto: ChangePasswordDto,
    @GetUser() user: AuthUserDto,
  ): Promise<void> {
    return this.authService.changePassword(user, changePasswordDto);
  }

  /** Logs in with a Google authorization code and sets the refresh token cookie. */
  @Post('google')
  @Public()
  @Throttle(AUTH_THROTTLE)
  async googleLogin(
    @Body() dto: GoogleLoginDto,
    @Headers('user-agent') userAgent: string,
    @Ip() ip: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<LoginResponseDto> {
    const { refreshToken, ...rest } = await this.authService.googleLogin(
      dto,
      ip,
      userAgent,
    );

    response.cookie(REFRESH_TOKEN_COOKIE, refreshToken, COOKIE_OPTIONS);

    return rest;
  }
}
