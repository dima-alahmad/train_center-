export type UserId = number;
export type UserRole = 'admin' | 'trainee';
export type UserRoles = UserRole[];
export type UserChanges = { [K in 'name' | 'email']?: string };
