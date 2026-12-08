import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import svgr from "vite-plugin-svgr";

/** この config ファイルからの相対パスを絶対パスにする。 */
const fromConfigDir = (path: string) =>
  fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  // root は client (UI の html/css/tsx が住む場所)。worker のエントリは
  // rollupOptions.input で root 外から直接指定する。
  root: fromConfigDir("./src/client"),
  // publicDir / outDir は root 相対で解決されるが、Storybook (builder-vite) は
  // この config を読み込みつつ root だけをプロジェクトルートに差し替えるため、
  // 相対パスだとリポジトリ外を指してしまう。絶対パスで固定する。
  publicDir: fromConfigDir("./public"),

  plugins: [react(), tailwindcss(), svgr()],

  define: {
    "import.meta.vitest": "undefined",
    // build:dev (npm run build:dev) で DEV_BUILD=true が設定される。
    // 本番ビルドでは false に評価される。
    __DEV_BUILD__: JSON.stringify(process.env.DEV_BUILD === "true"),
  },

  build: {
    outDir: fromConfigDir("./dist"),
    emptyOutDir: true,

    rollupOptions: {
      input: {
        main: fromConfigDir("./src/client/index.html"),
        options: fromConfigDir("./src/client/options.html"),
        background: fromConfigDir("./src/worker/index.ts"),
      },
      output: {
        entryFileNames: (chunk) => {
          switch (chunk.name) {
            case "background":
              return "background.js";
          }
          return "assets/[name]-[hash].js";
        },
      },
    },
  },
});
