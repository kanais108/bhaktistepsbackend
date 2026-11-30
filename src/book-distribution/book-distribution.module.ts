import { Module } from '@nestjs/common';
import { AccessScopeModule } from '../authz/access-scope.module';
import { BookDistributionController } from './book-distribution.controller';
import { BookDistributionService } from './book-distribution.service';
import { BookMarathonWebController } from './book-marathon-web.controller';
@Module({ imports: [AccessScopeModule], controllers: [BookDistributionController, BookMarathonWebController], providers: [BookDistributionService] })
export class BookDistributionModule {}
