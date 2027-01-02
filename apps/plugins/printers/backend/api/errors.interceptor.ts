// Turns the plugin's refusals into HTTP answers with a stable `code`.
import {
  HttpException,
  Injectable,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import { catchError, throwError, type Observable } from 'rxjs';
import { failureStatus, failureText, PrinterFailure } from '../control/failure';
import { PrinterError } from '../drivers/contract';
import { PrinterInputError } from '../printers/input-error';

const INPUT_STATUS = {
  invalid: 400,
  duplicate: 409,
  assigned: 409,
  resource_missing: 400,
  missing: 404,
  connection: 422,
} as const;

export function toHttpException(error: unknown): unknown {
  if (error instanceof PrinterFailure) {
    const text = failureText(error.code, error.values);
    return new HttpException(
      { message: text.en, code: error.code, text, ...(error.help ? { help: error.help } : {}) },
      failureStatus(error.code),
    );
  }
  if (error instanceof PrinterInputError)
    return new HttpException(
      { message: error.message, code: error.code, text: error.text, result: error.test?.result },
      INPUT_STATUS[error.code],
    );
  if (error instanceof PrinterError) {
    const text = { en: 'The printer could not be asked.', de: 'Der Drucker konnte nicht abgefragt werden.' };
    return new HttpException({ message: text.en, code: error.code, text }, 502);
  }
  return error;
}

@Injectable()
export class PrinterErrorsInterceptor implements NestInterceptor {
  intercept(_context: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(catchError((error) => throwError(() => toHttpException(error))));
  }
}
