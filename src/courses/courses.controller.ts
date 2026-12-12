import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UnauthorizedException,
  ValidationPipe,
} from '@nestjs/common';
import {
  CourseListQueryDto,
  CreateCourseDto,
  MarkAttendanceDto,
  UpdateCourseDto,
} from './course.dto.js';
import { CoursesService } from './courses.service.js';
import { DbIntPipe } from '../common/pipes/strict-positive-int.pipe.js';
import { Public } from '../common/guards/public.decorator.js';
import { Roles } from '../common/guards/roles.decorator.js';
import { ActorUserId } from '../common/decorators/actor-role.decorator.js';

const validationPipe = new ValidationPipe({
  transform: true,
  whitelist: true,
  forbidNonWhitelisted: true,
});

@Controller('courses')
export class CoursesController {
  constructor(private readonly coursesService: CoursesService) {}

  @Get()
  @Public()
  findMany(@Query(validationPipe) query: CourseListQueryDto) {
    return this.coursesService.findMany(query);
  }

  @Get(':id')
  @Public()
  findById(@Param('id', DbIntPipe) id: number) {
    return this.coursesService.findById(id);
  }

  @Post()
  @Roles(['admin'])
  create(@Body(validationPipe) body: CreateCourseDto) {
    return this.coursesService.create(body);
  }

  @Patch(':id')
  @Roles(['admin'])
  update(
    @Param('id', DbIntPipe) id: number,
    @Body(validationPipe) body: UpdateCourseDto,
  ) {
    return this.coursesService.update(id, body);
  }

  @Delete(':id')
  @Roles(['admin'])
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Param('id', DbIntPipe) id: number): Promise<void> {
    await this.coursesService.remove(id);
  }

  @Post(':id/attendance')
  @Roles(['admin'])
  @HttpCode(HttpStatus.OK)
  markAttendance(
    @Param('id', DbIntPipe) id: number,
    @Body(validationPipe) body: MarkAttendanceDto,
  ) {
    return this.coursesService.markAttendance(id, body);
  }

  @Post(':id/enrollment')
  @Roles(['trainee'])
  @HttpCode(HttpStatus.CREATED)
  enroll(@Param('id', DbIntPipe) id: number, @ActorUserId() userId?: number) {
    if (userId === undefined) {
      throw new UnauthorizedException('Invalid access token subject');
    }
    return this.coursesService.enroll(id, userId);
  }
}
