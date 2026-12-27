# 03 Python SDK 修改

## 主要文件

| 功能 | 文件 |
|---|---|
| Catalog 读取和默认 URL | `python/src/era5ex/catalog.py` |
| `Client`、plan、download、open、point | `python/src/era5ex/client.py` |
| 返回对象 | `python/src/era5ex/models.py` |
| 20° tile resolver | `python/src/era5ex/tiles.py` |
| CLI | `python/src/era5ex/cli.py` |
| 公开导出 | `python/src/era5ex/__init__.py` |
| 包版本和依赖 | `python/pyproject.toml` |
| 用户文档 | `python/README.md` |
| 测试 | `python/tests/` |

## 开发安装

```powershell
python -m pip install -e "python[test,xarray]"
```

## 修改 API

公开函数位于 `python/src/era5ex/client.py`：

- `list_indices()`；
- `plan_download()`；
- `download()`；
- `open()`；
- `point()`。

修改参数或返回值后同步更新：

1. `python/README.md`；
2. `app/docs/page.tsx`；
3. `app/components/Explorer.tsx` 的 Python snippet；
4. `python/tests/`。

## 修改默认 Catalog 地址

编辑：

```python
# python/src/era5ex/catalog.py
DEFAULT_CATALOG_URL = "https://example.org/catalog/"
```

仍可由用户环境变量覆盖：

```powershell
$env:ERA5EX_CATALOG_URL = "D:\ERA5EX\catalog"
```

注意：当前 Sites 是私有访问。外部 Python 用户若不能通过 HTTP 获取 Catalog，应使用本地 `catalog_url`，或先把 Catalog 放到允许程序访问的公开域名。

## 本地数据验证

```python
from era5ex import Client

client = Client(
    catalog_url="./public/catalog",
    local_root="D:/ERA5EX/release",
)

plan = client.plan_download(
    indices=["TXx"],
    frequency="monthly",
    start="2001-01",
    end="2020-12",
    bbox=[100, 20, 125, 45],
)

ds = client.open(plan)
```

`local_root` 下应存在 manifest 的 `storage_key`，例如：

```text
D:/ERA5EX/release/global/monthly/TXx_monthly.nc
```

## 测试

```powershell
python -m pytest python/tests -q
```

发布新 SDK 版本时，先修改 `python/pyproject.toml` 的 `version`，再完整运行测试。
