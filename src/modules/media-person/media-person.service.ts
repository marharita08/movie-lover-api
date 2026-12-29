import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { MediaPerson, PersonRole } from 'src/entities';
import { PersonService } from 'src/modules/person/person.service';
import { TraceCalls } from 'src/tracing/trace-calls.decorator';
import { describeError, errorStack } from 'src/utils';

import { CastMemberDto, CrewMemberDto } from '../tmdb/dto';

@Injectable()
@TraceCalls()
export class MediaPersonService {
  private readonly logger = new Logger(MediaPersonService.name);

  constructor(
    @InjectRepository(MediaPerson)
    private readonly mediaPersonRepository: Repository<MediaPerson>,
    private readonly personService: PersonService,
  ) {}

  async add(
    mediaItemId: string,
    personData: CrewMemberDto | CastMemberDto,
    role: PersonRole,
  ) {
    try {
      const person = await this.personService.getOrCreate({
        tmdbId: personData.id,
        name: personData.name,
        profilePath: personData.profilePath,
      });

      if (!person) {
        throw new Error(`Person ${personData.id} not found`);
      }

      await this.mediaPersonRepository
        .createQueryBuilder()
        .insert()
        .into(MediaPerson)
        .values({ mediaItemId, personId: person.id, role })
        .orIgnore()
        .execute();
    } catch (error) {
      this.logger.error(
        `Error saving person ${personData.id}: ${describeError(error)}`,
        errorStack(error),
      );
    }
  }

  async saveAll(
    mediaItemId: string,
    persons: CrewMemberDto[] | CastMemberDto[],
    role: PersonRole,
  ) {
    await Promise.all(
      persons.map((person: CrewMemberDto | CastMemberDto) =>
        this.add(mediaItemId, person, role),
      ),
    );
  }
}
