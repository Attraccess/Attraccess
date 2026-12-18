// The HTTP devices administrators define: checked and encrypted on the way in, without secrets on the way out.
import {
  HTTP_DEVICE_PROVIDER,
  HttpDeviceDefinitionSchema,
  type HttpDeviceDefinition,
  type HttpDeviceRecord,
} from '@attraccess/application-models';
import { Inject, Injectable } from '@nestjs/common';
import { EncryptionService } from '../../encryption/encryption.service';
import { CustomDeviceAuditService, type SavedDevice } from './custom-device-audit.service';
import {
  CustomDeviceServiceBase,
  parsedDefinition,
  placed,
  type PlaceOf,
  type SealedDefinition,
} from './custom-device-service.base';
import type { HttpDeviceDto } from './dto/http-device.dto';
import { HTTP_DEVICE_STORE, type HttpDeviceStore } from './http-device-store.port';
import type { DefinitionIssue } from './model/definition-issue';
import { checkHttpDefinition } from './model/http-definition-check';
import { sealSecrets, withoutSecrets } from './model/secrets';

// inheritance: HTTP and MQTT devices share one lifecycle (saving, listing, auditing); the generic base keeps their data models apart, as the kinds differ only in their definition type.
@Injectable()
export class HttpDeviceService extends CustomDeviceServiceBase<HttpDeviceDefinition, HttpDeviceRecord, HttpDeviceDto> {
  constructor(
    @Inject(HTTP_DEVICE_STORE) store: HttpDeviceStore,
    private readonly encryption: EncryptionService,
    audit: CustomDeviceAuditService,
  ) {
    super(HTTP_DEVICE_PROVIDER, store, audit);
  }

  async sealed(
    given: unknown,
    before: HttpDeviceRecord | null,
    placeOf: PlaceOf = (path) => path,
    others: readonly DefinitionIssue[] = [],
  ): Promise<SealedDefinition<HttpDeviceDefinition>> {
    const parsed = parsedDefinition(HttpDeviceDefinitionSchema, given, placeOf, others);
    const encrypt = (value: string) => this.encryption.encrypt(value);
    const { definition, issues: missing, kept } = sealSecrets(parsed, before?.definition ?? null, encrypt);
    const issues = [...others, ...placed(placeOf, checkHttpDefinition(definition))];
    return { definition, issues, missing: placed(placeOf, missing), kept };
  }

  protected answered({ definition, ...record }: HttpDeviceRecord): HttpDeviceDto {
    return { ...record, ...withoutSecrets(definition) };
  }

  protected partsOf({ connections, states, actions }: HttpDeviceDefinition): SavedDevice['parts'] {
    return { connections: connections.length, states: states.length, events: 0, actions: actions.length };
  }
}
