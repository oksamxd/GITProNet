import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { StorageModule } from '../storage/storage.module';
import {
  ContactOtpDeliveryAdapter,
  ContactVerificationService,
} from './contact-verification.service';
import { RegistrationReviewsController } from './registration-reviews.controller';
import { RegistrationsController } from './registrations.controller';
import { RegistrationsService } from './registrations.service';

@Module({
  imports: [AuthModule, StorageModule],
  controllers: [RegistrationsController, RegistrationReviewsController],
  providers: [RegistrationsService, ContactVerificationService, ContactOtpDeliveryAdapter],
  exports: [RegistrationsService, ContactVerificationService],
})
export class RegistrationsModule {}
