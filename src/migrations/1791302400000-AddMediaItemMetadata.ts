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
    await queryRunner.query(
      `ALTER TABLE "list" DROP CONSTRAINT "FK_7b6bb1c6fea7215a42217d03c49"`,
    );
    await queryRunner.query(
      `ALTER TABLE "list" DROP CONSTRAINT "REL_7b6bb1c6fea7215a42217d03c4"`,
    );
    await queryRunner.query(`ALTER TABLE "list" DROP COLUMN "fileId"`);
    await queryRunner.query(
      `ALTER TABLE "file" DROP CONSTRAINT "FK_b2d8e683f020f61115edea206b3"`,
    );
    await queryRunner.query(`DROP TABLE "file"`);
    await queryRunner.query(
      `CREATE TABLE "chat_summary" ("userId" uuid NOT NULL, "text" text NOT NULL, "summarizedUntil" TIMESTAMP WITH TIME ZONE NOT NULL, "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_chat_summary_userId" PRIMARY KEY ("userId"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "chat_summary" ADD CONSTRAINT "FK_chat_summary_userId" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `CREATE TABLE "taste_profile" ("userId" uuid NOT NULL, "text" text NOT NULL, "sourceHash" character varying(64) NOT NULL, "generatedAt" TIMESTAMP WITH TIME ZONE NOT NULL, CONSTRAINT "PK_taste_profile_userId" PRIMARY KEY ("userId"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "taste_profile" ADD CONSTRAINT "FK_taste_profile_userId" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `CREATE TABLE "user_preference" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "userId" uuid NOT NULL, "text" character varying(200) NOT NULL, CONSTRAINT "PK_user_preference_id" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_user_preference_userId" ON "user_preference" ("userId")`,
    );
    await queryRunner.query(
      `ALTER TABLE "user_preference" ADD CONSTRAINT "FK_user_preference_userId" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "user_preference" DROP CONSTRAINT "FK_user_preference_userId"`,
    );
    await queryRunner.query(`DROP INDEX "public"."IDX_user_preference_userId"`);
    await queryRunner.query(`DROP TABLE "user_preference"`);
    await queryRunner.query(
      `ALTER TABLE "taste_profile" DROP CONSTRAINT "FK_taste_profile_userId"`,
    );
    await queryRunner.query(`DROP TABLE "taste_profile"`);
    await queryRunner.query(
      `ALTER TABLE "chat_summary" DROP CONSTRAINT "FK_chat_summary_userId"`,
    );
    await queryRunner.query(`DROP TABLE "chat_summary"`);
    await queryRunner.query(
      `CREATE TABLE "file" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "name" character varying NOT NULL, "key" character varying NOT NULL, "url" character varying NOT NULL, "type" character varying NOT NULL, "size" integer NOT NULL, "userId" uuid, CONSTRAINT "PK_36b46d232307066b3a2c9ea3a1d" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "file" ADD CONSTRAINT "FK_b2d8e683f020f61115edea206b3" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(`ALTER TABLE "list" ADD "fileId" uuid`);
    await queryRunner.query(
      `ALTER TABLE "list" ADD CONSTRAINT "REL_7b6bb1c6fea7215a42217d03c4" UNIQUE ("fileId")`,
    );
    await queryRunner.query(
      `ALTER TABLE "list" ADD CONSTRAINT "FK_7b6bb1c6fea7215a42217d03c49" FOREIGN KEY ("fileId") REFERENCES "file"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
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
