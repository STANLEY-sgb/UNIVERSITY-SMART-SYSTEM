import { CallHandler, ConflictException, ExecutionContext, Injectable, NestInterceptor, UnprocessableEntityException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Observable, from, lastValueFrom } from 'rxjs';
import type { Request } from 'express';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthUser } from './decorators';

const KEY = /^[A-Za-z0-9_-]{16,64}$/;
const WRITE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const KEEP_MS = 7 * 24 * 3600_000;

/**
 * Makes a signed-in person's write safe to repeat. The console queues changes made offline and sends each one with an
 * Idempotency-Key until it gets an answer; if the first attempt reached the server but the answer was lost, the repeat
 * returns the stored answer instead of applying the change twice. Requests without the header behave as before.
 */
@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  constructor(private readonly prisma: PrismaService) {}

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = ctx.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    const key = req.headers['idempotency-key'];
    if (!WRITE.has(req.method) || typeof key !== 'string' || !req.user) return next.handle();
    if (!KEY.test(key)) throw new UnprocessableEntityException({ code: 'BAD_IDEMPOTENCY_KEY', message: 'Idempotency-Key must be 16-64 letters, digits, - or _' });
    return from(this.run(req, req.user.id, key, next));
  }

  private async run(req: Request, userId: string, key: string, next: CallHandler): Promise<unknown> {
    const path = req.originalUrl.split('?')[0]!;
    try {
      await this.prisma.idempotencyKey.create({ data: { userId, key, method: req.method, path } });
    } catch (e) {
      if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')) throw e;
      const prior = await this.prisma.idempotencyKey.findUnique({ where: { userId_key: { userId, key } } });
      if (!prior || prior.method !== req.method || prior.path !== path) {
        throw new UnprocessableEntityException({ code: 'IDEMPOTENCY_KEY_REUSED', message: 'This Idempotency-Key was used for a different request' });
      }
      if (prior.statusCode === null) throw new ConflictException({ code: 'REQUEST_IN_PROGRESS', message: 'The same change is still being processed. Try again shortly.' });
      return prior.body ?? undefined; // already applied: same answer, nothing changes
    }
    try {
      const body = await lastValueFrom(next.handle(), { defaultValue: undefined });
      await this.prisma.idempotencyKey.update({
        where: { userId_key: { userId, key } },
        data: { statusCode: 200, body: body === undefined ? Prisma.JsonNull : (JSON.parse(JSON.stringify(body)) as Prisma.InputJsonValue) },
      });
      if (Math.random() < 0.05) void this.prisma.idempotencyKey.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - KEEP_MS) } } }).catch(() => undefined);
      return body;
    } catch (e) {
      // a refused change (validation, permission, conflict) was not applied: free the key so a corrected retry can run
      await this.prisma.idempotencyKey.delete({ where: { userId_key: { userId, key } } }).catch(() => undefined);
      throw e;
    }
  }
}
