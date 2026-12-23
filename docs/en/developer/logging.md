# API log destinations

<!-- llms-description: How the API routes logs to destinations with RoutedLogger, including registering a driver and startup ownership. -->

The API writes its log to one or several **destinations**: the console, a file, or a destination you add. Services and plugins do not notice any of this. They use the ordinary `Logger` from `@nestjs/common`.

```mermaid
flowchart LR
  accTitle: The way of a log entry from a service to its destinations
  S[Service or plugin<br>Logger] --> R[RoutedLogger<br>filters by level] --> W[Winston<br>hands out copies]
  W --> C[console]
  W --> F[file]
  W --> X[your driver]
```

Which destinations are used is set with environment variables, see [API Application Logs](installation/environment-variables.md#api-application-logs).

`RoutedLogger` extends Nest's `ConsoleLogger`, so arguments and levels behave exactly as in Nest. It passes messages on intact, together with context, level, ISO timestamp and stack. Winston distributes and buffers them:

- **console** uses Winston Console with Nest's formatting. `error` and `fatal` go to stderr.
- **file** appends UTF-8 text without colors to a file. It reports write errors and waits for open writes on shutdown.

## Register a driver

Implement `LogDestinationDriver` in `apps/api/src/logging/log-destinations.ts` (or a separate driver file) and add a name to `defaultLogDrivers`. `configure(env, cwd)` validates only that driver's options and returns a factory creating a standard `winston-transport` instance. It runs only when the driver is selected. Validation must throw actionable configuration errors before opening resources; the returned factory owns IO and formatting.

```ts
import Transport from 'winston-transport';
import { LogDestinationDriver, RoutedLogEntry } from './log-destinations';

// Example driver; a production driver can return any compatible transport.
const exampleDriver: LogDestinationDriver = {
  configure(env) {
    const endpoint = env.LOG_EXAMPLE_ENDPOINT?.trim();
    if (!endpoint) throw new Error('LOG_EXAMPLE_ENDPOINT is required for example.');
    return () =>
      new Transport({
        log(info: RoutedLogEntry, callback) {
          // Deliver info to endpoint. Acknowledge after delivery/buffering;
          // emit transport "error" for failures. Keep raw object messages intact.
          callback();
        },
        close() {
          /* release destination resources */
        },
      });
  },
};

// In the registry: example: exampleDriver
// Environment: LOG_DESTINATIONS=console,example
```

Each entry contains `message`, Nest `level` (`log`, `warn`, `error`, `debug`, `verbose`, `fatal`), `context`, `timestamp` (ISO), `displayTimestamp` (Nest console timestamp), optional `stack`, and `printStack`. Variadic messages produce separate entries, just as Nest prints separate lines; `printStack` identifies the final entry so a readable driver prints a supplied stack once. An Error message retains the Error object and its details. Do not reinterpret an object's `message` or `level` as routing metadata. Drivers own destination formatting. The router applies Nest filtering before Winston, and configures transports to admit all remaining Nest levels; do not add another Winston threshold.

Use the Writable `_final(callback)` hook to finish queued writes before acknowledging shutdown, and `close()` to release resources. Emit `error` on operational failures. The router disables a failed transport, emits one emergency stderr diagnostic per destination, and guards synchronous transport/format/lifecycle exceptions. Transports should neither replace Nest's global logger nor close shared transports from service/plugin lifecycle hooks.

## Startup and ownership

The bootstrap attaches Nest's log buffer before its first entry. After the minimal config context loads `.env`, process logging initializes once and Nest flushes the buffer once. All later contexts share it. Plugin configuration/migrations still precede the AppModule import. Only the final application includes `withLoggingLifecycle`, whose shutdown hook awaits transport completion; closing temporary contexts never owns shared drivers. The main startup error handler flushes to the emergency console if routing does not yet exist, or drains the configured logger before exiting.
