// The HTTP devices administrators define: checked and encrypted on the way in, without secrets on the way out.
import {
  HTTP_DEVICE_PROVIDER,
  HttpDeviceDefinitionSchema,
  type HttpDeviceDefinition,
} from '@attraccess/application-models';
import { Inject, Injectable } from '@nestjs/common';
import type { AuditActor } from '../../audit/recorder/audit-event';
import { EncryptionService } from '../../encryption/encryption.service';
import { CustomDeviceAuditService, type SavedDevice } from './custom-device-audit.service';
import {
  CustomDeviceLifecycle,
  parsedDefinition,
  placed,
  type PlaceOf,
  type SealedDefinition,
} from './custom-device-lifecycle';
import type { HttpDeviceDto } from './dto/http-device.dto';
import { HTTP_DEVICE_STORE, type HttpDeviceRecord, type HttpDeviceStore } from './http-device-store.port';
import type { DefinitionIssue } from './model/definition-issue';
import { checkHttpDefinition } from './model/http-definition-check';
import { sealSecrets, withoutSecrets } from './model/secrets';

const NO_SUCH_FIELD = {
  message: 'An HTTP device has no such field.',
  messageDe: 'Ein HTTP-Gerät hat dieses Feld nicht.',
};

/** The device as the API answers it, without secrets. */
const answeredHttp = ({ definition, ...record }: HttpDeviceRecord): HttpDeviceDto => ({
  ...record,
  ...withoutSecrets(definition),
});

const httpPartsOf = ({ connections, states, actions }: HttpDeviceDefinition): SavedDevice['parts'] => ({
  connections: connections.length,
  states: states.length,
  events: 0,
  actions: actions.length,
});

@Injectable()
export class HttpDeviceService {
  private readonly lifecycle: CustomDeviceLifecycle<HttpDeviceDefinition, HttpDeviceDto>;

  constructor(
    @Inject(HTTP_DEVICE_STORE) store: HttpDeviceStore,
    private readonly encryption: EncryptionService,
    audit: CustomDeviceAuditService,
  ) {
    this.lifecycle = new CustomDeviceLifecycle({
      key: HTTP_DEVICE_PROVIDER,
      store,
      audit,
      answered: answeredHttp,
      partsOf: httpPartsOf,
      sealed: (given, before, placeOf, others) => this.sealed(given, before, placeOf, others),
    });
  }

  /** Tells the ID of every device that was created, changed or deleted. */
  onChange(listener: (id: string) => void): () => void {
    return this.lifecycle.onChange(listener);
  }

  records(): Promise<HttpDeviceRecord[]> {
    return this.lifecycle.records();
  }

  record(id: string): Promise<HttpDeviceRecord | null> {
    return this.lifecycle.record(id);
  }

  list(): Promise<HttpDeviceDto[]> {
    return this.lifecycle.list();
  }

  get(id: string): Promise<HttpDeviceDto> {
    return this.lifecycle.get(id);
  }

  create(name: string, given: unknown, actor: AuditActor): Promise<HttpDeviceDto> {
    return this.lifecycle.create(name, given, actor);
  }

  update(id: string, name: string, given: unknown, actor: AuditActor): Promise<HttpDeviceDto> {
    return this.lifecycle.update(id, name, given, actor);
  }

  /** Only the name; the definition stays as it is, secrets included. */
  rename(id: string, name: string, actor: AuditActor): Promise<void> {
    return this.lifecycle.rename(id, name, actor);
  }

  /** Through the device pages (`DELETE /devices/:provider/:deviceId`), which found the device under its own kind. */
  remove(id: string, actor: AuditActor): Promise<void> {
    return this.lifecycle.remove(id, actor);
  }

  /** A definition ready to be used, what is wrong with it, and the secrets that are missing. Throws when it is none. */
  async sealed(
    given: unknown,
    before: HttpDeviceRecord | null,
    placeOf: PlaceOf = (path) => path,
    others: readonly DefinitionIssue[] = [],
  ): Promise<SealedDefinition<HttpDeviceDefinition>> {
    const parsed = parsedDefinition(HttpDeviceDefinitionSchema, given, placeOf, others, NO_SUCH_FIELD);
    const encrypt = (value: string) => this.encryption.encrypt(value);
    const { definition, issues: missing, kept } = sealSecrets(parsed, before?.definition ?? null, encrypt);
    const issues = [...others, ...placed(placeOf, checkHttpDefinition(definition))];
    return { definition, issues, missing: placed(placeOf, missing), kept };
  }
}
