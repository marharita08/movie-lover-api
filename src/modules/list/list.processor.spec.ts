import { Test, TestingModule } from '@nestjs/testing';
import { Job, UnrecoverableError } from 'bullmq';

import { ListProcessor } from './list.processor';
import { ListService } from './list.service';
import { ListProcessingJobData } from './const/list-processing-queue';

const makeJob = (
  attemptsMade: number,
  attempts = 3,
): Job<ListProcessingJobData> =>
  ({
    data: { listId: 'list-uuid', rows: [{ Const: 'tt1' }] },
    attemptsMade,
    opts: { attempts },
  }) as Job<ListProcessingJobData>;

describe('ListProcessor', () => {
  let processor: ListProcessor;
  let listService: jest.Mocked<
    Pick<ListService, 'processList' | 'markProcessingFailed'>
  >;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ListProcessor,
        {
          provide: ListService,
          useValue: {
            processList: jest.fn(),
            markProcessingFailed: jest.fn(),
          },
        },
      ],
    }).compile();

    processor = module.get(ListProcessor);
    listService = module.get(ListService);
  });

  afterEach(() => jest.clearAllMocks());

  it('should process the list from job data', async () => {
    await processor.process(makeJob(0));

    expect(listService.processList).toHaveBeenCalledWith('list-uuid', [
      { Const: 'tt1' },
    ]);
  });

  it('should not mark list as failed when retries remain', async () => {
    await processor.onFailed(makeJob(1), new Error('TMDB unavailable'));

    expect(listService.markProcessingFailed).not.toHaveBeenCalled();
  });

  it('should mark list as failed after the last attempt', async () => {
    await processor.onFailed(makeJob(3), new Error('TMDB unavailable'));

    expect(listService.markProcessingFailed).toHaveBeenCalledWith(
      'list-uuid',
      'TMDB unavailable',
    );
  });

  it('should mark list as failed immediately on unrecoverable error', async () => {
    await processor.onFailed(makeJob(1), new UnrecoverableError('Invalid CSV'));

    expect(listService.markProcessingFailed).toHaveBeenCalledWith(
      'list-uuid',
      'Invalid CSV',
    );
  });

  it('should ignore failed events without a job', async () => {
    await processor.onFailed(undefined, new Error('fail'));

    expect(listService.markProcessingFailed).not.toHaveBeenCalled();
  });
});
