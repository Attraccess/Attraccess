import { CallHandler, ExecutionContext, Injectable, NestInterceptor, Optional } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Observable, tap } from 'rxjs';
import { ResourceDataChangedEvent } from './resource-data-changed.event';

/** Announces a successful write of a `:resourceId` route, for controllers whose writes emit no event of their own. */
@Injectable()
export class ResourceDataChangedInterceptor implements NestInterceptor {
  constructor(@Optional() private readonly events?: EventEmitter2) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<{ method: string; params: { resourceId?: string } }>();
    const resourceId = Number(request.params.resourceId);
    if (request.method === 'GET' || !Number.isInteger(resourceId)) return next.handle();
    return next
      .handle()
      .pipe(
        tap(() => this.events?.emit(ResourceDataChangedEvent.EVENT_NAME, new ResourceDataChangedEvent(resourceId))),
      );
  }
}
