import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UnauthorizedException,
  ValidationPipe,
} from '@nestjs/common';
import { ChangePasswordDto, LoginDto, RefreshTokenDto } from './auth.dto.js';
import { RegisterTraineeDto } from '../users/user.dto.js';
import { ActorUserId } from '../common/decorators/actor-role.decorator.js';
import { AllowPasswordChange } from '../common/guards/must-change-password.decorator.js';
import { Public } from '../common/guards/public.decorator.js';
import { AuthService } from './auth.service.js';

const validationPipe = new ValidationPipe({
  transform: true,
  whitelist: true,
  forbidNonWhitelisted: true,
});

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('register')
  @Public()
  @HttpCode(HttpStatus.CREATED)
  register(
    @Body(validationPipe)
    userData: RegisterTraineeDto,
  ) {
    return this.authService.register(userData);
  }

  @Post('login')
  @Public()
  @HttpCode(HttpStatus.OK)
  login(
    @Body(validationPipe)
    credentials: LoginDto,
  ) {
    return this.authService.login(credentials.email, credentials.password);
  }

  @Post('refresh')
  @Public()
  @HttpCode(HttpStatus.OK)
  refresh(
    @Body(validationPipe)
    body: RefreshTokenDto,
  ) {
    return this.authService.refresh(body.refreshToken);
  }

  @Post('logout')
  @Public()
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(
    @Body(validationPipe)
    body: RefreshTokenDto,
  ): Promise<void> {
    await this.authService.logout(body.refreshToken);
  }

  @Post('change-password')
  @HttpCode(HttpStatus.OK)
  @AllowPasswordChange()
  changePassword(
    @Body(validationPipe)
    body: ChangePasswordDto,
    @ActorUserId() userId?: number,
  ) {
    if (userId === undefined) {
      throw new UnauthorizedException('Invalid access token subject');
    }

    return this.authService.changePassword(
      userId,
      body.currentPassword,
      body.newPassword,
    );
  }
}
