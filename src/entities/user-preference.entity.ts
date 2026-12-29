import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';

import { BaseEntity } from './base.entity';
import { User } from './user.entity';

@Entity({ name: 'user_preference' })
export class UserPreference extends BaseEntity {
  @Column({ type: 'uuid' })
  @Index('IDX_user_preference_userId')
  userId: string;

  @Column({ type: 'varchar', length: 200 })
  text: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'userId',
    foreignKeyConstraintName: 'FK_user_preference_userId',
  })
  user: User;
}
