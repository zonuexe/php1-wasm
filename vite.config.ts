import { execFileSync } from "node:child_process";
import { statSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";

const ROOT_DIR = fileURLToPath(new URL(".", import.meta.url));
const TEMPLATE_FILES: Record<string, string> = {
  "index.html": "src/templates/index.html",
  "homepage.html": "homepage.html",
  "about.html": "src/templates/about.html",
  "greet.html": "src/templates/greet.html",
};

const VIRTUAL_TEMPLATE_MTIMES_ID = "virtual:template-mtimes";
const RESOLVED_TEMPLATE_MTIMES_ID = `\0${VIRTUAL_TEMPLATE_MTIMES_ID}`;

function getModifiedTime(relativePath: string): string | null {
  try {
    const gitDate = execFileSync(
      "git",
      ["log", "-1", "--format=%cI", "--", relativePath],
      { cwd: ROOT_DIR, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }
    ).trim();
    if (gitDate && Number.isFinite(Date.parse(gitDate))) {
      return gitDate;
    }
  } catch {
    // Fall back to filesystem mtime when git is unavailable.
  }

  try {
    return statSync(resolve(ROOT_DIR, relativePath)).mtime.toISOString();
  } catch {
    return null;
  }
}

function hasModifiedTimeMeta(html: string): boolean {
  const withoutComments = html.replace(/<!--[\s\S]*?-->/g, "");
  return /<meta\b[^>]*(?:property\s*=\s*["']?(?:article:modified_time|og:updated_time)["']?|name\s*=\s*["']?last-modified["']?)[^>]*>/i.test(
    withoutComments
  );
}

function templateMtimePlugin(): Plugin {
  return {
    name: "template-mtime",
    resolveId(id) {
      if (id === VIRTUAL_TEMPLATE_MTIMES_ID) {
        return RESOLVED_TEMPLATE_MTIMES_ID;
      }
      return null;
    },
    load(id) {
      if (id !== RESOLVED_TEMPLATE_MTIMES_ID) return null;
      const mtimes: Record<string, string> = {};
      for (const [name, relPath] of Object.entries(TEMPLATE_FILES)) {
        const mtime = getModifiedTime(relPath);
        if (mtime) mtimes[name] = mtime;
      }
      return `export default ${JSON.stringify(mtimes)};`;
    },
    transformIndexHtml(html, ctx) {
      const homepagePath = resolve(ROOT_DIR, "homepage.html");
      if (resolve(ctx.filename) !== homepagePath) return;
      if (hasModifiedTimeMeta(html)) return;

      const mtime = getModifiedTime("homepage.html");
      if (!mtime) return;

      return [
        {
          tag: "meta",
          attrs: {
            property: "article:modified_time",
            content: mtime,
          },
          injectTo: "head",
        },
      ];
    },
  };
}

export default defineConfig({
  base: "./",
  plugins: [templateMtimePlugin()],
  build: {
    rollupOptions: {
      input: {
        main: new URL("./index.html", import.meta.url).pathname,
        homepage: new URL("./homepage.html", import.meta.url).pathname,
      },
    },
  },
});
