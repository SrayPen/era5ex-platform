# ERA5-EX GitHub Pages 部署指南

本平台已支持 **100% 静态导出部署至 GitHub Pages**，无需后端服务器：
- 首页 3D 地球、`/workspace` 多格网工作区、`/query` DuckDB-Wasm SQL Lab 及 AI Agent 工作流动画、`/indices` 全部 66 个指标详情页、`/methods`、`/docs`、`/download` 全部静态预渲染；
- 所有点位时间序列（`/` 与 `/workspace`）与多格网聚合、SQL 分析均直接由浏览器内自托管 **DuckDB-Wasm** 读取 3.51 MiB 的 ZSTD Parquet 数据集完成；
- 较大的 `.wasm` / `.worker.js` 文件已被 `.gitignore` 忽略，GitHub Actions 构建时会自动通过 `npm run duckdb:sync` 从 `node_modules` 复制进静态产物，保持 Git 仓库轻量。

## 本地测试静态导出

```bash
cd era5ex-platform
# 模拟项目站点子路径（例如 https://<user>.github.io/era5ex-platform/）
$env:NEXT_PUBLIC_BASE_PATH="/era5ex-platform"
npm run build:pages
```

静态输出生成在 `era5ex-platform/out/`（已自动包含 `.nojekyll`）。

## 推送到 GitHub 并开启 GitHub Pages

1. 在 GitHub 上新建仓库（例如 `era5ex-platform`）。
2. 在 `era5ex-platform` 目录绑定远程仓库并推送 `main` 分支：

```bash
cd era5ex-platform
git add .
git commit -m "Enable DuckDB-Wasm, SQL Lab, and GitHub Pages static deployment"
git remote add origin https://github.com/<你的用户名>/<仓库名>.git
git push -u origin main
```

3. 在 GitHub 仓库页面进入 **Settings → Pages → Build and deployment → Source**，选择 **GitHub Actions**。
4. 工作流 `.github/workflows/deploy-pages.yml` 会自动触发：
   - 自动识别 `basePath`（若仓库名为 `<user>.github.io` 则为根路径 `/`，否则自动设为 `/<仓库名>`）；
   - 自动同步 DuckDB-Wasm 引擎并构建静态站点；
   - 部署完成后即可访问 `https://<你的用户名>.github.io/<仓库名>/`。
