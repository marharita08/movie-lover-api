import { Column, Entity, JoinColumn, ManyToOne, OneToMany } from 'typeorm';

import { BaseEntity } from './base.entity';
import { ListMediaItem } from './list-media-item.entity';
import { User } from './user.entity';

export enum ListStatus {
  PROCESSING = 'processing',
  COMPLETED = 'completed',
  FAILED = 'failed',
}

@Entity()
export class List extends BaseEntity {
  @Column()
  name: string;

  @Column()
  userId: string;

  @Column({ type: 'int', default: 0 })
  totalItems: number;

  @Column({
    type: 'enum',
    enum: ListStatus,
    default: ListStatus.PROCESSING,
  })
  status: ListStatus;

  @Column({ type: 'varchar', nullable: true })
  errorMessage: string | null;

  @ManyToOne(() => User, (user) => user.lists, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user: User;

  @OneToMany(() => ListMediaItem, (listMediaItem) => listMediaItem.list, {
    cascade: true,
  })
  listMediaItems: ListMediaItem[];
}
