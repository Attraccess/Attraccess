import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac } from 'crypto';
import { deriveKey, LABELS } from '../../scripts/lib/main-secret.mjs';
import { mainSecretOf } from '../main-secret/main-secret';

@Injectable()
export class TokenHashService {
  private readonly cachedKeys = new Map<string, Buffer>();

  constructor(private readonly configService: ConfigService) {}

  private getHashKey(context = 'session'): Buffer {
    const cached = this.cachedKeys.get(context);
    if (cached) {
      return cached;
    }

    const key = deriveKey(mainSecretOf(this.configService), LABELS.tokenHash(context));
    this.cachedKeys.set(context, key);
    return key;
  }

  hashToken(token: string): string {
    if (typeof token !== 'string' || token.length === 0) {
      throw new TypeError('hashToken: token must be a non-empty string');
    }

    const key = this.getHashKey();
    return createHmac('sha256', key).update(token, 'utf8').digest('base64url');
  }

  hashApiToken(token: string): string {
    if (typeof token !== 'string' || token.length === 0) {
      throw new TypeError('hashApiToken: token must be a non-empty string');
    }
    return createHmac('sha256', this.getHashKey('api')).update(token, 'utf8').digest('base64url');
  }

  /** Self-service and admin-issued two-factor recovery codes. The server CLI derives the same key (ATT-1471). */
  hashRecoveryCode(code: string): string {
    if (typeof code !== 'string' || code.length === 0) {
      throw new TypeError('hashRecoveryCode: code must be a non-empty string');
    }
    return createHmac('sha256', this.getHashKey('recovery')).update(code, 'utf8').digest('base64url');
  }

  /** MCP OAuth tokens, authorization codes and authorization request ids. */
  hashMcpToken(token: string): string {
    if (typeof token !== 'string' || token.length === 0) {
      throw new TypeError('hashMcpToken: token must be a non-empty string');
    }
    return createHmac('sha256', this.getHashKey('mcp')).update(token, 'utf8').digest('base64url');
  }
}
