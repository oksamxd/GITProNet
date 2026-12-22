import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { type SessionRequest } from '../../auth/guards/auth-session.guard';
import { SecurityContextStore } from '../context/security-context';

/**
 * Wraps the downstream route handler subscription in AsyncLocalStorage so
 * services calling `PrismaService.runForCurrentRequest()` receive the trusted
 * server-derived `RequestSecurityContext` set by `AuthSessionGuard`.
 */
@Injectable()
export class SecurityContextInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<SessionRequest>();
    const securityContext = request?.securityContext;

    if (!securityContext) {
      return next.handle();
    }

    return new Observable((subscriber) =>
      SecurityContextStore.run(securityContext, () => next.handle().subscribe(subscriber)),
    );
  }
}
