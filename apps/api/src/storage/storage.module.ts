import { Module } from '@nestjs/common';
import { MalwareScannerService } from './malware-scanner.service';
import { ObjectStorageService } from './object-storage.service';
import { StorageTransferController } from './storage-transfer.controller';

@Module({
  controllers: [StorageTransferController],
  providers: [ObjectStorageService, MalwareScannerService],
  exports: [ObjectStorageService, MalwareScannerService],
})
export class StorageModule {}
