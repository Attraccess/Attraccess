// The connection to the slicer sidecar and the limits of slicing. The deployment can provide the connection in the
// API's environment (`SLICER_SIDECAR_URL` and `SLICER_SIDECAR_AUTH_TOKEN` or `..._FILE`); it then wins and is locked.
import { Inject, Injectable, Optional } from '@nestjs/common';
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { isLoopbackHost, SERVICE_TOKEN_PATTERN } from '@attraccess/sidecar-transport';
import { readFileSync } from 'node:fs';
import { PrinterFailure } from '../control/failure';
import { PLUGIN_CONTEXT } from '../constants';
import { PrinterStore } from '../printers/store';
import { DEFAULT_CONCURRENCY, DEFAULT_MAX_MODEL_MB, DEFAULT_RETENTION_DAYS, DEFAULT_TIMEOUT_MINUTES } from './limits';

export interface SlicerLimits {
  concurrency: number;
  timeoutMinutes: number;
  maxModelMb: number;
  /** Null: keep unused models for ever. */
  retentionDays: number | null;
}

export interface SlicerConnection {
  url: string;
  token: string;
}

export interface SlicerSettingsView extends SlicerLimits {
  url: string | null;
  tokenConfigured: boolean;
  source: 'deployment' | 'settings';
  /** With `deployment`: what is wrong with the environment, naming variables only. */
  deploymentProblem: string | null;
}

export interface Deployment {
  url: string | null;
  token: string | null;
  problem: string | null;
}

export const SLICER_DEPLOYMENT = Symbol('PRINTERS_SLICER_DEPLOYMENT');

/** A normalised sidecar address, or null. Plain http only to this computer: the token travels with every request. */
export function sidecarUrl(value: string): string | null {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return null;
  }
  if (url.username || url.password || url.search || url.hash) return null;
  if (url.protocol === 'http:' ? !isLoopbackHost(url.hostname.replace(/^\[|\]$/g, '')) : url.protocol !== 'https:')
    return null;
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
}

/** Null when the deployment provides nothing. A wrong variable becomes `problem`; values are never repeated. */
export function readDeployment(
  env: Record<string, string | undefined> = process.env,
  readFile: (path: string) => string = (path) => readFileSync(path, 'utf8'),
): Deployment | null {
  const value = (name: string) => env[name]?.trim() || null;
  const address = value('SLICER_SIDECAR_URL');
  const inline = value('SLICER_SIDECAR_AUTH_TOKEN');
  const file = value('SLICER_SIDECAR_AUTH_TOKEN_FILE');
  if (!address || (!inline && !file)) return null;
  const url = sidecarUrl(address);
  const broken = (problem: string): Deployment => ({ url, token: null, problem });
  if (!url) return broken('SLICER_SIDECAR_URL: must be an https URL, or http to this computer.');
  if (inline && file) return broken('Set only one of SLICER_SIDECAR_AUTH_TOKEN and SLICER_SIDECAR_AUTH_TOKEN_FILE.');
  let token = inline;
  if (file) {
    try {
      token = readFile(file).trim();
    } catch {
      return broken('SLICER_SIDECAR_AUTH_TOKEN_FILE: the file cannot be read.');
    }
  }
  if (!token || !SERVICE_TOKEN_PATTERN.test(token)) {
    const name = file ? 'SLICER_SIDECAR_AUTH_TOKEN_FILE' : 'SLICER_SIDECAR_AUTH_TOKEN';
    return broken(`${name}: the token must be 32-512 printable ASCII characters, without spaces.`);
  }
  return { url, token, problem: null };
}

export interface SlicerSettingsInput {
  url?: string | null;
  token?: string;
  concurrency?: number;
  timeoutMinutes?: number;
  maxModelMb?: number;
  retentionDays?: number | null;
}

@Injectable()
export class SlicerSettings {
  private readonly deployment: Deployment | null;

  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(PrinterStore) private readonly store: PrinterStore,
    @Optional() @Inject(SLICER_DEPLOYMENT) deployment?: Deployment | null,
  ) {
    this.deployment = deployment ?? null;
  }

  private row() {
    return this.store.tables.slicerSettings.get(1);
  }

  async limits(): Promise<SlicerLimits> {
    const row = await this.row();
    return row
      ? {
          concurrency: row.concurrency,
          timeoutMinutes: row.timeoutMinutes,
          maxModelMb: row.maxModelMb,
          retentionDays: row.retentionDays,
        }
      : {
          concurrency: DEFAULT_CONCURRENCY,
          timeoutMinutes: DEFAULT_TIMEOUT_MINUTES,
          maxModelMb: DEFAULT_MAX_MODEL_MB,
          retentionDays: DEFAULT_RETENTION_DAYS,
        };
  }

  async view(): Promise<SlicerSettingsView> {
    const limits = await this.limits();
    if (this.deployment)
      return {
        ...limits,
        url: this.deployment.url,
        tokenConfigured: this.deployment.token !== null,
        source: 'deployment',
        deploymentProblem: this.deployment.problem,
      };
    const row = await this.row();
    return {
      ...limits,
      url: row?.url ?? null,
      tokenConfigured: !!row?.credential,
      source: 'settings',
      deploymentProblem: null,
    };
  }

  /** Whether a slicer is set up at all. Without one, nothing about slicing is shown to members. */
  async configured(): Promise<boolean> {
    if (this.deployment) return true;
    const row = await this.row();
    return !!row?.url && !!row.credential;
  }

  /** Null when no slicer is set up. Throws when what is set up cannot be used. */
  async connection(): Promise<SlicerConnection | null> {
    if (this.deployment) {
      const { url, token } = this.deployment;
      if (!url || !token) throw new PrinterFailure('slicer_settings');
      return { url, token };
    }
    const row = await this.row();
    if (!row?.url || !row.credential) return null;
    try {
      return { url: row.url, token: this.context.secrets.decrypt(row.credential) };
    } catch {
      throw new PrinterFailure('slicer_settings');
    }
  }

  /** Saves what `input` names. An address of null removes the connection. */
  async save(input: SlicerSettingsInput): Promise<void> {
    const row = await this.row();
    let url = row?.url ?? null;
    let credential = row?.credential ?? null;
    if (input.url !== undefined || input.token !== undefined) {
      if (this.deployment) throw new PrinterFailure('slicer_locked');
      if (input.url === null) {
        url = null;
        credential = null;
      } else {
        const next = input.url === undefined ? url : sidecarUrl(input.url);
        if (!next) throw new PrinterFailure('slicer_url');
        // The stored token is only ever sent to the address it was entered for.
        if (input.token === undefined && !credential) throw new PrinterFailure('slicer_token_missing');
        if (input.token === undefined && next !== url) throw new PrinterFailure('slicer_token');
        if (input.token !== undefined) {
          if (!SERVICE_TOKEN_PATTERN.test(input.token)) throw new PrinterFailure('slicer_token_format');
          credential = this.context.secrets.encrypt(input.token);
        }
        url = next;
      }
    }
    const limits = await this.limits();
    await this.store.tables.slicerSettings.upsert(
      {
        id: 1,
        url,
        credential,
        concurrency: input.concurrency ?? limits.concurrency,
        timeoutMinutes: input.timeoutMinutes ?? limits.timeoutMinutes,
        maxModelMb: input.maxModelMb ?? limits.maxModelMb,
        retentionDays: input.retentionDays === undefined ? limits.retentionDays : input.retentionDays,
      },
      { conflictOn: ['id'] },
    );
  }
}
