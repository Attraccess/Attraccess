import { registerDecorator, ValidationOptions } from 'class-validator';
import { ROLE_PATH_LIST_MAX_ENTRIES, ROLE_PATH_MAX_LENGTH } from '@attraccess/shared';

export function IsStringArrayRecord(options?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      name: 'isStringArrayRecord',
      target: object.constructor,
      propertyName,
      options: { message: `${propertyName} must be an object where every value is an array of strings`, ...options },
      validator: {
        validate(value: unknown) {
          if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
          return Object.values(value).every(
            (v) => Array.isArray(v) && (v as unknown[]).every((s) => typeof s === 'string'),
          );
        },
      },
    });
  };
}

// eslint-disable-next-line no-control-regex
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;
// lodash `get` walks inherited properties, so these segments would always resolve to "present"
const PROTOTYPE_SEGMENT = /(^|[.[\]'"])(__proto__|constructor|prototype)($|[.[\]'"])/;

/** A list entry that survives the comma-joined `simple-array` storage: non-blank, trimmed, no commas or control characters. */
export function isStoredStringEntry(entry: unknown): entry is string {
  return (
    typeof entry === 'string' &&
    entry.length > 0 &&
    entry.trim() === entry &&
    !entry.includes(',') &&
    !CONTROL_CHARACTERS.test(entry)
  );
}

export function isValidRolePath(entry: unknown): boolean {
  return isStoredStringEntry(entry) && entry.length <= ROLE_PATH_MAX_LENGTH && !PROTOTYPE_SEGMENT.test(entry);
}

/** Any list stored as a `simple-array` column: every entry must be a safe, trimmed, non-empty string without commas. */
export function IsStoredStringList(options?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      name: 'isStoredStringList',
      target: object.constructor,
      propertyName,
      options: {
        message: `${propertyName} must be an array of non-empty, trimmed strings without commas or control characters`,
        ...options,
      },
      validator: {
        validate(value: unknown) {
          return Array.isArray(value) && value.every(isStoredStringEntry);
        },
      },
    });
  };
}

/**
 * At most 20 non-blank, trimmed entries of up to 256 characters without commas (the list is stored
 * comma-separated), control characters or prototype-chain segments.
 */
export function IsRolePathList(options?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      name: 'isRolePathList',
      target: object.constructor,
      propertyName,
      options: {
        message: `${propertyName} must be an array of at most ${ROLE_PATH_LIST_MAX_ENTRIES} non-empty, trimmed strings of up to ${ROLE_PATH_MAX_LENGTH} characters without commas, control characters or prototype segments (__proto__, constructor, prototype)`,
        ...options,
      },
      validator: {
        validate(value: unknown) {
          return Array.isArray(value) && value.length <= ROLE_PATH_LIST_MAX_ENTRIES && value.every(isValidRolePath);
        },
      },
    });
  };
}

/** A single claim path (OIDC) or attribute key (SAML) of a name: a safe, trimmed, non-empty string. */
export function IsNameClaimPath(options?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      name: 'isNameClaimPath',
      target: object.constructor,
      propertyName,
      options: { message: `${propertyName} must be a trimmed, non-empty claim path`, ...options },
      validator: {
        validate(value: unknown) {
          return value === null || value === undefined || isValidRolePath(value);
        },
      },
    });
  };
}

/** Text with at least one character that is not white space. */
export function IsNotBlank(options?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      name: 'isNotBlank',
      target: object.constructor,
      propertyName,
      options: { message: `${propertyName} must not be empty`, ...options },
      validator: {
        validate: (value: unknown) => typeof value === 'string' && value.trim().length > 0,
      },
    });
  };
}

/** A certificate without its PEM markers and white space, the way it is stored. */
export function certificateBody(certificate: string): string {
  return certificate.replace(/-----(?:BEGIN|END) CERTIFICATE-----/g, '').replace(/\s+/g, '');
}

/** A certificate with content, with or without PEM markers. */
export function IsCertificate(options?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      name: 'isCertificate',
      target: object.constructor,
      propertyName,
      options: { message: `${propertyName} must contain a certificate`, ...options },
      validator: {
        validate: (value: unknown) => typeof value === 'string' && certificateBody(value).length > 0,
      },
    });
  };
}
