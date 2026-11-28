import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import type { Request } from 'express';
@Injectable()
export class IndividualGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    const user = context.switchToHttp().getRequest<Request>().auth?.user;
    if (user?.accountType !== 'INDIVIDUAL') throw new ForbiddenException('Manage this account through EduPortal');
    return true;
  }
}
