import { Injectable, SetMetadata, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

export const IS_PUBLIC = 'isPublic';
export const ROLES = 'roles';

/** Lets requests without a token through the global guard. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Limits a route to users with one of the roles. */
export const Roles = (...roles: string[]) => SetMetadata(ROLES, roles);

// The global guard. The token is the user's role, which is all the fixture needs; a
// missing token or role is rejected with Nest's 403.
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC, targets) === true) {
      return true;
    }
    const role = context.switchToHttp().getRequest<{ headers: Record<string, string | undefined> }>().headers.authorization;
    const roles = this.reflector.getAllAndOverride<string[] | undefined>(ROLES, targets);
    return role !== undefined && (roles === undefined || roles.includes(role));
  }
}
