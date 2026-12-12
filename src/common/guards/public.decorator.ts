import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';
const PUBLIC_ACCESS_ENABLED = true;
export const Public = () => SetMetadata(IS_PUBLIC_KEY,PUBLIC_ACCESS_ENABLED);