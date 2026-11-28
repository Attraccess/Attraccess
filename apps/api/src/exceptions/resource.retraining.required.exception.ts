import { ResourceIntroductionRequiredException } from './resource.introduction.required.exception';

/**
 * The user was introduced, but the introduction is blocked until they are retrained. Answers exactly like a missing
 * introduction; the class tells the two apart for the release decision.
 */
export class ResourceRetrainingRequiredException extends ResourceIntroductionRequiredException {}
