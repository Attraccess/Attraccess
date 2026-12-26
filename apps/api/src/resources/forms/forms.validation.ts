import {
  DEFAULT_FORM_IMAGES,
  FormFieldType,
  MAX_FORM_IMAGES,
  MIN_FORM_IMAGES,
  formImageLimit,
} from '@attraccess/application-models';
import { BadRequestException } from '@nestjs/common';
import { z, ZodError, ZodIssueCode } from 'zod';

export const normalizeOptionalInput = (value: unknown) => {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value === 'string' && value.trim().length === 0) {
    return undefined;
  }
  return value;
};

export const textFieldValueSchema = z.custom<string>((value) => typeof value === 'string', {
  message: 'Text field values must be strings.',
});

export const numberFieldValueSchema = z
  .preprocess((value) => normalizeOptionalInput(value), z.coerce.number())
  .refine((value) => !Number.isNaN(value), { message: 'Number field values must be numeric.' })
  .transform((value) => value.toString());

export const booleanFieldValueSchema = z
  .custom<boolean | 'true' | 'false'>(
    (value) => value === true || value === false || value === 'true' || value === 'false',
    { message: 'Boolean field values must be true or false.' },
  )
  .transform((value) => (value === true || value === 'true' ? 'true' : 'false'));

export const selectFieldValueSchema = z.custom<string>((value) => typeof value === 'string', {
  message: 'Select field values must be strings.',
});

const IMAGE_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The ids of an image answer: a JSON array, or the JSON text of one (the stored form). Whether the ids are usable
 * (known, unattached, uploaded for this field and user) is checked against the store, not here.
 */
export const imageFieldValueSchema = z
  .preprocess(
    (value) => {
      if (typeof value !== 'string') {
        return value;
      }
      try {
        return JSON.parse(value) as unknown;
      } catch {
        return value;
      }
    },
    z.array(z.string().regex(IMAGE_ID_PATTERN, { message: 'Image field values must be image ids.' }), {
      message: 'Image field values must be a list of image ids.',
    }),
  )
  .transform((ids) => JSON.stringify(ids));

export const formFieldValueSchemaByType: Record<FormFieldType, z.ZodType<string>> = {
  [FormFieldType.TEXT]: textFieldValueSchema,
  [FormFieldType.NUMBER]: numberFieldValueSchema,
  [FormFieldType.BOOLEAN]: booleanFieldValueSchema,
  [FormFieldType.SELECT]: selectFieldValueSchema,
  [FormFieldType.IMAGE]: imageFieldValueSchema,
};

export const coerceOptionalNumber = (message: string) =>
  z.optional(
    z
      .preprocess((value) => normalizeOptionalInput(value), z.coerce.number().optional())
      .refine((value) => value === undefined || !Number.isNaN(value), { message }),
  );

export const coerceOptionalPositiveNumber = (message: string) =>
  z.optional(
    z
      .preprocess((value) => normalizeOptionalInput(value), z.coerce.number().optional())
      .refine((value) => value === undefined || !Number.isNaN(value), { message })
      .refine((value) => value === undefined || (value as number) > 0, { message }),
  );

export const optionalTrimmedString = z
  .preprocess((value) => {
    if (typeof value !== 'string') {
      return value;
    }
    const trimmed = value.trim();
    return trimmed.length ? trimmed : undefined;
  }, z.string())
  .optional();

export const createNumericOptionSchema = (message: string) => coerceOptionalNumber(message);

export const createPositiveNumericOptionSchema = (message: string) => coerceOptionalPositiveNumber(message);

export const textFieldOptionsSchema = z
  .object({
    placeholder: optionalTrimmedString,
    multiline: z.boolean().optional(),
  })
  .transform((value) => {
    if (value.placeholder === undefined && value.multiline === undefined) {
      return null;
    }
    return value;
  });

