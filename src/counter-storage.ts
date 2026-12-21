export interface CounterEntry {
  total: number;
  today: number;
  lastTime: string;
  lastUser: string;
}

export interface CounterStorage {
  load(key: string): CounterEntry | null | Promise<CounterEntry | null>;
  save(key: string, entry: CounterEntry): void | Promise<void>;
}

const DEFAULT_STORAGE_PREFIX = "php1-wasm:counter:";

export function getCounterKey(target: string): string | null {
  const args = target.split("+").filter(Boolean);
  const first = args[0];
  if (!first) return null;

  let rawPath: string;
  if (first.includes("://")) {
    rawPath = args[1] ?? "";
    if (!rawPath) return null;
  } else {
    const lower = first.toLowerCase();
    if (lower === "version" || lower === "env") return null;
    if (first.endsWith(".acc") || first.includes("..")) return null;
    rawPath = first;
  }

  // Match PHP 1.08 CleanString + LogEntry base-name extraction.
  const cleaned = rawPath.replace(/\\/g, "");
  const dotIndex = cleaned.lastIndexOf(".");
  const withoutExt = dotIndex >= 0 ? cleaned.slice(0, dotIndex) : cleaned;
  const slashIndex = withoutExt.lastIndexOf("/");
  const baseName = slashIndex >= 0 ? withoutExt.slice(slashIndex + 1) : withoutExt;
  return baseName || null;
}

export function parseCntFile(content: string): CounterEntry | null {
  const lines = content.split(/\r?\n/);
  const counts = (lines[0] ?? "").trim().split(/\s+/);
  const total = Number.parseInt(counts[0] ?? "", 10);
  const today = Number.parseInt(counts[1] ?? "0", 10);

  if (
    !Number.isInteger(total) ||
    total < 0 ||
    !Number.isInteger(today) ||
    today < 0
  ) {
    return null;
  }

  return {
    total,
    today,
    lastTime: lines[1] ?? "Never",
    lastUser: lines[2] ?? "Nobody",
  };
}

export function formatCntFile(entry: CounterEntry): string {
  const lastTime = entry.lastTime.replace(/[\r\n]+/g, " ");
  const lastUser = entry.lastUser.replace(/[\r\n]+/g, " ");
  return `${entry.total} ${entry.today}\n${lastTime}\n${lastUser}\n`;
}

function isCounterEntry(value: unknown): value is CounterEntry {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.total === "number" &&
    Number.isInteger(record.total) &&
    record.total >= 0 &&
    typeof record.today === "number" &&
    Number.isInteger(record.today) &&
    record.today >= 0 &&
    typeof record.lastTime === "string" &&
    typeof record.lastUser === "string"
  );
}

export class MemoryCounterStorage implements CounterStorage {
  private readonly entries = new Map<string, CounterEntry>();

  load(key: string): CounterEntry | null {
    const entry = this.entries.get(key);
    return entry ? { ...entry } : null;
  }

  save(key: string, entry: CounterEntry): void {
    this.entries.set(key, { ...entry });
  }
}

export interface LocalStorageCounterOptions {
  prefix?: string;
  storage?: Pick<Storage, "getItem" | "setItem">;
}

export class LocalStorageCounterStorage implements CounterStorage {
  private readonly prefix: string;
  private readonly explicitStorage?: Pick<Storage, "getItem" | "setItem">;
  private readonly fallback = new MemoryCounterStorage();

  constructor(options: LocalStorageCounterOptions = {}) {
    this.prefix = options.prefix ?? DEFAULT_STORAGE_PREFIX;
    this.explicitStorage = options.storage;
  }

  private getStorage(): Pick<Storage, "getItem" | "setItem"> | null {
    if (this.explicitStorage) return this.explicitStorage;
    try {
      return typeof globalThis.localStorage !== "undefined"
        ? globalThis.localStorage
        : null;
    } catch {
      return null;
    }
  }

  load(key: string): CounterEntry | null {
    const storage = this.getStorage();
    if (!storage) return this.fallback.load(key);

    let raw: string | null;
    try {
      raw = storage.getItem(`${this.prefix}${key}`);
    } catch {
      return this.fallback.load(key);
    }
    if (!raw) return null;
    try {
      const parsed: unknown = JSON.parse(raw);
      return isCounterEntry(parsed) ? { ...parsed } : null;
    } catch {
      return null;
    }
  }

  save(key: string, entry: CounterEntry): void {
    const storage = this.getStorage();
    if (!storage) {
      this.fallback.save(key, entry);
      return;
    }

    try {
      storage.setItem(`${this.prefix}${key}`, JSON.stringify(entry));
    } catch {
      this.fallback.save(key, entry);
    }
  }
}
