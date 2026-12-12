import { SetMetadata } from '@nestjs/common';

export const MUST_CHANGE_PASSWORD_KEY = 'mustChangePassword';
const ENABLED_FOR_PASSWORD_CHANGE = true;
export const AllowPasswordChange = () =>
  SetMetadata(MUST_CHANGE_PASSWORD_KEY, ENABLED_FOR_PASSWORD_CHANGE);
