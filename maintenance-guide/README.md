# ERA5—EX 修改与维护中心

这个文件夹集中保存 ERA5—EX Portal、Catalog 和 Python SDK 的修改说明与操作脚本。
源代码仍保留在项目原位置，本文件夹只提供入口、步骤和自动化命令，避免复制源代码后出现两个版本。

## 从这里开始

| 目标 | 阅读文件 | 可用脚本 |
|---|---|---|
| 修改首页、颜色、导航、Explorer | [01_网站修改.md](01_网站修改.md) | [`scripts/start-preview.ps1`](scripts/start-preview.ps1) |
| 修改指标、定义、NetCDF 目录、下载 URL | [02_数据与Catalog.md](02_数据与Catalog.md) | [`scripts/rebuild-catalog.ps1`](scripts/rebuild-catalog.ps1) |
| 修改 Python API、CLI 或包版本 | [03_Python_SDK.md](03_Python_SDK.md) | — |
| 完整测试、提交和重新部署 | [04_测试与重新部署.md](04_测试与重新部署.md) | [`scripts/validate-all.ps1`](scripts/validate-all.ps1) |

## 推荐工作流

1. 在这个项目根目录打开 PowerShell。
2. 运行本地预览。
3. 只修改对应章节列出的源文件。
4. 数据或定义变化时重新生成 Catalog。
5. 执行完整验证。
6. 验证通过后提交，再重新部署原 Sites 项目。

```powershell
Set-Location -LiteralPath "F:\PengDrive_5090\20250710_dataset_extreme_coding\era5ex-platform"

# 本地预览
.\maintenance-guide\scripts\start-preview.ps1

# 完整检查
.\maintenance-guide\scripts\validate-all.ps1
```

如果修改了数据、指标定义或 availability：

```powershell
.\maintenance-guide\scripts\rebuild-catalog.ps1
.\maintenance-guide\scripts\validate-all.ps1
```

## 不要直接修改

- `public/catalog/*.json`：这些文件由生成器自动产生。
- `dist/`、`.vinext/`、`.wrangler/`：这些是构建输出。
- `node_modules/`：依赖应通过 `npm install` 管理。
- `.openai/hosting.json` 中的 `project_id`：它用于识别现有部署站点。
- 原始 NetCDF：除非正在制作一个经过 QA 的新数据版本。

## 项目位置

```text
era5ex-platform/
├─ app/                       网站源代码
├─ catalog/                   Catalog 的人工维护元数据
├─ public/catalog/            自动生成的公开 JSON
├─ python/                    Python SDK
├─ scripts/                   Catalog 生成与检查程序
├─ maintenance-guide/         本修改与维护中心
└─ .openai/hosting.json       Sites 项目标识
```
