import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { AuthController } from './auth/auth.controller.js';
import { AuthService } from './auth/auth.service.js';
import { CoursesController } from './courses/courses.controller.js';
import { CoursesService } from './courses/courses.service.js';
import { RatingsController } from './courses/ratings.controller.js';
import { RatingsService } from './courses/ratings.service.js';
import { ReportsController } from './courses/reports.controller.js';
import { ReportsService } from './courses/reports.service.js';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard.js';
import { RolesGuard } from './common/guards/roles.js';
import { ResponseEnvelopeInterceptor } from './common/interceptors/responseenvelope.interceptor.js';
import { HttpDurationInterceptor } from './common/interceptors/http-duration.interceptor.js';
import { requestMiddleware } from './common/middleware/request.middleware.js';
import { UsersController } from './users/users.controller.js';
import { UsersService } from './users/users.service.js';

@Module({
  imports: [JwtModule.register({ global: true })],
  controllers: [
    AuthController,
    UsersController,
    CoursesController,
    RatingsController,
    ReportsController,
  ],
  providers: [
    AuthService,
    UsersService,
    CoursesService,
    RatingsService,
    ReportsService,
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_INTERCEPTOR, useClass: ResponseEnvelopeInterceptor },
    { provide: APP_INTERCEPTOR, useClass: HttpDurationInterceptor },
  ],
})
export class TrainingCenterModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer
      .apply(requestMiddleware)
      .forRoutes(
        AuthController,
        CoursesController,
        RatingsController,
        ReportsController,
        UsersController,
      );
  }
}
