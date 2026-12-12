import {
  Body,
  Controller,
  Delete,
  HttpCode,
  HttpStatus,
  Param,
  Put,
  UnauthorizedException,
  ValidationPipe,
} from '@nestjs/common';
import { UpsertRatingDto } from './course.dto.js';
import { RatingsService } from './ratings.service.js';
import { ActorUserId } from '../common/decorators/actor-role.decorator.js';
import { DbIntPipe } from '../common/pipes/strict-positive-int.pipe.js';
import { Roles } from '../common/guards/roles.decorator.js';

const validationPipe = new ValidationPipe({
  transform: true,
  whitelist: true,
  forbidNonWhitelisted: true,
});

@Controller('courses/:id/rating')
@Roles(['trainee'])
export class RatingsController {
  constructor(private readonly ratingsService: RatingsService) {}

  @Put()
  upsert(
    @Param('id', DbIntPipe) courseId: number,
    @Body(validationPipe) body: UpsertRatingDto,
    @ActorUserId() userId?: number,
  ) {
    if (userId === undefined) {
      throw new UnauthorizedException('Invalid access token subject');
    }

    return this.ratingsService.upsert(courseId, userId, body);
  }

  @Delete()
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @Param('id', DbIntPipe) courseId: number,
    @ActorUserId() userId?: number,
  ): Promise<void> {
    if (userId === undefined) {
      throw new UnauthorizedException('Invalid access token subject');
    }
    await this.ratingsService.remove(courseId, userId);
  }
}
