import { ValidateIf } from 'class-validator';

/**
 * For partial updates: a missing property is left alone, any sent value is validated. Unlike `@IsOptional()`, this does
 * not let `null` past the other validators.
 */
export function IsOptionalButNotNull(): PropertyDecorator {
  return ValidateIf((_, value) => value !== undefined);
}
