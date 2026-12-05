import { PhpWasmRuntime } from "./php-runtime";
import homepageTemplate from "./templates/homepage.html?raw";

const runtime = new PhpWasmRuntime({
  "homepage.html": homepageTemplate,
});
runtime.preload();

async function main(): Promise<void> {
  const result = await runtime.render({
    target: "homepage.html",
    method: "GET",
    referer: document.referrer || "none",
  });

  document.open();
  document.write(result.html);
  document.close();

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
}

void main();
