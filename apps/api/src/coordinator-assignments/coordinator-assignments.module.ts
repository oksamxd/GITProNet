import { Module } from '@nestjs/common';
import { CoordinatorAssignmentsController } from './coordinator-assignments.controller';
import { CoordinatorAssignmentsService } from './coordinator-assignments.service';

@Module({
  controllers: [CoordinatorAssignmentsController],
  providers: [CoordinatorAssignmentsService],
  exports: [CoordinatorAssignmentsService],
})
export class CoordinatorAssignmentsModule {}
