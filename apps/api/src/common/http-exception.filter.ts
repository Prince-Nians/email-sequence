import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import { ERROR_CODES, type ApiErrorBody, type ErrorCode } from '@niansmail/shared';

/** Structural check: the shared package and the API may each load their own copy of zod. */
function isZodError(e: unknown): e is { issues: { path: (string | number)[]; message: string }[] } {
  return typeof e === 'object' && e !== null && (e as { name?: string }).name === 'ZodError' && Array.isArray((e as { issues?: unknown }).issues);
}

const STATUS_TO_CODE: Record<number, ErrorCode> = {
  400: 'VALIDATION_ERROR',
  401: 'UNAUTHENTICATED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  429: 'RATE_LIMITED',
  503: 'UNAVAILABLE',
};

/** Normalizes every failure into the documented error envelope. Never leaks stack traces. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Exceptions');

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const req = ctx.getRequest<{ id?: string }>();
    const res = ctx.getResponse<{ status: (n: number) => { json: (b: unknown) => void } }>();

    let code: ErrorCode = 'INTERNAL';
    let message = 'Something went wrong. Please try again.';
    let details: unknown;

    if (isZodError(exception)) {
      code = 'VALIDATION_ERROR';
      message = 'The request is invalid.';
      details = exception.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
    } else if (exception instanceof HttpException) {
      const status = exception.getStatus();
      code = STATUS_TO_CODE[status] ?? (status >= 500 ? 'INTERNAL' : 'VALIDATION_ERROR');
      if (status < 500 || status === 503) message = exception.message; // 503 messages are written for the user; other 5xx stay generic
      // A route may attach structured details (for example which mail protocol failed) for the client to show.
      const res = exception.getResponse();
      if (status < 500 && typeof res === 'object' && res !== null && 'details' in res) details = (res as { details: unknown }).details;
    } else {
      this.logger.error({ err: exception, requestId: req.id }, 'Unhandled exception');
    }

    const body: ApiErrorBody = {
      error: { code, message, details, requestId: req.id ? String(req.id) : undefined },
    };
    res.status(ERROR_CODES[code]).json(body);
  }
}