export const numberFieldOptionsSchema = z
  .object({
    min: createNumericOptionSchema('Number field min option must be numeric.'),
    max: createNumericOptionSchema('Number field max option must be numeric.'),
    step: createPositiveNumericOptionSchema('Number field step option must be a positive number.'),
  })
  .superRefine((value, ctx) => {
    if (value.min !== undefined && value.max !== undefined && value.min > value.max) {
      ctx.addIssue({
        code: ZodIssueCode.custom,
        message: 'Number field min option cannot be greater than max.',
        path: ['min'],
      });
    }
  })
  .transform((value) => {
    if (value.min === undefined && value.max === undefined && value.step === undefined) {
      return null;
    }
    return value;
  });

export const booleanFieldOptionsSchema = z
  .object({
    trueLabel: optionalTrimmedString,
    falseLabel: optionalTrimmedString,
  })
  .transform((value) => {
    if (value.trueLabel === undefined && value.falseLabel === undefined) {
      return null;
    }
    return value;
  });

export const MAX_SELECT_OPTIONS = 12;

export const selectOptionsArraySchema = z
  .array(
    z.preprocess((value) => {
      if (typeof value === 'string') {
        const trimmed = value.trim();
        return trimmed.length ? trimmed : undefined;
      }
      return value;
    }, z.string()),
  )
  .min(1, 'Select fields must contain at least one option.')
  .max(MAX_SELECT_OPTIONS, `Select fields can have at most ${MAX_SELECT_OPTIONS} options.`)
  .transform((value) => {
    const unique: string[] = [];
    value.forEach((option) => {
      if (!unique.includes(option)) {
        unique.push(option);
      }
    });
    return unique;
  });

export const selectFieldOptionsSchema = z
  .preprocess((value) => {
    if (value === undefined || value === null) {
      return [];
    }
    if (Array.isArray(value)) {
      return value;
    }
    if (typeof value === 'object' && Array.isArray((value as { options?: unknown }).options)) {
      return (value as { options?: unknown }).options;
    }
    return value;
  }, selectOptionsArraySchema)
  .transform((value) => (value.length ? value : null));

export const imageFieldOptionsSchema = z
  .object({
    maxImages: z.preprocess(
      (value) => {
        const normalized = normalizeOptionalInput(value) ?? DEFAULT_FORM_IMAGES;
        return typeof normalized === 'string' ? Number(normalized) : normalized;
      },
      z
        .number({ message: 'Image field maxImages option must be a whole number.' })
        .int('Image field maxImages option must be a whole number.')
        .min(MIN_FORM_IMAGES, `Image field maxImages option must be between ${MIN_FORM_IMAGES} and ${MAX_FORM_IMAGES}.`)
        .max(
          MAX_FORM_IMAGES,
          `Image field maxImages option must be between ${MIN_FORM_IMAGES} and ${MAX_FORM_IMAGES}.`,
        ),
    ),
  })
  .transform((value) => ({ maxImages: value.maxImages }));

export type FieldOptionsPayload = Record<string, unknown> | string[] | null;

export const formFieldOptionsSchemaByType: Record<FormFieldType, z.ZodType<FieldOptionsPayload>> = {
  [FormFieldType.TEXT]: textFieldOptionsSchema,
  [FormFieldType.NUMBER]: numberFieldOptionsSchema,
  [FormFieldType.BOOLEAN]: booleanFieldOptionsSchema,
  [FormFieldType.SELECT]: selectFieldOptionsSchema,
  [FormFieldType.IMAGE]: imageFieldOptionsSchema,
};

const parseWithSchema = <T>(schema: z.ZodType<T>, payload: unknown, fallbackMessage: string): T => {
  try {
    return schema.parse(payload);
  } catch (error) {
    if (error instanceof ZodError) {
      const firstIssue = error.issues[0];
      const message = firstIssue?.message ?? fallbackMessage;
      throw new BadRequestException(message);
    }
    throw error;
  }
};

export const parseFieldOptions = (type: FormFieldType, options: unknown): FieldOptionsPayload => {
  const schema = formFieldOptionsSchemaByType[type];
  if (!schema) {
    return null;
  }
  const fallbackInput = type === FormFieldType.SELECT ? [] : {};
  return parseWithSchema(schema, options ?? fallbackInput, 'Invalid field options payload.');
};

/** The limits of a number field, written as they can be typed; a missing one is not set. */
export interface NumberFieldLimits {
  min?: string;
  max?: string;
}

