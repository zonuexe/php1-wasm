import { LocalStorageCounterStorage } from "./counter-storage";
import { PhpWasmRuntime, extractModifiedTime } from "./php-runtime";

const templateEl = document.getElementById(
  "php-template"
) as HTMLTemplateElement | null;
const templateHtml = templateEl?.innerHTML ?? "";

const runtime = new PhpWasmRuntime(
  {
    "homepage.html": {
      content: templateHtml,
      mtime:
        extractModifiedTime(document.head.innerHTML) ??
        extractModifiedTime(templateHtml),
    },
  },
  {
    counterStorage: new LocalStorageCounterStorage(),
    wasmUrl: `${import.meta.env.BASE_URL}phpl.wasm`,
  }
);
runtime.preload();

document.addEventListener("click", (event) => {
  const target = event.target as HTMLElement | null;
  const anchor = target?.closest("a");
  if (!anchor) return;

  const href = anchor.getAttribute("href");
  if (!href) return;

  const match = href.match(/^phpl\.cgi\?(.+)$/);
  if (match) {
    event.preventDefault();
    window.location.href = `./?template=${encodeURIComponent(match[1])}`;
  }
});

async function main(): Promise<void> {
  const result = await runtime.render({
    target: "homepage.html",
    method: "GET",
    referer: document.referrer || "none",
  });

  document.body.innerHTML = result.html;
}

void main();
