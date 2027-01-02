import { applyDecorators } from '@nestjs/common';
import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsInt, IsOptional, IsPositive, Max } from 'class-validator';

/** PostgreSQL's integer; a larger id would fail the query instead of matching nothing. */
export const MAX_DATABASE_ID = 2_147_483_647;

/** How many ids one request may name. */
const MAX_IDS = 100;

/**
 * An optional filter on several ids, given as a repeated query parameter. An empty value is refused: without ids the
 * answer would be broader than what was asked for.
 */
export const IdListFilter = (description: string): PropertyDecorator =>
  applyDecorators(
    // One value arrives as a string, several as an array.
    Transform(({ value }) => (value === undefined ? undefined : [value].flat().map(Number))),
    IsOptional(),
    IsArray(),
    ArrayMaxSize(MAX_IDS),
    IsInt({ each: true }),
    IsPositive({ each: true }),
    Max(MAX_DATABASE_ID, { each: true }),
    ApiProperty({ type: [Number], required: false, description }),
  );
