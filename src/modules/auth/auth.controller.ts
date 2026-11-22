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
import { Throttle } from '@nestjs/throttler';
import type { CookieOptions, Request, Response } from 'express';

import {
  AUTH_THROTTLE,
  OTP_SEND_THROTTLE,
  OTP_VERIFY_THROTTLE,
} from 'src/const/throttle-limits';
import { TraceCalls } from 'src/tracing/trace-calls.decorator';

import { GetUser, Public } from './decorators';
import type { AuthUserDto } from './dto';
import {
  ChangePasswordDto,
  ForgotPasswordDto,
  GoogleLoginDto,
  LoginDto,
  ResetPasswordDto,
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
const COOKIE_KEY = 'refreshToken';

@Controller('auth')
@TraceCalls()
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('signup')
  @Public()
  @Throttle(AUTH_THROTTLE)
  async signup(@Body() signupDto: SignUpDto) {
    return this.authService.signUp(signupDto);
  }

  @Post('login')
  @Public()
  @Throttle(AUTH_THROTTLE)
  async login(
    @Body() loginDto: LoginDto,
    @Headers('user-agent') userAgent: string,
    @Ip() ip: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const { refreshToken, ...rest } = await this.authService.login(
      loginDto,
      ip,
      userAgent,
    );

    response.cookie(COOKIE_KEY, refreshToken, COOKIE_OPTIONS);

    return rest;
  }

  @Post('verify-email')
  @Public()
  @Throttle(OTP_VERIFY_THROTTLE)
  async verifyEmail(
    @Body() verifyEmailDto: VerifyEmailDto,
    @Headers('user-agent') userAgent: string,
    @Ip() ip: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const { accessToken, refreshToken } =
      await this.authService.verifyEmailAndLogin(verifyEmailDto, ip, userAgent);

    response.cookie(COOKIE_KEY, refreshToken, COOKIE_OPTIONS);

    return { accessToken };
  }

  @Delete('logout')
  @Public()
  public async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.authService.logout((req.cookies.refreshToken as string) || '');

    res.cookie(COOKIE_KEY, '', {
      ...COOKIE_OPTIONS,
      maxAge: 0,
    });
  }

  @Get('refresh')
  @Public()
  public async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ accessToken: string }> {
    const refreshTokenFromCookie = req.cookies.refreshToken || '';
    const { accessToken, refreshToken } = await this.authService.refresh(
      refreshTokenFromCookie as string,
    );

    res.cookie(COOKIE_KEY, refreshToken, COOKIE_OPTIONS);

    return { accessToken };
  }

  @Get('user')
  public async getUser(@GetUser('id') userId: string) {
    return this.authService.getUser(userId);
  }

  @Public()
  @Post('send-otp')
  @Throttle(OTP_SEND_THROTTLE)
  public async sendOtp(@Body() sendOtpDto: SendOtpDto) {
    return this.authService.sendOtp(sendOtpDto);
  }

  @Patch('user')
  public async updateUser(
    @Body() updateUserDto: UpdateUserDto,
    @GetUser('id') id: string,
  ) {
    return this.authService.updateUser(id, updateUserDto);
  }

  @Delete('user/:id')
  public async deleteUser(
    @Param('id', ParseUUIDPipe) id: string,
    @GetUser('id') currentUserId: string,
  ) {
    return this.authService.deleteUser(id, currentUserId);
  }

  @Post('forgot-password')
  @Public()
  @Throttle(OTP_SEND_THROTTLE)
  public async forgotPassword(@Body() forgotPasswordDto: ForgotPasswordDto) {
    return this.authService.forgotPassword(forgotPasswordDto);
  }

  @Post('verify-reset-password')
  @Public()
  @Throttle(OTP_VERIFY_THROTTLE)
  public async verifyResetPasswordOtp(
    @Body() verifyResetPasswordOtpDto: VerifyResetPasswordOtpDto,
  ) {
    return this.authService.verifyResetPasswordOtp(verifyResetPasswordOtpDto);
  }

  @Public()
  @Post('reset-password')
  @Throttle(OTP_VERIFY_THROTTLE)
  public async resetPassword(@Body() resetPasswordDto: ResetPasswordDto) {
    return this.authService.resetPassword(resetPasswordDto);
  }

  @Post('change-password')
  public async changePassword(
    @Body() changePasswordDto: ChangePasswordDto,
    @GetUser() user: AuthUserDto,
  ) {
    return this.authService.changePassword(user, changePasswordDto);
  }

  @Post('google')
  @Public()
  @Throttle(AUTH_THROTTLE)
  async googleLogin(
    @Body() dto: GoogleLoginDto,
    @Headers('user-agent') userAgent: string,
    @Ip() ip: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const { refreshToken, ...rest } = await this.authService.googleLogin(
      dto,
      ip,
      userAgent,
    );

    response.cookie(COOKIE_KEY, refreshToken, COOKIE_OPTIONS);

    return rest;
  }
}
