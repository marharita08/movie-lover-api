import {
  Controller,
  Delete,
  Get,
  Param,
  ParseFilePipe,
  ParseUUIDPipe,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';

import { MAX_UPLOAD_FILE_SIZE_BYTES } from 'src/const/max-upload-file-size';
import { GetUser } from 'src/modules/auth/decorators';

import { FileService } from './file.service';
import { CsvFileValidator } from './validators/csv-file.validator';

@Controller('file')
export class FileController {
  constructor(private readonly fileService: FileService) {}

  @Post('upload')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_UPLOAD_FILE_SIZE_BYTES },
    }),
  )
  async upload(
    @UploadedFile(
      new ParseFilePipe({
        validators: [new CsvFileValidator()],
      }),
    )
    file: Express.Multer.File,
    @GetUser('id') userId: string,
  ) {
    return this.fileService.upload(file, userId);
  }

  @Get(':id')
  async findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @GetUser('id') userId: string,
  ) {
    return this.fileService.findOneForUser(id, userId);
  }

  @Delete(':id')
  async delete(
    @Param('id', ParseUUIDPipe) id: string,
    @GetUser('id') userId: string,
  ) {
    return this.fileService.deleteForUser(id, userId);
  }
}
