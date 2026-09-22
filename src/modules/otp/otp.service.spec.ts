import { BadRequestException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { TranslationKeys } from 'src/const/translations/keys';
import { Otp, OtpPurpose } from 'src/entities';
import { TranslationService } from 'src/modules/translation/translation.service';

import { OtpService } from './otp.service';

const mockUpdateQueryBuilder = () => {
  const qb = {
    update: jest.fn(),
    set: jest.fn(),
    where: jest.fn(),
    returning: jest.fn(),
    execute: jest.fn(),
  };
  qb.update.mockReturnValue(qb);
  qb.set.mockReturnValue(qb);
  qb.where.mockReturnValue(qb);
  qb.returning.mockReturnValue(qb);
  return qb;
};

const mockOtpRepository = () => ({
  findOne: jest.fn(),
  create: jest.fn(),
  save: jest.fn(),
  remove: jest.fn(),
  delete: jest.fn(),
  createQueryBuilder: jest.fn(),
});

const makeOtp = (overrides: Partial<Otp> = {}): Otp =>
  ({
    id: 'otp-uuid-1',
    email: 'test@example.com',
    code: 1234,
    purpose: OtpPurpose.EMAIL_VERIFICATION,
    createdAt: new Date(Date.now() - 120_000), // 2 minutes ago — outside cooldown
    expiresAt: new Date(Date.now() + 10 * 60 * 1000), // 10 min from now
    ...overrides,
  }) as unknown as Otp;

describe('OtpService', () => {
  let service: OtpService;
  let otpRepository: jest.Mocked<Repository<Otp>>;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OtpService,
        {
          provide: TranslationService,
          useValue: { t: jest.fn((key: string) => key) },
        },
        { provide: getRepositoryToken(Otp), useFactory: mockOtpRepository },
      ],
    }).compile();

    service = module.get(OtpService);
    otpRepository = module.get(getRepositoryToken(Otp));
  });

  afterEach(() => jest.clearAllMocks());

  describe('generateCode', () => {
    it('should return a 4-digit number between 1000 and 9999', () => {
      for (let i = 0; i < 20; i++) {
        const code = service.generateCode();
        expect(code).toBeGreaterThanOrEqual(1000);
        expect(code).toBeLessThanOrEqual(9999);
      }
    });
  });

  describe('create', () => {
    it('should create and save a new OTP when no previous OTP exists', async () => {
      const newOtp = makeOtp();
      otpRepository.findOne.mockResolvedValue(null);
      otpRepository.create.mockReturnValue(newOtp);
      otpRepository.save.mockResolvedValue(newOtp);
      jest.spyOn(service, 'generateCode').mockReturnValue(1234);

      const code = await service.create(
        'test@example.com',
        OtpPurpose.EMAIL_VERIFICATION,
      );

      expect(otpRepository.findOne).toHaveBeenCalledWith({
        where: {
          email: 'test@example.com',
          purpose: OtpPurpose.EMAIL_VERIFICATION,
        },
      });
      expect(otpRepository.remove).not.toHaveBeenCalled();
      expect(otpRepository.save).toHaveBeenCalledWith(newOtp);
      expect(code).toBe(1234);
    });

    it('should remove old OTP and create a new one when cooldown has passed', async () => {
      const oldOtp = makeOtp({ createdAt: new Date(Date.now() - 120_000) });
      const newOtp = makeOtp({ code: 5678 });
      otpRepository.findOne.mockResolvedValue(oldOtp);
      otpRepository.create.mockReturnValue(newOtp);
      otpRepository.save.mockResolvedValue(newOtp);
      jest.spyOn(service, 'generateCode').mockReturnValue(5678);

      const code = await service.create(
        'test@example.com',
        OtpPurpose.EMAIL_VERIFICATION,
      );

      expect(otpRepository.remove).toHaveBeenCalledWith(oldOtp);
      expect(otpRepository.save).toHaveBeenCalled();
      expect(code).toBe(5678);
    });

    it('should throw BadRequestException if resend cooldown has not passed', async () => {
      const recentOtp = makeOtp({ createdAt: new Date(Date.now() - 20_000) }); // 20s ago
      otpRepository.findOne.mockResolvedValue(recentOtp);

      await expect(
        service.create('test@example.com', OtpPurpose.EMAIL_VERIFICATION),
      ).rejects.toThrow(BadRequestException);

      expect(otpRepository.remove).not.toHaveBeenCalled();
      expect(otpRepository.save).not.toHaveBeenCalled();
    });
  });

  describe('verifyAndDelete', () => {
    it('should remove the OTP when it is valid and not expired', async () => {
      const otp = makeOtp();
      otpRepository.findOne.mockResolvedValue(otp);

      await service.verifyAndDelete(
        'test@example.com',
        1234,
        OtpPurpose.EMAIL_VERIFICATION,
      );

      expect(otpRepository.findOne).toHaveBeenCalledWith({
        where: {
          email: 'test@example.com',
          purpose: OtpPurpose.EMAIL_VERIFICATION,
        },
      });
      expect(otpRepository.remove).toHaveBeenCalledWith(otp);
      expect(otpRepository.createQueryBuilder).not.toHaveBeenCalled();
    });

    it('should increment attempts and keep the OTP when the code is wrong', async () => {
      const qb = mockUpdateQueryBuilder();
      qb.execute.mockResolvedValue({ raw: [{ attempts: 1 }] });
      otpRepository.findOne.mockResolvedValue(makeOtp());
      otpRepository.createQueryBuilder.mockReturnValue(qb as never);

      await expect(
        service.verifyAndDelete(
          'test@example.com',
          9999,
          OtpPurpose.EMAIL_VERIFICATION,
        ),
      ).rejects.toThrow(TranslationKeys.ERROR_OTP_INVALID_OR_EXPIRED);

      expect(qb.where).toHaveBeenCalledWith('id = :id', { id: 'otp-uuid-1' });
      expect(otpRepository.delete).not.toHaveBeenCalled();
      expect(otpRepository.remove).not.toHaveBeenCalled();
    });

    it('should delete the OTP after the maximum number of wrong attempts', async () => {
      const qb = mockUpdateQueryBuilder();
      qb.execute.mockResolvedValue({ raw: [{ attempts: 5 }] });
      otpRepository.findOne.mockResolvedValue(makeOtp());
      otpRepository.createQueryBuilder.mockReturnValue(qb as never);

      await expect(
        service.verifyAndDelete(
          'test@example.com',
          9999,
          OtpPurpose.EMAIL_VERIFICATION,
        ),
      ).rejects.toThrow(TranslationKeys.ERROR_OTP_TOO_MANY_ATTEMPTS);

      expect(otpRepository.delete).toHaveBeenCalledWith({ id: 'otp-uuid-1' });
    });

    it.each([
      ['OTP is not found', null],
      ['OTP is expired', makeOtp({ expiresAt: new Date(Date.now() - 1000) })],
    ])('should throw BadRequestException when %s', async (_label, otpValue) => {
      otpRepository.findOne.mockResolvedValue(otpValue as never);

      await expect(
        service.verifyAndDelete(
          'test@example.com',
          1234,
          OtpPurpose.EMAIL_VERIFICATION,
        ),
      ).rejects.toThrow(BadRequestException);

      expect(otpRepository.remove).not.toHaveBeenCalled();
    });
  });
});
