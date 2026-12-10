import path from "path"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

// https://vite.dev/config/
export default defineConfig({
  base: './',
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  server: {
    // 固定端口与主机名：浏览器按"协议+域名+端口"隔离本地存储，
    // 换来换去会看起来"丢文案"。只认 127.0.0.1:8899。
    host: "127.0.0.1",
    port: 8899,
    strictPort: true,
  },
  preview: {
    host: "127.0.0.1",
    port: 8899,
    strictPort: true,
  },
  build: {
    rollupOptions: {
      input: {
        main: path.resolve(__dirname, "index.html"),
        // 管理员用的作品集 PDF 生成页，不进主导航，可 noindex
        pdf: path.resolve(__dirname, "pdf.html"),
        // 作品管理后台（/admin，登录门在 functions/admin.ts）
        admin: path.resolve(__dirname, "admin.html"),
      },
    },
  },
});