/** Why an answer of a form page was refused. Sent to the reader as it is (RESOURCE_USAGE_FORM_PAGE_RESULT). */
export interface FormPageError {
  fieldId: number;
  message: string;
  code: string;
  /** Only for a number outside its limits (with INVALID_NUMBER). */
  limits?: NumberFieldLimits;
}

/** A number outside the limits of its field. Carries the limits for the page result, so the reader can name them in its language. */
export class NumberOutOfLimitsException extends BadRequestException {
  constructor(
    message: string,
    readonly limits: NumberFieldLimits,
  ) {
    super(message);
  }
}

/** Every digit, a decimal point, no exponent and no grouping: what the number keypad of a reader can enter. */
const TYPED_NUMBER = new Intl.NumberFormat('en-US', { useGrouping: false, maximumFractionDigits: 20 });

/** The limits themselves are allowed; either may be missing. */
const assertWithinLimits = (value: number, options: FieldOptionsPayload | undefined): void => {
  const { min, max } = (options ?? {}) as { min?: unknown; max?: unknown };
  const limits: NumberFieldLimits = {
    ...(typeof min === 'number' ? { min: TYPED_NUMBER.format(min) } : {}),
    ...(typeof max === 'number' ? { max: TYPED_NUMBER.format(max) } : {}),
  };
  if (typeof min === 'number' && value < min) {
    throw new NumberOutOfLimitsException(`Number field values must be at least ${min}.`, limits);
  }
  if (typeof max === 'number' && value > max) {
    throw new NumberOutOfLimitsException(`Number field values must be at most ${max}.`, limits);
  }
};

export const parseFieldValue = (type: FormFieldType, rawValue: unknown, options?: FieldOptionsPayload): string => {
  const schema = formFieldValueSchemaByType[type];
  if (!schema) {
    throw new BadRequestException(`Unsupported field type ${type}`);
  }
  const fallbackMessage = (() => {
    switch (type) {
      case FormFieldType.TEXT:
        return 'Text field values must be strings.';
      case FormFieldType.NUMBER:
        return 'Number field values must be numeric.';
      case FormFieldType.BOOLEAN:
        return 'Boolean field values must be true or false.';
      case FormFieldType.SELECT:
        return 'Select field values must match one of the available options.';
      case FormFieldType.IMAGE:
        return 'Image field values must be a list of image ids.';
      default:
        return `Invalid value for field type ${type}`;
    }
  })();
  const normalized = parseWithSchema(schema, rawValue, fallbackMessage);
  if (type === FormFieldType.SELECT) {
    const allowed = Array.isArray(options) ? options : null;
    if (!allowed?.length) {
      throw new BadRequestException('Select field has no configured options.');
    }
    if (!allowed.includes(normalized)) {
      throw new BadRequestException('Select field values must match one of the available options.');
    }
  }
  if (type === FormFieldType.NUMBER) {
    assertWithinLimits(Number(normalized), options);
  }
  if (type === FormFieldType.IMAGE) {
    const ids = JSON.parse(normalized) as string[];
    const limit = formImageLimit(options);
    if (new Set(ids).size !== ids.length) {
      throw new BadRequestException('Image field values must not repeat an image.');
    }
    if (ids.length > limit) {
      throw new BadRequestException(`Image field accepts at most ${limit} image${limit === 1 ? '' : 's'}.`);
    }
  }
  return normalized;
};

/**
 * True when an answer carries no value: nothing or an empty string, and for an image field also an empty image list
 * (`[]`, as an array or as JSON). For any other field type `"[]"` is a value like any other text.
 */
export const isEmptyAnswer = (rawValue: unknown, type: FormFieldType): boolean =>
  rawValue === undefined ||
  rawValue === null ||
  rawValue === '' ||
  (type === FormFieldType.IMAGE &&
    ((Array.isArray(rawValue) && rawValue.length === 0) || (typeof rawValue === 'string' && rawValue.trim() === '[]')));

export const fieldOptionsSchemas = formFieldOptionsSchemaByType;
export const fieldValueSchemas = formFieldValueSchemaByType;
