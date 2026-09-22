import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddOtpAttempts1790092281981 implements MigrationInterface {
  name = 'AddOtpAttempts1790092281981';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "otp" ADD "attempts" integer NOT NULL DEFAULT 0`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "otp" DROP COLUMN "attempts"`);
  }
}
