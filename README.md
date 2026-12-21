# php1-wasm

[![NPM Version](https://img.shields.io/npm/v/php1wasm)](https://www.npmjs.com/package/php1wasm)
[![NPM Downloads](https://img.shields.io/npm/dm/php1wasm)](https://www.npmjs.com/package/php1wasm)
[![NPM Unpacked Size](https://img.shields.io/npm/unpacked-size/php1wasm)](https://www.npmjs.com/package/php1wasm)
[![TypeScript Types](https://img.shields.io/npm/types/php1wasm)](https://www.npmjs.com/package/php1wasm)
[![License](https://img.shields.io/npm/l/php1wasm)](./LICENSE)
[![Deploy to GitHub Pages](https://github.com/zonuexe/php1-wasm/actions/workflows/deploy.yml/badge.svg)](https://github.com/zonuexe/php1-wasm/actions/workflows/deploy.yml)

**PHP Tools 1.08** (Personal Home Page Tools, 1995) compiled to WebAssembly (`wasm32-wasi`) and rendered in the browser.

- **Live Demo:** https://zonuexe.github.io/php1-wasm/
- **Standalone Home Page:** https://zonuexe.github.io/php1-wasm/homepage.html
- **npm Package:** [php1wasm](https://www.npmjs.com/package/php1wasm)

## Installation & Usage

```bash
npm install php1wasm
```

```ts
import { PhpWasmRuntime, LocalStorageCounterStorage } from "php1wasm";

const runtime = new PhpWasmRuntime(
  {
    "index.html": "<h1>Visits: <!--$total--></h1><p>Updated: <!--$modtime--></p>",
  },
  {
    counterStorage: new LocalStorageCounterStorage(),
  }
);

const { html } = await runtime.render({ target: "index.html" });
```

`phpl.wasm` is bundled at `php1wasm/phpl.wasm` and loaded relative to `import.meta.url` by default. You can override this with `wasmUrl` (custom URL/CDN) or `wasmModule` (pre-compiled `WebAssembly.Module`), e.g. in Node.js:

```ts
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { PhpWasmRuntime } from "php1wasm";

const wasmPath = fileURLToPath(import.meta.resolve("php1wasm/phpl.wasm"));
const wasmModule = await WebAssembly.compile(await readFile(wasmPath));
const runtime = new PhpWasmRuntime(
  { "index.html": "<p>PHP <!--$version--></p>" },
  { wasmModule }
);
```

## Example Template

PHP 1.08 uses HTML comment-style tags instead of `<?php ... ?>`:

```html
<!DOCTYPE html>
<html>
<head>
  <title>PHP <!--$version--></title>
</head>
<body>
  <h1>Hello, <!--$name-->!</h1>
  <p>Total visits: <!--$total--> (Today: <!--$today-->)</p>
  <p>Last access: <!--$lasttime--> by <!--$lastuser--></p>
  <p>Last updated: <!--$modtime--></p>
  <p>Browser: <!--$short_browser--></p>
</body>
</html>
```

POST form fields (e.g. `name`, `email`, `message`) are substituted into `<!--$name-->`, `<!--$email-->`, `<!--$message-->` by `phpl.wasm` using an in-memory `/public_html` filesystem via `@bjorn3/browser_wasi_shim`.

## Template Variables

Built-in variables supported by PHP Tools 1.08 (`vendor/php-1.08/phpl.c`). Variable names are case-insensitive.

| Variable | Description |
| --- | --- |
| `<!--$total-->` | Total visit count for the template (from `logs/<name>.cnt`). |
| `<!--$today-->` | Visit count for the current day (resets when the date changes from `lasttime`). |
| `<!--$lasttime-->` | Timestamp of the previous visit (e.g. `12:34 on Dec 21`, or `Never` on first visit). |
| `<!--$lastuser-->` | Previous visitor's host/IP (`REMOTE_HOST` / `REMOTE_ADDR`) or valid email address (`Nobody` on first visit). |
| `<!--$modtime-->` | Template last-modified time from `stat().st_mtime` (formatted in UTC, e.g. `Dec 5, 2026 at 12:43`). |
| `<!--$version-->` | PHP Tools version string (`1.0.8`). |
| `<!--$email-->` | Visitor email address from `+email` target argument or `POST` `email` field (must contain `@` and no spaces). |
| `<!--$plusemail-->` | Same as `$email`, prefixed with `+` when non-empty (for passing email across `phpl.cgi?page.html<!--$plusemail-->` links). |
| `<!--$http_referer-->` | `HTTP_REFERER` value (or `POST` `http_referer` field; defaults to `none`). |
| `<!--$browser-->` | Full `HTTP_USER_AGENT` string (defaults to `unknown`). |
| `<!--$short_browser-->` | Shortened browser name derived from `HTTP_USER_AGENT`. |
| `<!--$filename-->` | Requested template path argument (e.g. `index.html`). |
| `<!--$<field>-->` | Any `application/x-www-form-urlencoded` `POST` form field (e.g. `<!--$name-->`, `<!--$message-->`). |

Built-in `target` commands:

- `version` — Prints PHP Tools version and license info.
- `env` — Prints CGI environment and compiled configuration (`ROOTDIR`, `LOGDIR`, `ACCDIR`, `NOACCESS`).
- `<url>+<logpath>` — Logs an outbound redirect in `logs/<name>.log` / `<name>.cnt` and emits a `Location:` header.

> **PHP 1.08 quirks:**
> - Everything between `<!--` and `-->` is treated as a substitution tag, so regular HTML comments are stripped from the output.
> - Shell command tags (`<!--!...-->`) are disabled because `phpl.wasm` is compiled with `-DNOSYSTEM`.
> - A default footer (`Last access at ... Page was last updated on ...`) is appended to rendered pages unless suppressed by a `noinfo` directive in `logs/<name>.acc`.

## Runtime API

### `new PhpWasmRuntime(initialTemplates, options?)`

`initialTemplates` maps template paths (e.g. `"index.html"`) to either a template string or `{ content, mtime? }`.

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `counterStorage` | `CounterStorage` | `new MemoryCounterStorage()` | Backend used to persist `logs/<name>.cnt` counter files. |
| `wasmUrl` | `string \| URL` | `new URL("./phpl.wasm", import.meta.url)` | URL to fetch `phpl.wasm` from. |
| `wasmModule` | `WebAssembly.Module \| Promise<WebAssembly.Module>` | — | Pre-compiled WASM module (skips `fetch`). |

### `runtime.render(options)`

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `target` | `string` | *(required)* | Template path or command passed as CGI arguments split on `+` (e.g. `"index.html"`, `"greet.html"`, `"version"`). |
| `method` | `"GET" \| "POST"` | `"GET"` | Sets `REQUEST_METHOD` (and `CONTENT_TYPE`/`CONTENT_LENGTH` for `POST`). |
| `postData` | `string` | `""` | URL-encoded `POST` body written to stdin. |
| `userAgent` | `string` | `navigator.userAgent` or `"unknown"` | Sets `HTTP_USER_AGENT`. |
| `remoteAddr` | `string` | `"127.0.0.1"` | Sets `REMOTE_ADDR`. |
| `referer` | `string` | `"none"` | Sets `HTTP_REFERER`. |

Returns `{ headers, html, rawOutput, stderr, exitCode }`.

## Access Counter Storage

PHP 1.08 stores hit counters in `/public_html/logs/<name>.cnt`. `PhpWasmRuntime` syncs those `.cnt` files through a pluggable `CounterStorage` interface (supporting both sync and async `Promise` implementations):

```ts
import { PhpWasmRuntime, LocalStorageCounterStorage, type CounterStorage } from "php1wasm";

// Built-in local persistence (used by index.html and homepage.html)
const runtime = new PhpWasmRuntime(templates, {
  counterStorage: new LocalStorageCounterStorage(),
});

// Or plug in another backend (Cookie, Firebase, external API, etc.)
const customStorage: CounterStorage = {
  async load(key) {
    return null; // Return { total, today, lastTime, lastUser } or null
  },
  async save(key, entry) {
    // Persist entry
  },
};
```

- `LocalStorageCounterStorage` stores JSON entries under `php1-wasm:counter:<key>`, so the demo viewer (`index.html`) and standalone `homepage.html` share counts on the same origin. If `localStorage` is unavailable or throws, it falls back to in-memory storage.
- `MemoryCounterStorage` is used by default when `counterStorage` is omitted.
- Renders are serialized internally so async storage backends do not race on `/public_html/logs/`.

## Last Modified Time (`<!--$modtime-->`)

Template modification times are passed to `phpl.wasm` via WASI `stat().st_mtime` using this priority order:

1. Explicit `<meta>` tag in the page or template (`property="article:modified_time"`, `property="og:updated_time"`, or `name="last-modified"`)
2. Git commit date (`git log -1 --format=%cI -- <path>`) resolved at build time
3. Local filesystem `mtime` fallback (when Git history or `.git` is unavailable)

At build time, `templateMtimePlugin()` in `vite.config.ts`:

- Injects `<meta property="article:modified_time" content="...">` into `homepage.html` if no modified-time meta tag is already present.
- Exposes per-template timestamps to `src/main.ts` through the `virtual:template-mtimes` virtual module.

GitHub Actions (`.github/workflows/deploy.yml`) uses `fetch-depth: 0` so per-file commit dates are available in CI.

> **Notes:**
> - `phpl.wasm` formats `stat().st_mtime` with WASI `localtime()` in UTC (e.g. `2026-12-05T21:43:21+09:00` renders as `Dec 5, 2026 at 12:43`).
> - `AlignedFilestat` in `src/php-runtime.ts` overrides `Filestat.write_bytes` to work around an offset bug (`+38/+46/+52` instead of `+40/+48/+56`) in `@bjorn3/browser_wasi_shim@0.4.2`.

## Development

The toolchain (`zig`, `wasmtime`, `nodejs`, `pnpm`, `gnumake`) is managed via Nix flakes:

```bash
# Enter the dev shell
nix develop

# Install JS dependencies
pnpm install

# Build phpl.wasm and start Vite dev server
pnpm dev

# Production build for the demo site (dist/)
pnpm build

# Build the publishable npm package (dist-lib/)
pnpm build:lib

# Preview package contents
npm pack --dry-run
```

## CLI Usage (Wasmtime)

You can also run the compiled `public/phpl.wasm` directly with `wasmtime`:

```bash
nix develop --command pnpm build:wasm
nix develop --command wasmtime run --env REQUEST_METHOD=GET public/phpl.wasm version
```

## Project Structure

- `vendor/php-1.08/` — Unmodified 1995 PHP Tools 1.08 C source
- `wasm/wasi_compat.h` — WASI compatibility stubs (`geteuid`, `setuid`, `getpwuid`, `getpwnam`, `system`)
- `src/index.ts` — Public npm package entry point (`php1wasm`)
- `src/php-runtime.ts` — Browser WASI runner with in-memory `/public_html`, `logs/` sync, `<meta>` modified-time extraction, and `AlignedFilestat`
- `src/counter-storage.ts` — `CounterStorage` interface, `.cnt` parser/formatter, `MemoryCounterStorage`, and `LocalStorageCounterStorage`
- `src/templates/` — Sample PHP 1.08 HTML templates (`index.html`, `about.html`, `greet.html`)
- `src/main.ts` — Viewer UI, link/POST interception, and live template editor
- `homepage.html` / `src/homepage.ts` — Standalone personal home page with inline `<template id="php-template">`
- `vite.config.ts` — Multi-page Vite build and `templateMtimePlugin()` (Git/filesystem mtime injection)

## Copyright

GNU General Public License v2.0 or later ([LICENSE](./LICENSE)).

```
PHP Tools - Personal Home Page Tools
====================================
 Copyright (C) 1995 Rasmus Lerdorf
====================================

This software is distributed under the GPL (GNU Public License).  Please
see the accompanying "License" file for a complete description of the
terms of this license if you are not familiar with them.
```
