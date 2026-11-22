import {
  ConflictException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';

import { TranslationKeys } from 'src/const/translations/keys';
import { Language, OtpPurpose } from 'src/entities';
import { EmailService } from 'src/modules/email/email.service';
import { HashService } from 'src/modules/hash/hash.service';
import { OtpService } from 'src/modules/otp/otp.service';
import { ResetPasswordTokenService } from 'src/modules/reset-password-token/reset-password-token.service';
import { TranslationService } from 'src/modules/translation/translation.service';
import { UserDto } from 'src/modules/user/dto';
import { UserService } from 'src/modules/user/user.service';
import { TraceCalls } from 'src/tracing/trace-calls.decorator';
import { generateSessionId } from 'src/utils';

import { OtpPurposeToEmailSubject } from '../const';
import {
  AuthUserDto,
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
} from '../dto';

import { GoogleAuthService } from './google-auth.service';
import { SessionService } from './session.service';
import { TokenService } from './token.service';

@Injectable()
@TraceCalls({ redact: ['refresh', 'logout'] })
export class AuthService {
  constructor(
    private readonly userService: UserService,
    private readonly hashService: HashService,
    private readonly sessionService: SessionService,
    private readonly tokenService: TokenService,
    private readonly otpService: OtpService,
    private readonly emailService: EmailService,
    private readonly resetPasswordTokenService: ResetPasswordTokenService,
    private readonly googleAuthService: GoogleAuthService,
    private readonly i18n: TranslationService,
  ) {}

  async signUp(signUpDto: SignUpDto) {
    const existingUser = await this.userService.getByEmail(signUpDto.email);
    if (existingUser) {
      throw new ConflictException(
        this.i18n.t(TranslationKeys.ERROR_EMAIL_TAKEN),
      );
    }

    const passwordHash = await this.hashService.hash(signUpDto.password);

    const user = await this.userService.create({
      name: signUpDto.name,
      email: signUpDto.email,
      lastLoginAt: new Date(),
      lastActiveAt: new Date(),
      passwordHash,
    });

    const code = await this.otpService.create(
      user.email,
      OtpPurpose.EMAIL_VERIFICATION,
    );
    const subject: string = this.i18n.t(
      OtpPurposeToEmailSubject[OtpPurpose.EMAIL_VERIFICATION],
    );
    const body: string = this.i18n.t(TranslationKeys.OTP_EMAIL_BODY, {
      args: { code },
    });
    const response = this.i18n.t(TranslationKeys.OTP_SENT_RESPONSE);

    await this.emailService.sendEmail(
      user.email,
      `Movie Lover - ${subject}`,
      body,
    );

    return { message: response };
  }

  async verifyEmailAndLogin(
    verifyEmailDto: VerifyEmailDto,
    ip: string,
    userAgent: string,
  ) {
    const { email, code } = verifyEmailDto;
    const user = await this.userService.getByEmailOrThrow(email);

    await this.otpService.verifyAndDelete(
      email,
      code,
      OtpPurpose.EMAIL_VERIFICATION,
    );
    await this.userService.update(user.id, {
      isEmailVerified: true,
      lastLoginAt: new Date(),
    });

    const sessionId = generateSessionId(user.id, ip, userAgent);
    const session = await this.sessionService.getOrCreate(sessionId, user.id);

    return await this.tokenService.generateTokensPair(session);
  }

  async login(
    loginDto: LoginDto,
    ip: string,
    userAgent: string,
  ): Promise<{
    accessToken: string;
    refreshToken: string;
    language: Language;
  }> {
    const { email, password } = loginDto;
    const user = await this.userService.getByEmail(email);
    if (!user || !user.passwordHash) {
      throw new UnauthorizedException(
        this.i18n.t(TranslationKeys.ERROR_INVALID_CREDENTIALS),
      );
    }

    const isPasswordValid = await this.hashService.compare(
      password,
      user.passwordHash,
    );
    if (!isPasswordValid) {
      throw new UnauthorizedException(
        this.i18n.t(TranslationKeys.ERROR_INVALID_CREDENTIALS),
      );
    }

    await this.userService.update(user.id, {
      lastLoginAt: new Date(),
    });

    const sessionId = generateSessionId(user.id, ip, userAgent);
    const session = await this.sessionService.getOrCreate(sessionId, user.id);

    const tokens = await this.tokenService.generateTokensPair(session);

    return { ...tokens, language: user.language };
  }

  public async refresh(refreshToken: string) {
    const session = await this.tokenService.verifyRefreshToken(refreshToken);

    return this.tokenService.generateTokensPair(session);
  }

  public async getUser(userId: string): Promise<UserDto> {
    return this.userService.getById(userId);
  }

  public async sendOtp(sendOtpDto: SendOtpDto) {
    const { email, purpose } = sendOtpDto;
    const code = await this.otpService.create(email, purpose);

    const subject: string = this.i18n.t(OtpPurposeToEmailSubject[purpose]);
    const body = this.i18n.t(TranslationKeys.OTP_EMAIL_BODY, {
      args: { code },
    });
    const response = this.i18n.t(TranslationKeys.OTP_SENT_RESPONSE);

    await this.emailService.sendEmail(email, `Movie Lover - ${subject}`, body);

    return { message: response };
  }

  public async updateUser(id: string, updateUserDto: UpdateUserDto) {
    return this.userService.update(id, updateUserDto);
  }

  public async deleteUser(id: string, currentUserId: string) {
    if (id !== currentUserId) {
      throw new ForbiddenException(
        this.i18n.t(TranslationKeys.ERROR_ACCESS_DENIED),
      );
    }

    return this.userService.delete(id);
  }

  public async logout(refreshToken: string): Promise<void> {
    if (!refreshToken) {
      return;
    }

    try {
      const session = await this.tokenService.verifyRefreshToken(refreshToken);
      await this.sessionService.delete(session.id);
    } catch (error) {
      if (!(error instanceof UnauthorizedException)) {
        throw error;
      }
    }
  }

  public async forgotPassword(forgotPasswordDto: ForgotPasswordDto) {
    const { email } = forgotPasswordDto;
    const response = this.i18n.t(TranslationKeys.PASSWORD_RESET_EMAIL_SENT);

    const user = await this.userService.getByEmail(email);
    if (!user) {
      return { message: response };
    }

    const code = await this.otpService.create(email, OtpPurpose.RESET_PASSWORD);

    const subject: string = this.i18n.t(
      TranslationKeys.PASSWORD_RESET_EMAIL_SUBJECT,
    );
    const body = this.i18n.t(TranslationKeys.OTP_EMAIL_BODY, {
      args: { code },
    });

    await this.emailService.sendEmail(email, `Movie Lover - ${subject}`, body);

    return { message: response };
  }

  public async verifyResetPasswordOtp(
    verifyResetPasswordOtpDto: VerifyResetPasswordOtpDto,
  ) {
    const { email, code } = verifyResetPasswordOtpDto;
    const user = await this.userService.getByEmailOrThrow(email);
    await this.otpService.verifyAndDelete(
      email,
      code,
      OtpPurpose.RESET_PASSWORD,
    );
    const token = await this.resetPasswordTokenService.create(user.id);

    return { token };
  }

  public async resetPassword(resetPasswordDto: ResetPasswordDto) {
    const { email, token, password } = resetPasswordDto;
    const user = await this.userService.getByEmailOrThrow(email);
    await this.resetPasswordTokenService.verifyAndDelete(user.id, token);

    const passwordHash = await this.hashService.hash(password);
    await this.userService.update(user.id, { passwordHash });
    await this.sessionService.deleteAllSessions(user.id);
  }

  public async changePassword(
    user: AuthUserDto,
    changePasswordDto: ChangePasswordDto,
  ) {
    const { password } = changePasswordDto;
    const passwordHash = await this.hashService.hash(password);
    await this.userService.update(user.id, { passwordHash });
    await this.sessionService.deleteOtherSessions(user.id, user.sessionId);
  }

  async googleLogin(
    googleLoginDto: GoogleLoginDto,
    ip: string,
    userAgent: string,
  ) {
    const { code } = googleLoginDto;
    const googleUser = await this.googleAuthService.verifyGoogleToken(code);

    let user: UserDto | null = await this.userService.getByGoogleId(
      googleUser.googleId,
    );

    if (!user) {
      user = await this.userService.getByEmail(googleUser.email);

      if (user) {
        user = await this.userService.update(user.id, {
          googleId: googleUser.googleId,
          isEmailVerified: true,
        });
      } else {
        user = await this.userService.create({
          email: googleUser.email,
          name: googleUser.name || 'User',
          googleId: googleUser.googleId,
          isEmailVerified: true,
          lastLoginAt: new Date(),
          lastActiveAt: new Date(),
        });
      }
    }

    await this.userService.update(user.id, {
      lastLoginAt: new Date(),
    });

    const sessionId = generateSessionId(user.id, ip, userAgent);
    const session = await this.sessionService.getOrCreate(sessionId, user.id);

    const tokens = await this.tokenService.generateTokensPair(session);

    return { ...tokens, language: user.language };
  }
}
