# 02 数据与 Catalog 修改

## 数据流

```text
ERA5EX_monthly_preprint/code/config.py
          +
catalog/metadata.py
          +
Annual / Monthly merged NetCDF
          ↓
scripts/generate_catalog.py
          ↓
public/catalog/*.json
          ↓
Portal + Python SDK
```

`public/catalog/*.json` 是输出，不是人工维护入口。

## 修改现有指标定义

编辑 `catalog/metadata.py`：

- `SINGLE_INDICES`：26 个 single indices；
- `COMPOUND_EVENTS`：8 个 compound event 条件；
- `COMPOUND_METRICS`：days、count 和 duration 定义；
- `COMMON_CAVEATS`：所有图层共用的说明。

然后运行：

```powershell
.\maintenance-guide\scripts\rebuild-catalog.ps1
```

## 修改成员、基准期和重组规则

编辑工作区中的 `ERA5EX_monthly_preprint/code/config.py`：

- `BASE_START`, `BASE_END`；
- `MONTHLY_STANDARD`；
- `MONTHLY_EXTENSION`；
- `COMPOUND_EVENTS`；
- `COMPOUND_RECOMBINE`；
- `RECOMBINE`。

配置和 `catalog/metadata.py` 必须一致，否则生成器会拒绝继续。

## 使用新的 NetCDF 目录

临时使用新目录：

```powershell
.\maintenance-guide\scripts\rebuild-catalog.ps1 `
  -AnnualDir "D:\ERA5EX\annual" `
  -MonthlyDir "D:\ERA5EX\monthly"
```

永久修改默认路径时，编辑 `scripts/generate_catalog.py` 中的：

- `DEFAULT_ANNUAL`；
- `DEFAULT_MONTHLY`。

文件名必须符合 `_expected_filename()` 的规则。`.partial` 文件会被记录为 excluded，但不会进入 ready assets。

## 新增一个 single index

1. 在科学配置的 index 列表中加入 ID。
2. 为它增加 `RECOMBINE` 规则。
3. 在 `catalog/metadata.py::SINGLE_INDICES` 增加标题、定义和单位。
4. 准备 annual/monthly merged NetCDF，并确认文件名规则。
5. 运行 Catalog 生成和检查。
6. 若属于新 theme，更新 Explorer 的 Theme 下拉菜单。
7. 更新方法文档和测试期望数量。

## 新增 compound metric

除上述步骤外，还需要：

1. 更新 `COMPOUND_RECOMBINE`；
2. 更新 `catalog/metadata.py::COMPOUND_METRICS`；
3. 更新 `Explorer.tsx::METRIC_LABELS`；
4. 更新 `methods/page.tsx` 的 definition class 说明；
5. 更新 Catalog 和前端测试中的层数断言。

## 发布真实下载 URL

当前 manifest 中：

```json
{
  "published": false,
  "storage_key": "global/monthly/TXx_monthly.nc",
  "href": null
}
```

建议保持对象存储路径和 `storage_key` 完全一致。上传验证完成后，在 `scripts/generate_catalog.py` 中增加：

```python
import os

ASSET_BASE_URL = os.environ.get(
    "ERA5EX_ASSET_BASE_URL", ""
).rstrip("/")
```

在 `_file_record()` 中先计算：

```python
storage_key = f"global/{frequency}/{filename}"
href = (
    f"{ASSET_BASE_URL}/{storage_key}"
    if ASSET_BASE_URL
    else None
)
```

返回记录改为：

```python
"published": href is not None,
"storage_key": storage_key,
"href": href,
```

生成时：

```powershell
$env:ERA5EX_ASSET_BASE_URL = "https://data.example.org/releases/1.0.0"
.\maintenance-guide\scripts\rebuild-catalog.ps1
```

正式发布前还应增加 SHA-256，并对远程对象进行 readback/checksum 验证。不要上传两个 `.partial` 文件。

## 20°格网说明

当前 `h00v00`—`h17v08` 是 delivery contract。门户可以选择格网并对 global NetCDF 做本地裁剪，但尚未生成每个图层的 162 个物理 tile 文件。
