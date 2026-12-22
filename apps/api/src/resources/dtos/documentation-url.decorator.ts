import { applyDecorators } from '@nestjs/common';
import { DocumentationType } from '@attraccess/application-models';
import { IsOptional, IsUrl, Matches, ValidateIf } from 'class-validator';

/**
 * A documentation link is a full http(s) address. Hosts without a dot (`http://wiki/manual`) are fine on an intranet.
 * An empty string clears the link, unless the same request asks for URL documentation.
 */
export function IsDocumentationUrl(): PropertyDecorator {
  return applyDecorators(
    IsUrl({ protocols: ['http', 'https'], require_protocol: true, require_tld: false }),
    // IsUrl also takes `https:example.com`, which a browser on an https page opens as a path of that page.
    Matches(/^https?:\/\//i, { message: '$property must start with http:// or https://' }),
    ValidateIf(
      (o: { documentationType?: DocumentationType }, value) =>
        value !== '' || o.documentationType === DocumentationType.URL,
    ),
    IsOptional(),
  );
}
