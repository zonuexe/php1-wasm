import {
  WASI,
  File,
  Directory,
  OpenFile,
  PreopenDirectory,
  ConsoleStdout,
  type Inode,
} from "@bjorn3/browser_wasi_shim";
import {
  type CounterStorage,
  MemoryCounterStorage,
  formatCntFile,
  getCounterKey,
  parseCntFile,
} from "./counter-storage";

export interface PhpWasmRuntimeOptions {
  counterStorage?: CounterStorage;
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
  private renderQueue: Promise<unknown> = Promise.resolve();

  constructor(
    initialTemplates: Record<string, string>,
    options: PhpWasmRuntimeOptions = {}
  ) {
    this.logsDir = new Directory(new Map());
    this.publicHtml = new Map<string, Inode>([["logs", this.logsDir]]);
    this.counterStorage = options.counterStorage ?? new MemoryCounterStorage();

    for (const [name, content] of Object.entries(initialTemplates)) {
      this.setTemplate(name, content);
    }

    this.preopen = new PreopenDirectory("/public_html", this.publicHtml);
  }

  private getModule(): Promise<WebAssembly.Module> {
    if (!this.modulePromise) {
      this.modulePromise = WebAssembly.compileStreaming(
        fetch(`${import.meta.env.BASE_URL}phpl.wasm`, {
          credentials: "same-origin",
        })
      );
    }
    return this.modulePromise;
  }

  preload(): void {
    void this.getModule();
  }

  setTemplate(name: string, content: string): void {
    const cleanName = name.replace(/^\/+/, "");
    const bytes = new TextEncoder().encode(content);
    this.publicHtml.set(cleanName, new File(bytes));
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
    const env = [
      `REQUEST_METHOD=${method}`,
      `HTTP_USER_AGENT=${options.userAgent ?? navigator.userAgent}`,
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
