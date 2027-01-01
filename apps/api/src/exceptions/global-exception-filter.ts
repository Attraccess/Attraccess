import type { ExceptionFilter } from '@nestjs/common';
import type { HttpAdapterHost } from '@nestjs/core';
import { PersistenceErrorFilter } from './persistence-error.filter';
import { PersistenceReadOnlyFilter } from './persistence-read-only.filter';
import { ValkeyUnavailableFilter } from './valkey-unavailable.filter';

/** The application's global exception handling, also for a route filter that leaves an exception to it. */
export function createGlobalExceptionFilter(adapterHost: HttpAdapterHost): ExceptionFilter {
  return new ValkeyUnavailableFilter(new PersistenceErrorFilter(new PersistenceReadOnlyFilter(adapterHost)));
}
