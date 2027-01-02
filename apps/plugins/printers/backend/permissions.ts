import { definePluginPermissions } from '@attraccess/plugins-backend-sdk';

export const PRINTERS_PERMISSIONS = definePluginPermissions({
  category: { en: '3D Printers', de: '3D-Drucker' },
  permissions: [
    {
      key: 'printers.manage',
      label: { en: 'Manage 3D printers', de: '3D-Drucker verwalten' },
      description: {
        en: 'Add printers, change their credentials and settings, see all files and test their actions.',
        de: 'Drucker hinzufügen, Zugangsdaten und Einstellungen ändern, alle Dateien sehen und Aktionen testen.',
      },
      defaultRoles: ['resource-manager', 'system-admin', 'administrator'],
    },
  ],
});

export const MANAGE_PRINTERS = PRINTERS_PERMISSIONS.keys['printers.manage'];
