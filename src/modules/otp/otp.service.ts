import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomInt } from 'crypto';
import { Repository } from 'typeorm';

import { TranslationKeys } from 'src/const/translations/keys';
import { Otp, OtpPurpose } from 'src/entities';
import { TranslationService } from 'src/modules/translation/translation.service';
import { TraceCalls } from 'src/tracing/trace-calls.decorator';

const RESEND_COOLDOWN_MS = 60_000;
const MAX_VERIFY_ATTEMPTS = 5;

@Injectable()
@TraceCalls({ redact: 'all' })
export class OtpService {
  constructor(
    @InjectRepository(Otp)
    private readonly otpRepository: Repository<Otp>,
    private readonly i18n: TranslationService,
  ) {}

  generateCode(): number {
    return randomInt(1000, 10000);
  }

  async create(email: string, purpose: OtpPurpose): Promise<number> {
    const lastOtp = await this.otpRepository.findOne({
      where: { email, purpose },
    });

    if (lastOtp) {
      const timeSinceLastOtp = Date.now() - lastOtp.createdAt.getTime();
      if (timeSinceLastOtp < RESEND_COOLDOWN_MS) {
        const timeUntilResend = RESEND_COOLDOWN_MS - timeSinceLastOtp;
        throw new BadRequestException(
          this.i18n.t(TranslationKeys.ERROR_OTP_RESEND_WAIT, {
            args: { seconds: Math.ceil(timeUntilResend / 1000) },
          }),
        );
      }
      await this.otpRepository.remove(lastOtp);
    }

    const code = this.generateCode();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
    const otp = this.otpRepository.create({ email, code, expiresAt, purpose });
    await this.otpRepository.save(otp);
    return code;
  }

  async verifyAndDelete(
    email: string,
    code: number,
    purpose: OtpPurpose,
  ): Promise<void> {
    const otp = await this.otpRepository.findOne({
      where: { email, purpose },
    });
    if (!otp || otp.expiresAt < new Date()) {
      throw new BadRequestException(
        this.i18n.t(TranslationKeys.ERROR_OTP_INVALID_OR_EXPIRED),
      );
    }

    if (otp.code !== code) {
      const attempts = await this.incrementAttempts(otp.id);

      if (attempts >= MAX_VERIFY_ATTEMPTS) {
        await this.otpRepository.delete({ id: otp.id });
        throw new BadRequestException(
          this.i18n.t(TranslationKeys.ERROR_OTP_TOO_MANY_ATTEMPTS),
        );
      }

      throw new BadRequestException(
        this.i18n.t(TranslationKeys.ERROR_OTP_INVALID_OR_EXPIRED),
      );
    }

    await this.otpRepository.remove(otp);
  }

  private async incrementAttempts(id: string): Promise<number> {
    const result = await this.otpRepository
      .createQueryBuilder()
      .update(Otp)
      .set({ attempts: () => '"attempts" + 1' })
      .where('id = :id', { id })
      .returning('attempts')
      .execute();

    const rows = result.raw as Array<{ attempts: number }>;
    return rows[0]?.attempts ?? MAX_VERIFY_ATTEMPTS;
  }
}
