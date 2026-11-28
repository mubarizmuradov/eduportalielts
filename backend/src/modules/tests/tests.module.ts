import { Module } from '@nestjs/common';
import { StorageService } from '../../common/storage.service';
import { TestsController } from './tests.controller';
import { TestsService } from './tests.service';
import { EduportalStorageService } from './eduportal-storage.service';

@Module({
  controllers: [TestsController],
  providers: [TestsService, StorageService, EduportalStorageService],
  exports: [TestsService],
})
export class TestsModule {}
