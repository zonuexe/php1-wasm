import { LocalStorageCounterStorage } from "./counter-storage";
import { PhpWasmRuntime, extractModifiedTime } from "./php-runtime";
import templateMtimes from "virtual:template-mtimes";
import indexTemplate from "./templates/index.html?raw";
import homepageRaw from "../homepage.html?raw";
import aboutTemplate from "./templates/about.html?raw";
import greetTemplate from "./templates/greet.html?raw";

function extractPhpTemplate(html: string): string {
  const match = html.match(
    /<template\s+id=["']php-template["'][^>]*>([\s\S]*?)<\/template>/i
  );
  return match ? match[1].trim() : html;
}

function templateInput(name: string, content: string, metaSource = content) {
  return {
    content,
    mtime: extractModifiedTime(metaSource) ?? templateMtimes[name] ?? null,
  };
}

const runtime = new PhpWasmRuntime(
  {
    "index.html": templateInput("index.html", indexTemplate),
    "homepage.html": templateInput(
      "homepage.html",
      extractPhpTemplate(homepageRaw),
      homepageRaw
    ),
    "about.html": templateInput("about.html", aboutTemplate),
    "greet.html": templateInput("greet.html", greetTemplate),
  },
  {
    counterStorage: new LocalStorageCounterStorage(),
    wasmUrl: `${import.meta.env.BASE_URL}phpl.wasm`,
  }
);

const previewFrame = document.getElementById("preview") as HTMLIFrameElement;
const templateSelect = document.getElementById("template-select") as HTMLSelectElement;
const rerenderBtn = document.getElementById("rerender-btn") as HTMLButtonElement;
const toggleEditorBtn = document.getElementById("toggle-editor-btn") as HTMLButtonElement;
const editorPane = document.getElementById("editor-pane") as HTMLElement;
const editorFilename = document.getElementById("editor-filename") as HTMLElement;
const templateEditor = document.getElementById("template-editor") as HTMLTextAreaElement;
const applyTemplateBtn = document.getElementById("apply-template-btn") as HTMLButtonElement;
const statusEl = document.getElementById("status") as HTMLElement;

let currentTarget = "index.html";

function syncEditor(target: string): void {
  const cleanTarget = target.split("+")[0];
  const content = runtime.getTemplate(cleanTarget);
  if (content !== null) {
    editorFilename.textContent = cleanTarget;
    templateEditor.value = content;
    templateEditor.disabled = false;
    applyTemplateBtn.disabled = false;
  } else {
    editorFilename.textContent = `${cleanTarget} (built-in)`;
    templateEditor.value = "";
    templateEditor.disabled = true;
    applyTemplateBtn.disabled = true;
  }
}

async function renderPage(
  target: string,
  method: "GET" | "POST" = "GET",
  postData = ""
): Promise<void> {
  currentTarget = target;
  const cleanTarget = target.split("+")[0];
  if ([...templateSelect.options].some((o) => o.value === cleanTarget)) {
    templateSelect.value = cleanTarget;
  }
  syncEditor(target);

  const startedAt = performance.now();
  statusEl.textContent = `Rendering ${target} (${method})...`;

  try {
    const result = await runtime.render({
      target,
      method,
      postData,
      referer: window.location.href,
    });

    const elapsedMs = (performance.now() - startedAt).toFixed(1);
    statusEl.textContent = `phpl.wasm ${method} ${target} (${elapsedMs} ms)`;
    previewFrame.srcdoc = result.html;
  } catch (err) {
    statusEl.textContent = `Error: ${err instanceof Error ? err.message : String(err)}`;
  }
}

previewFrame.addEventListener("load", () => {
  const doc = previewFrame.contentDocument;
  if (!doc) return;

  doc.addEventListener("click", (event) => {
    const target = event.target as HTMLElement | null;
    const anchor = target?.closest("a");
    if (!anchor) return;

    const href = anchor.getAttribute("href");
    if (!href) return;

    const match = href.match(/^phpl\.cgi\?(.+)$/);
    if (match) {
      event.preventDefault();
      void renderPage(match[1], "GET");
    }
  });

  doc.addEventListener("submit", (event) => {
    const form = event.target as HTMLFormElement | null;
    if (!form) return;

    const action = form.getAttribute("action") ?? "";
    const match = action.match(/^phpl\.cgi\?(.+)$/);
    if (!match) return;

    event.preventDefault();
    const formData = new FormData(form);
    const params = new URLSearchParams();
    for (const [key, value] of formData.entries()) {
      params.append(key, typeof value === "string" ? value : value.name);
    }

    const method = (form.getAttribute("method") ?? "GET").toUpperCase() === "POST"
      ? "POST"
      : "GET";
    void renderPage(match[1], method, params.toString());
  });
});

templateSelect.addEventListener("change", () => {
  void renderPage(templateSelect.value, "GET");
});

rerenderBtn.addEventListener("click", () => {
  void renderPage(currentTarget, "GET");
});

toggleEditorBtn.addEventListener("click", () => {
  const isOpen = editorPane.classList.toggle("open");
  toggleEditorBtn.textContent = isOpen ? "Hide Editor" : "Edit Template";
});

applyTemplateBtn.addEventListener("click", () => {
  const cleanTarget = currentTarget.split("+")[0];
  if (runtime.getTemplate(cleanTarget) !== null) {
    runtime.setTemplate(cleanTarget, templateEditor.value);
    void renderPage(cleanTarget, "GET");
  }
});

const initialTarget =
  new URLSearchParams(window.location.search).get("template") ?? "index.html";

void renderPage(initialTarget, "GET");
