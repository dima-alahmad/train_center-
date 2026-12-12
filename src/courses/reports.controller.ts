import { Controller, Get } from '@nestjs/common';
import { Roles } from '../common/guards/roles.decorator.js';
import { ReportsService } from './reports.service.js';

@Controller('reports')
@Roles(['admin'])
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get('top-rated-courses')
  topRatedCourses() {
    return this.reportsService.topRatedCourses();
  }

  @Get('trainer-averages')
  trainerAverages() {
    return this.reportsService.trainerAverages();
  }
}
