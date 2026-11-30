import { Module } from '@nestjs/common';
import { AccessScopeModule } from '../authz/access-scope.module';
import { BookDistributionController } from './book-distribution.controller';
import { BookDistributionService } from './book-distribution.service';
@Module({ imports: [AccessScopeModule], controllers: [BookDistributionController], providers: [BookDistributionService] })
export class BookDistributionModule {}
