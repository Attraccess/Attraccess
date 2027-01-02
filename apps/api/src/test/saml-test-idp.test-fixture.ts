import { randomUUID } from 'node:crypto';
import { inflateRawSync } from 'node:zlib';
import { SignedXml } from 'xml-crypto';
import { selfSignedCertificate } from './self-signed-certificate.test-fixture';

/**
 * A SAML identity provider for tests: it reads the AuthnRequest a sign-in redirect carries and answers it with a
 * Response signed by its own certificate, the way an IdP using the HTTP-Redirect and HTTP-POST bindings does.
 * Either the assertion or the whole Response is signed, matching the two provider-form configurations.
 */
export async function createSamlTestIdp(issuer = 'https://idp.example.test') {
  const { cert, key } = await selfSignedCertificate('saml-test-idp');

  /** The AuthnRequest ID and RelayState of a redirect to the IdP. */
  function readAuthnRequest(redirectUrl: string): { id: string; relayState: string | null; xml: string } {
    const url = new URL(redirectUrl);
    const xml = inflateRawSync(Buffer.from(url.searchParams.get('SAMLRequest') ?? '', 'base64')).toString('utf8');
    const id = /\sID="([^"]+)"/.exec(xml)?.[1];
    if (!id) throw new Error('The redirect carries no AuthnRequest ID');
    return { id, relayState: url.searchParams.get('RelayState'), xml };
  }

  function sign(xml: string, element: 'Response' | 'Assertion'): string {
    const signer = new SignedXml({ privateKey: key, publicCert: cert });
    signer.signatureAlgorithm = 'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256';
    signer.canonicalizationAlgorithm = 'http://www.w3.org/2001/10/xml-exc-c14n#';
    const target = `//*[local-name(.)='${element}']`;
    signer.addReference({
      xpath: target,
      digestAlgorithm: 'http://www.w3.org/2001/04/xmlenc#sha256',
      transforms: ['http://www.w3.org/2000/09/xmldsig#enveloped-signature', 'http://www.w3.org/2001/10/xml-exc-c14n#'],
    });
    signer.computeSignature(xml, {
      location: { reference: `${target}/*[local-name(.)='Issuer']`, action: 'after' },
    });
    return signer.getSignedXml();
  }

  /**
   * A base64 SAMLResponse for the given user. `inResponseTo` goes on the Response and, unless
   * `subjectInResponseTo` says otherwise, on the assertion's SubjectConfirmationData; null leaves it out.
   */
  function respond(options: {
    audience: string;
    recipient: string;
    nameID: string;
    email: string;
    inResponseTo: string | null;
    subjectInResponseTo?: string | null;
    /** Further `<saml:Attribute>` elements, as XML. */
    attributes?: string;
    sign: 'Response' | 'Assertion';
  }): string {
    const now = new Date();
    const later = new Date(now.getTime() + 5 * 60_000).toISOString();
    const before = new Date(now.getTime() - 60_000).toISOString();
    const subjectInResponseTo =
      options.subjectInResponseTo === undefined ? options.inResponseTo : options.subjectInResponseTo;
    const attr = (name: string, value: string | null) => (value === null ? '' : ` ${name}="${value}"`);
    const xml =
      `<samlp:Response xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion"` +
      ` ID="_${randomUUID()}" Version="2.0" IssueInstant="${now.toISOString()}" Destination="${options.recipient}"` +
      `${attr('InResponseTo', options.inResponseTo)}>` +
      `<saml:Issuer>${issuer}</saml:Issuer>` +
      `<samlp:Status><samlp:StatusCode Value="urn:oasis:names:tc:SAML:2.0:status:Success"/></samlp:Status>` +
      `<saml:Assertion ID="_${randomUUID()}" Version="2.0" IssueInstant="${now.toISOString()}">` +
      `<saml:Issuer>${issuer}</saml:Issuer>` +
      `<saml:Subject><saml:NameID Format="urn:oasis:names:tc:SAML:1.1:nameid-format:unspecified">${options.nameID}</saml:NameID>` +
      `<saml:SubjectConfirmation Method="urn:oasis:names:tc:SAML:2.0:cm:bearer">` +
      `<saml:SubjectConfirmationData NotOnOrAfter="${later}" Recipient="${options.recipient}"` +
      `${attr('InResponseTo', subjectInResponseTo)}/>` +
      `</saml:SubjectConfirmation></saml:Subject>` +
      `<saml:Conditions NotBefore="${before}" NotOnOrAfter="${later}">` +
      `<saml:AudienceRestriction><saml:Audience>${options.audience}</saml:Audience></saml:AudienceRestriction>` +
      `</saml:Conditions>` +
      `<saml:AuthnStatement AuthnInstant="${now.toISOString()}" SessionIndex="_${randomUUID()}">` +
      `<saml:AuthnContext><saml:AuthnContextClassRef>urn:oasis:names:tc:SAML:2.0:ac:classes:PasswordProtectedTransport</saml:AuthnContextClassRef></saml:AuthnContext>` +
      `</saml:AuthnStatement>` +
      `<saml:AttributeStatement><saml:Attribute Name="email"><saml:AttributeValue>${options.email}</saml:AttributeValue></saml:Attribute>${options.attributes ?? ''}</saml:AttributeStatement>` +
      `</saml:Assertion></samlp:Response>`;
    return Buffer.from(sign(xml, options.sign)).toString('base64');
  }

  return { issuer, cert, readAuthnRequest, respond };
}
