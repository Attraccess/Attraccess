import { ServeStaticModuleOptions } from '@nestjs/serve-static';
import type { ServerResponse } from 'http';
import { extname } from 'path';
import { serverSettings } from '../settings/server-settings';

/** The only extensions the CDN serves with their own type; every stored upload is one of these pictures. */
const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp']);

/** Lets a CDN file show as a picture, never run as a page: no scripts, no plugins, no forms, a unique origin. */
export const CDN_CONTENT_SECURITY_POLICY =
  "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox";

/**
 * Headers of every CDN response. The browser may not guess a type (nosniff), and the sandbox policy applies if a file
 * is opened as a page anyway. Anything that is not a picture by its extension (older uploads kept the client's
 * extension, some have none, sidecar JSON) is sent as an opaque download. send calls this before it derives the type
 * from the extension and keeps a Content-Type that is already set.
 */
export function setCdnHeaders(res: ServerResponse, filePath: string): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', CDN_CONTENT_SECURITY_POLICY);
  if (IMAGE_EXTENSIONS.has(extname(filePath).toLowerCase())) {
    // Every upload gets a new random name, so a kept copy never goes stale.
    const seconds = Math.round(serverSettings().imageCacheMaxAgeDays * 24 * 60 * 60);
    res.setHeader('Cache-Control', `public, max-age=${seconds}`);
  } else {
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', 'attachment');
  }
}

// Excluding every path under the mount keeps serve-static's index.html fallback from
// answering requests for missing files: its 404 echoes the absolute path of the index file.
// serve-static matches excludes against the raw request target, so the absolute form
// (`GET http://host/cdn/...`, even with an empty host, which Express still routes to the mount)
// needs its own pattern.
// The CDN holds uploaded files only, never directory indexes. With `index` on, an absolute-form
// directory request with an empty host (`GET http:///cdn/`) reaches send without a path, which
// throws and answers 500. Without `redirect`, a directory without its trailing slash (`/cdn`) is not
// redirected to the directory either, so it gets the router's 404 like any other missing file.
export function cdnServeStaticOptions(rootPath: string, serveRoot: string): ServeStaticModuleOptions {
  return {
    rootPath,
    serveRoot,
    serveStaticOptions: { index: false, redirect: false, setHeaders: setCdnHeaders },
    exclude: [`${serveRoot}/{*path}`, `{:scheme\\://{:authority}}${serveRoot}/{*path}`],
  };
}
