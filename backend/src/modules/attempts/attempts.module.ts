import { Module } from '@nestjs/common';
import { StorageService } from '../../common/storage.service';
import { AssignmentsModule } from '../assignments/assignments.module';
import { AttemptsController } from './attempts.controller';
import { AttemptsService } from './attempts.service';
import { PracticeController } from './practice.controller';
import { TestsModule } from '../tests/tests.module';

@Module({
  imports: [AssignmentsModule, TestsModule],
  controllers: [AttemptsController, PracticeController],
  providers: [AttemptsService, StorageService],
})
export class AttemptsModule {}
