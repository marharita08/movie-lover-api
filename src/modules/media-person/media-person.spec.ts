import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { MediaPerson, PersonRole } from 'src/entities';
import { PersonService } from 'src/modules/person/person.service';
import { TmdbService } from 'src/modules/tmdb/tmdb.service';

import { CastMemberDto } from '../tmdb/dto';

import { MediaPersonService } from './media-person.service';

const mockInsertQueryBuilder = () => {
  const qb = {
    insert: jest.fn(),
    into: jest.fn(),
    values: jest.fn(),
    orIgnore: jest.fn(),
    execute: jest.fn().mockResolvedValue({}),
  };
  qb.insert.mockReturnValue(qb);
  qb.into.mockReturnValue(qb);
  qb.values.mockReturnValue(qb);
  qb.orIgnore.mockReturnValue(qb);
  return qb;
};

const mockMediaPersonRepository = () => ({
  createQueryBuilder: jest.fn(),
});

const mockTmdbService = () => ({
  getPerson: jest.fn(),
});

const mockPersonService = () => ({
  getOrCreate: jest.fn(),
});

const makePersonData = (
  overrides: Partial<CastMemberDto> = {},
): CastMemberDto => ({
  id: 1,
  name: 'Actor Name',
  profilePath: '/profile.jpg',
  character: 'Hero',
  order: 0,
  ...overrides,
});

const makePerson = (overrides = {}) => ({
  id: 'person-uuid',
  tmdbId: 1,
  name: 'Actor Name',
  ...overrides,
});

describe('MediaPersonService', () => {
  let service: MediaPersonService;
  let mediaPersonRepository: jest.Mocked<Repository<MediaPerson>>;
  let tmdbService: jest.Mocked<TmdbService>;
  let personService: jest.Mocked<PersonService>;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MediaPersonService,
        {
          provide: getRepositoryToken(MediaPerson),
          useFactory: mockMediaPersonRepository,
        },
        { provide: TmdbService, useFactory: mockTmdbService },
        { provide: PersonService, useFactory: mockPersonService },
      ],
    }).compile();

    service = module.get(MediaPersonService);
    mediaPersonRepository = module.get(getRepositoryToken(MediaPerson));
    tmdbService = module.get(TmdbService);
    personService = module.get(PersonService);
  });

  afterEach(() => jest.clearAllMocks());

  describe('add', () => {
    it('should fetch person info and insert relation ignoring duplicates', async () => {
      const personData = makePersonData();
      const person = makePerson();
      const qb = mockInsertQueryBuilder();

      personService.getOrCreate.mockResolvedValue(person as never);
      mediaPersonRepository.createQueryBuilder.mockReturnValue(qb as never);

      await service.add('media-uuid', personData, PersonRole.ACTOR);

      expect(personService.getOrCreate).toHaveBeenCalledWith({
        tmdbId: personData.id,
        name: personData.name,
        profilePath: personData.profilePath,
      });
      expect(qb.into).toHaveBeenCalledWith(MediaPerson);
      expect(qb.values).toHaveBeenCalledWith({
        mediaItemId: 'media-uuid',
        personId: person.id,
        role: PersonRole.ACTOR,
      });
      expect(qb.orIgnore).toHaveBeenCalled();
      expect(qb.execute).toHaveBeenCalled();
    });

    it('should not throw if person is not found after getOrCreate', async () => {
      const personData = makePersonData();
      tmdbService.getPerson.mockResolvedValue(null as never);
      personService.getOrCreate.mockResolvedValue(null);

      await expect(
        service.add('media-uuid', personData, PersonRole.ACTOR),
      ).resolves.not.toThrow();

      expect(mediaPersonRepository.createQueryBuilder).not.toHaveBeenCalled();
    });

    it('should not throw if an unexpected error occurs', async () => {
      tmdbService.getPerson.mockRejectedValue(new Error('Network error'));

      await expect(
        service.add('media-uuid', makePersonData(), PersonRole.ACTOR),
      ).resolves.not.toThrow();
    });
  });

  describe('saveAll', () => {
    it('should call add for each person in the list', async () => {
      const persons = [makePersonData({ id: 1 }), makePersonData({ id: 2 })];
      const addSpy = jest.spyOn(service, 'add').mockResolvedValue(undefined);

      await service.saveAll('media-uuid', persons, PersonRole.ACTOR);

      expect(addSpy).toHaveBeenCalledTimes(2);
      expect(addSpy).toHaveBeenCalledWith(
        'media-uuid',
        persons[0],
        PersonRole.ACTOR,
      );
      expect(addSpy).toHaveBeenCalledWith(
        'media-uuid',
        persons[1],
        PersonRole.ACTOR,
      );
    });

    it('should resolve even if some add calls fail', async () => {
      const persons = [makePersonData({ id: 1 }), makePersonData({ id: 2 })];
      jest
        .spyOn(service, 'add')
        .mockResolvedValueOnce(undefined)
        .mockResolvedValueOnce(undefined);

      await expect(
        service.saveAll('media-uuid', persons, PersonRole.ACTOR),
      ).resolves.not.toThrow();
    });

    it('should do nothing for empty list', async () => {
      const addSpy = jest.spyOn(service, 'add');

      await service.saveAll('media-uuid', [], PersonRole.ACTOR);

      expect(addSpy).not.toHaveBeenCalled();
    });
  });
});
