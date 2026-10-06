import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddMediaItemMetadata1791302400000 implements MigrationInterface {
  name = 'AddMediaItemMetadata1791302400000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "media_item" ADD "keywords" text array NOT NULL DEFAULT '{}'`,
    );
    await queryRunner.query(
      `ALTER TABLE "media_item" ADD "collectionId" integer`,
    );
    await queryRunner.query(
      `ALTER TABLE "media_item" ADD "collectionName" character varying`,
    );
    await queryRunner.query(
      `ALTER TABLE "media_item" ADD "originalLanguage" character varying`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "media_item" DROP COLUMN "originalLanguage"`,
    );
    await queryRunner.query(
      `ALTER TABLE "media_item" DROP COLUMN "collectionName"`,
    );
    await queryRunner.query(
      `ALTER TABLE "media_item" DROP COLUMN "collectionId"`,
    );
    await queryRunner.query(`ALTER TABLE "media_item" DROP COLUMN "keywords"`);
  }
}
