# php1-wasm

**PHP Tools 1.08** (Personal Home Page Tools, 1995) compiled to WebAssembly (`wasm32-wasi`) and rendered in the browser.

- **Live Demo:** https://zonuexe.github.io/php1-wasm/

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
  <p>Browser: <!--$short_browser--></p>
</body>
</html>
```

POST form fields (e.g. `name`, `email`, `message`) are substituted into `<!--$name-->`, `<!--$email-->`, `<!--$message-->` by `phpl.wasm` using an in-memory `/public_html` filesystem via `@bjorn3/browser_wasi_shim`.

## Development

The toolchain (`zig`, `wasmtime`, `nodejs`, `pnpm`, `gnumake`) is managed via Nix flakes:

```bash
# Enter the dev shell
nix develop

# Install JS dependencies
pnpm install

# Build phpl.wasm and start Vite dev server
pnpm dev

# Production build (dist/)
pnpm build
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
- `src/php-runtime.ts` — Browser WASI runner with in-memory `/public_html` and `logs/`
- `src/templates/` — Sample PHP 1.08 HTML templates
- `src/main.ts` — Frontend UI, link/POST interception, and live template editor

## License

GNU General Public License v2.0 or later ([LICENSE](./LICENSE)).
