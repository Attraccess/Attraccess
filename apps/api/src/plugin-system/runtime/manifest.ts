import { PluginPermission } from '@attraccess/plugins-backend-sdk';
import { ApiProperty } from '@nestjs/swagger';
import { PluginLicenseDeclaration } from '../license/plugin-license';
import { PluginDependency } from './dependencies';

export class PluginMainFrontend {
  @ApiProperty({
    description: 'The directory of the plugins frontend files',
    example: 'frontend',
  })
  directory: string;

  @ApiProperty({
    description: 'The entry point of the plugin, relative to the frontend directory',
    example: 'index.mjs',
  })
  entryPoint: string;

  @ApiProperty({
    description:
      "The plugin's stylesheet, relative to the frontend directory. When present, the host injects it as a <link> when the plugin loads. Plugins must bundle every CSS class they use (e.g. a Tailwind build over their own sources) — host utility classes are not a stable contract.",
    example: 'style.css',
    required: false,
  })
  styles?: string;
  @ApiProperty({
    description:
      'Sidebar route paths of the plugin that users may pin to their dashboard. Each must also be a path returned by getSidebarItems() and getRoutes().',
    example: ['/hello-world'],
    required: false,
    type: [String],
  })
  dashboardPaths?: string[];
  @ApiProperty({
    description:
      'Ids of the dashboard widgets the plugin contributes through getDashboardWidgets(). Lowercase kebab-case; a built-in widget id always wins over a clashing plugin id.',
    example: ['hello-world'],
    required: false,
    type: [String],
  })
  dashboardWidgets?: string[];
}

export class PluginMainBackend {
  @ApiProperty({
    description: 'The directory of the plugins backend files',
    example: 'backend',
  })
  directory: string;

  @ApiProperty({
    description: 'The entry point of the plugin, relative to the backend directory',
    example: 'index.mjs',
  })
  entryPoint: string;
}

export class PluginMainMigrations {
  @ApiProperty({
    description: "The directory that held the plugin's bundled database migrations in Attraccess 1.x",
    example: 'dist',
  })
  directory: string;

  @ApiProperty({
    description: 'The entry point of these migrations, relative to the migrations directory.',
    example: 'migrations.js',
  })
  entryPoint: string;
}

export class PluginMain {
  @ApiProperty({
    description: 'The frontend files of the plugin',
    example: {
      directory: 'frontend',
      entryPoint: 'index.mjs',
    },
  })
  frontend?: PluginMainFrontend;

  @ApiProperty({
    description: 'The backend file of the plugin',
    example: {
      directory: 'backend',
      entryPoint: 'src/plugin.js',
    },
  })
  backend?: PluginMainBackend;

  @ApiProperty({
    description:
      'The database migrations entry of plugins for Attraccess 1.x. A plugin that still has it is refused. A plugin declares its tables and their versioned migrations with definePluginStorage() and registers them as PluginBackendModule.storage; the host then creates the tables, runs the migrations and backs up and removes the data.',
    type: PluginMainMigrations,
    required: false,
  })
  migrations?: PluginMainMigrations;
}

export class PluginAttraccessVersion {
  @ApiProperty({
    description: 'The minimum version of the plugin',
    example: '1.0.0',
  })
  min?: string;

  @ApiProperty({
    description: 'The maximum version of the plugin',
    example: '1.0.0',
  })
  max?: string;

  @ApiProperty({
    description: 'The exact version of the plugin',
    example: '1.0.0',
  })
  exact?: string;
}

export class PluginDependencyInfo {
  @ApiProperty()
  name: string;
  @ApiProperty()
  version: string;
  @ApiProperty()
  required: boolean;
}

export class PluginManifestLicense implements PluginLicenseDeclaration {
  @ApiProperty({
    description:
      'The plugin needs a valid Attraccess license (the non-profit key counts), but no specific module. Implied by a non-empty modules list.',
    required: false,
    example: true,
  })
  required?: boolean;

  @ApiProperty({
    description:
      'License modules without which the plugin does not load at all. Plugin modules are never granted by the non-profit key.',
    type: [String],
    required: false,
    example: ['wago'],
  })
  modules?: string[];
}

export class PluginManifest {
  @ApiProperty({ type: [PluginDependencyInfo], required: false })
  dependencies?: PluginDependency[];

  @ApiProperty({
    description: 'The name of the plugin',
    example: 'plugin-name',
  })
  name: string;

  @ApiProperty({
    type: PluginMain,
  })
  main: PluginMain;

  @ApiProperty({
    description: 'The version of the plugin',
    example: '1.0.0',
  })
  version: string;

  @ApiProperty({
    type: PluginAttraccessVersion,
  })
  attraccessVersion: PluginAttraccessVersion;

  @ApiProperty({
    description: 'Host capabilities this plugin is permitted to use at runtime',
    enum: PluginPermission,
    isArray: true,
    example: [PluginPermission.EMIT_EVENTS, PluginPermission.READ_SETTINGS],
  })
  permissions: PluginPermission[];

  @ApiProperty({
    description: 'License requirements the host enforces before it loads the plugin.',
    type: PluginManifestLicense,
    required: false,
  })
  license?: PluginManifestLicense;
}

// inheritance: data shape; a loaded manifest is the declared manifest plus runtime fields.
export class LoadedPluginManifest extends PluginManifest {
  @ApiProperty({
    description: 'The directory of the plugin',
    example: 'plugin-name',
  })
  pluginDirectory: string;

  @ApiProperty({
    description: 'The id of the plugin',
    example: '123e4567-e89b-12d3-a456-426614174000',
  })
  id: string;

  @ApiProperty({
    description:
      'Backend load status: "loaded" if the plugin backend was imported successfully, "error" if it failed to load, "license_missing" if the license does not satisfy the plugin\'s license requirements (not an error: the plugin is simply not loaded), "unknown" if it has no backend or plugins are disabled.',
    enum: ['loaded', 'error', 'license_missing', 'unknown'],
    example: 'loaded',
  })
  status: 'loaded' | 'error' | 'license_missing' | 'unknown';

  @ApiProperty({
    description:
      'The error message if the plugin backend failed to load, or what the license is missing for status "license_missing". Only callers with the system.plugins.manage permission receive it; for everyone else, and otherwise, null.',
    nullable: true,
    type: String,
    example: "Cannot find module '@nestjs/common'",
  })
  error: string | null;

  @ApiProperty({
    description:
      'True when the host refused the plugin at discovery (SDK 1.x, a removed database contract, a database import in ' +
      'the bundle, invalid permissions or license block). A refused plugin has status "error", never loads and cannot ' +
      'be retried: install a compatible build or delete it. Deleting it keeps its tables.',
    example: false,
  })
  refused: boolean;

  @ApiProperty({
    description:
      'For status "license_missing": the declared license modules the license does not grant. Empty when the plugin only needs a valid license.',
    type: [String],
    required: false,
    example: ['wago'],
  })
  missingLicenseModules?: string[];
  @ApiProperty({
    description: 'Those of `missingLicenseModules` that an administrator switched off',
    type: [String],
    required: false,
    example: ['wago'],
  })
  disabledLicenseModules?: string[];
}
