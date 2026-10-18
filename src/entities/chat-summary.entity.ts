import {
  BaseEntity,
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';

import { User } from './user.entity';

@Entity({ name: 'chat_summary' })
export class ChatSummary extends BaseEntity {
  @PrimaryColumn({
    type: 'uuid',
    primaryKeyConstraintName: 'PK_chat_summary_userId',
  })
  userId: string;

  @Column({ type: 'text' })
  text: string;

  @Column({ type: 'timestamptz' })
  summarizedUntil: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'userId',
    foreignKeyConstraintName: 'FK_chat_summary_userId',
  })
  user: User;
}
