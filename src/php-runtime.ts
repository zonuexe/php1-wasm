import {
  WASI,
  File,
  Directory,
  OpenFile,
  PreopenDirectory,
  ConsoleStdout,
  wasi,
  type Inode,
} from "@bjorn3/browser_wasi_shim";
import {
  type CounterStorage,
  MemoryCounterStorage,
  formatCntFile,
  getCounterKey,
  parseCntFile,
} from "./counter-storage.js";

export interface TemplateInput {
  content: string;
  mtime?: Date | number | string | null;
}

export interface PhpWasmRuntimeOptions {
  counterStorage?: CounterStorage;
  /** Pre-compiled WebAssembly.Module or Promise resolving to one. */
  wasmModule?: WebAssembly.Module | Promise<WebAssembly.Module>;
  /** URL to fetch phpl.wasm from. Defaults to bundled `./phpl.wasm`. */
  wasmUrl?: string | URL;
}

const MODIFIED_TIME_META_KEYS = [
  "article:modified_time",
  "og:updated_time",
  "last-modified",
] as const;

export function extractModifiedTime(html: string): number | null {
  const withoutComments = html.replace(/<!--[\s\S]*?-->/g, "");
  const found = new Map<string, number>();

  for (const tagMatch of withoutComments.matchAll(/<meta\b[^>]*>/gi)) {
    const attrs = new Map<string, string>();
    for (const attrMatch of tagMatch[0].matchAll(
      /([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g
    )) {
      const name = attrMatch[1].toLowerCase();
      const value = (attrMatch[2] ?? attrMatch[3] ?? attrMatch[4] ?? "").trim();
      attrs.set(name, value);
    }

    const key = (attrs.get("property") ?? attrs.get("name") ?? "").toLowerCase();
    const content = attrs.get("content");
    if (!key || !content || found.has(key)) continue;

    const ms = Date.parse(content);
    if (Number.isFinite(ms)) {
      found.set(key, ms);
    }
  }

  for (const key of MODIFIED_TIME_META_KEYS) {
    const ms = found.get(key);
    if (ms !== undefined) return ms;
  }

  return null;
}

function normalizeMtime(
  mtime: Date | number | string | null | undefined
): number | null {
  if (mtime === null || mtime === undefined) return null;
  if (mtime instanceof Date) {
    const ms = mtime.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof mtime === "number") {
    return Number.isFinite(mtime) ? mtime : null;
  }
  const ms = Date.parse(mtime);
  return Number.isFinite(ms) ? ms : null;
}

class AlignedFilestat extends wasi.Filestat {
  override write_bytes(view: DataView, ptr: number): void {
    // Work around @bjorn3/browser_wasi_shim 0.4.2 writing atim/mtim/ctim at
    // offsets +38/+46/+52 instead of the WASI preview1 offsets +40/+48/+56.
    view.setBigUint64(ptr, this.dev, true);
    view.setBigUint64(ptr + 8, this.ino, true);
    view.setUint8(ptr + 16, this.filetype);
    view.setBigUint64(ptr + 24, this.nlink, true);
    view.setBigUint64(ptr + 32, this.size, true);
    view.setBigUint64(ptr + 40, this.atim, true);
    view.setBigUint64(ptr + 48, this.mtim, true);
    view.setBigUint64(ptr + 56, this.ctim, true);
  }
}

class TimestampedFile extends File {
  readonly mtimeNs: bigint;

  constructor(data: Uint8Array, mtimeMs: number) {
    super(data);
    this.mtimeNs = mtimeMs >= 0 ? BigInt(Math.trunc(mtimeMs)) * 1_000_000n : 0n;
  }

  override stat(): wasi.Filestat {
    const filestat = new AlignedFilestat(
      this.ino,
      wasi.FILETYPE_REGULAR_FILE,
      this.size
    );
    filestat.atim = this.mtimeNs;
    filestat.mtim = this.mtimeNs;
    filestat.ctim = this.mtimeNs;
    return filestat;
  }
}

export interface PhpRequestOptions {
  target: string;
  method?: "GET" | "POST";
  postData?: string;
  userAgent?: string;
  remoteAddr?: string;
  referer?: string;
}

export interface PhpRenderResult {
  headers: string;
  html: string;
  rawOutput: string;
  stderr: string;
  exitCode: number;
}

export class PhpWasmRuntime {
  private modulePromise: Promise<WebAssembly.Module> | null = null;
  private publicHtml: Map<string, Inode>;
  private logsDir: Directory;
  private preopen: PreopenDirectory;
  private readonly counterStorage: CounterStorage;
  private readonly wasmUrl?: string | URL;
  private renderQueue: Promise<unknown> = Promise.resolve();

  constructor(
    initialTemplates: Record<string, string | TemplateInput>,
    options: PhpWasmRuntimeOptions = {}
  ) {
    this.logsDir = new Directory(new Map());
    this.publicHtml = new Map<string, Inode>([["logs", this.logsDir]]);
    this.counterStorage = options.counterStorage ?? new MemoryCounterStorage();
    this.wasmUrl = options.wasmUrl;
    if (options.wasmModule) {
      this.modulePromise = Promise.resolve(options.wasmModule);
    }

    for (const [name, template] of Object.entries(initialTemplates)) {
      if (typeof template === "string") {
        this.setTemplate(name, template);
      } else {
        this.setTemplate(name, template.content, { mtime: template.mtime });
      }
    }

    this.preopen = new PreopenDirectory("/public_html", this.publicHtml);
  }

  private getModule(): Promise<WebAssembly.Module> {
    if (!this.modulePromise) {
      const url = this.wasmUrl ?? new URL("./phpl.wasm", import.meta.url);
      this.modulePromise = fetch(url, { credentials: "same-origin" }).then(
        async (res) => {
          if (!res.ok) {
            throw new Error(
              `Failed to load phpl.wasm from ${url}: ${res.status} ${res.statusText}`
            );
          }
          if (
            typeof WebAssembly.compileStreaming === "function" &&
            res.headers.get("content-type")?.includes("application/wasm")
          ) {
            return WebAssembly.compileStreaming(res);
          }
          return WebAssembly.compile(await res.arrayBuffer());
        }
      );
    }
    return this.modulePromise;
  }

  preload(): void {
    void this.getModule();
  }

  setTemplate(
    name: string,
    content: string,
    options: { mtime?: Date | number | string | null } = {}
  ): void {
    const cleanName = name.replace(/^\/+/, "");
    const bytes = new TextEncoder().encode(content);
    const mtimeMs =
      normalizeMtime(options.mtime) ?? extractModifiedTime(content);
    const file =
      mtimeMs !== null ? new TimestampedFile(bytes, mtimeMs) : new File(bytes);
    this.publicHtml.set(cleanName, file);
  }

  getTemplate(name: string): string | null {
    const cleanName = name.replace(/^\/+/, "");
    const inode = this.publicHtml.get(cleanName);
    if (inode instanceof File) {
      return new TextDecoder().decode(inode.data);
    }
    return null;
  }

  listTemplates(): string[] {
    const names: string[] = [];
    for (const [name, inode] of this.publicHtml.entries()) {
      if (inode instanceof File && name.endsWith(".html")) {
        names.push(name);
      }
    }
    return names;
  }

  render(options: PhpRequestOptions): Promise<PhpRenderResult> {
    const task = this.renderQueue.then(
      () => this.renderInternal(options),
      () => this.renderInternal(options)
    );
    this.renderQueue = task.then(
      () => undefined,
      () => undefined
    );
    return task;
  }

  private async renderInternal(options: PhpRequestOptions): Promise<PhpRenderResult> {
    const module = await this.getModule();
    const method = options.method ?? "GET";
    const postBody = options.postData ?? "";
    const encoder = new TextEncoder();
    const decoder = new TextDecoder();
    const postBytes = encoder.encode(postBody);

    const counterKey = getCounterKey(options.target);
    const cntFilename = counterKey !== null ? `${counterKey}.cnt` : null;
    let beforeCnt: string | null = null;

    if (counterKey !== null && cntFilename !== null) {
      const stored = await this.counterStorage.load(counterKey);
      if (stored) {
        beforeCnt = formatCntFile(stored);
        this.logsDir.contents.set(cntFilename, new File(encoder.encode(beforeCnt)));
      } else {
        this.logsDir.contents.delete(cntFilename);
      }
    }

    const args = ["phpl.cgi", ...options.target.split("+").filter(Boolean)];
    const userAgent =
      options.userAgent ??
      (typeof navigator !== "undefined" ? navigator.userAgent : "unknown");
    const env = [
      `REQUEST_METHOD=${method}`,
      `HTTP_USER_AGENT=${userAgent}`,
      `REMOTE_ADDR=${options.remoteAddr ?? "127.0.0.1"}`,
      `HTTP_REFERER=${options.referer ?? "none"}`,
    ];

    if (method === "POST") {
      env.push("CONTENT_TYPE=application/x-www-form-urlencoded");
      env.push(`CONTENT_LENGTH=${postBytes.byteLength}`);
    }

    const stdoutChunks: Uint8Array[] = [];
    const stderrChunks: Uint8Array[] = [];

    const fds = [
      new OpenFile(new File(postBytes)),
      new ConsoleStdout((buf) => stdoutChunks.push(buf.slice())),
      new ConsoleStdout((buf) => stderrChunks.push(buf.slice())),
      this.preopen,
    ];

    const wasi = new WASI(args, env, fds);
    const instance = await WebAssembly.instantiate(module, {
      wasi_snapshot_preview1: wasi.wasiImport,
    });

    const exitCode = wasi.start(
      instance as unknown as {
        exports: { memory: WebAssembly.Memory; _start: () => unknown };
      }
    );

    if (counterKey !== null && cntFilename !== null) {
      const updated = this.logsDir.contents.get(cntFilename);
      if (updated instanceof File) {
        const afterCnt = decoder.decode(updated.data);
        if (afterCnt !== beforeCnt) {
          const entry = parseCntFile(afterCnt);
          if (entry) {
            await this.counterStorage.save(counterKey, entry);
          }
        }
      }
    }

    const rawOutput = decoder.decode(concatUint8Arrays(stdoutChunks));
    const stderr = decoder.decode(concatUint8Arrays(stderrChunks));

    const headerSplit = rawOutput.match(/\r?\n\r?\n/);
    let headers = "";
    let html = rawOutput;
    if (headerSplit && headerSplit.index !== undefined) {
      headers = rawOutput.slice(0, headerSplit.index);
      html = rawOutput.slice(headerSplit.index + headerSplit[0].length);
    }

    return { headers, html, rawOutput, stderr, exitCode };
  }
}

function concatUint8Arrays(chunks: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const c of chunks) total += c.byteLength;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}
