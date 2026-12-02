#!/usr/bin/env python3
"""把内置爬虫源写入 OmniBox 的数据目录。

设计目标：
  * 新装：自动创建「电影人生 / 电影天堂」两个源，用户打开就能搜、能播。
  * 老装：按名称接管已有源（保留原 ID、标签、优先级），只替换脚本文件。
  * 幂等：每次容器启动都跑，重复执行不会产生重复源。

只处理 SQLite（OmniBox 默认数据库）。MySQL / PostgreSQL 部署会跳过并打日志。
"""

from __future__ import annotations

import json
import os
import shutil
import sqlite3
import sys
import time
from datetime import datetime
from pathlib import Path

PREFIX = "[seed]"

BUILTINS = [
    {"name": "电影人生", "slug": "dyrsok", "home_nav": 1},
    {"name": "电影天堂", "slug": "dytt", "home_nav": 1},
]

REQUIRED_COLUMNS = {
    "id",
    "name",
    "type",
    "language",
    "time",
    "tags",
    "script_path",
    "remark",
    "is_active",
    "is_home_nav",
    "is_searchable",
    "is_push",
    "is_push_site",
    "priority",
}


def log(message: str) -> None:
    print(f"{PREFIX} {message}", flush=True)


def env_int(name: str, default: int) -> int:
    try:
        return int(os.environ.get(name, default))
    except (TypeError, ValueError):
        return default


def wait_for_table(db_path: Path, table: str, timeout: int) -> sqlite3.Connection | None:
    """等上游把库和表建好（首次启动时上游会先做迁移）。"""
    deadline = time.time() + timeout
    last_error = ""
    while time.time() < deadline:
        if db_path.exists():
            try:
                conn = sqlite3.connect(str(db_path), timeout=5)
                conn.execute("PRAGMA busy_timeout = 5000")
                row = conn.execute(
                    "SELECT name FROM sqlite_master WHERE type='table' AND name=?",
                    (table,),
                ).fetchone()
                if row:
                    return conn
                conn.close()
            except sqlite3.Error as exc:  # 数据库正被迁移/锁定
                last_error = str(exc)
        time.sleep(1)
    if last_error:
        log(f"等待数据库表 {table} 超时：{last_error}")
    else:
        log(f"等待数据库表 {table} 超时（{timeout}s）")
    return None


def table_columns(conn: sqlite3.Connection, table: str) -> set[str]:
    return {row[1] for row in conn.execute(f'PRAGMA table_info("{table}")')}


def safe_script_rel(script_path: str, source_id: str) -> str:
    """只允许写 data/spiders 下的相对路径，拒绝 ../ 和绝对路径。"""
    rel = (script_path or "").strip().replace("\\", "/")
    if not rel:
        rel = f"{source_id}/index.js"
    if rel.startswith("/") or ".." in Path(rel).parts:
        rel = f"{source_id}/index.js"
    return rel


def write_script(target: Path, content: str) -> str:
    target.parent.mkdir(parents=True, exist_ok=True)
    if target.exists():
        try:
            old = target.read_text(encoding="utf-8", errors="ignore")
        except OSError:
            old = None
        if old == content:
            return "unchanged"
        backup = target.with_name(target.name + ".bak-cast")
        if not backup.exists():
            try:
                shutil.copy2(target, backup)
            except OSError as exc:
                log(f"备份旧脚本失败（继续覆盖）：{exc}")
    target.write_text(content, encoding="utf-8")
    try:
        os.chmod(target, 0o644)
    except OSError:
        pass
    return "updated"


def upsert_source(conn: sqlite3.Connection, item: dict, content: str, spiders_dir: Path) -> str:
    name = item["name"]
    row = conn.execute(
        "SELECT id, script_path FROM spider_source WHERE name = ? ORDER BY priority DESC, time ASC LIMIT 1",
        (name,),
    ).fetchone()

    if row:
        source_id, script_path = row[0], row[1]
        rel = safe_script_rel(script_path, source_id)
        conn.execute(
            """
            UPDATE spider_source
               SET type = 'js',
                   language = 'javascript',
                   script_path = ?,
                   is_active = 1,
                   is_home_nav = ?,
                   is_searchable = 1,
                   remark = CASE WHEN remark IS NULL OR TRIM(remark) = ''
                                 THEN '内置源（omnibox-cast）' ELSE remark END
             WHERE id = ?
            """,
            (rel, item["home_nav"], source_id),
        )
        action = f"接管已有源 id={source_id}"
    else:
        source_id = f"cast_{item['slug']}"
        rel = f"{source_id}/index.js"
        now = datetime.now().astimezone().isoformat()
        conn.execute(
            """
            INSERT INTO spider_source
                (id, name, type, language, time, tags, script_path, remark,
                 is_active, is_home_nav, is_searchable, is_push, is_push_site, priority)
            VALUES (?, ?, 'js', 'javascript', ?, '[]', ?, '内置源（omnibox-cast）',
                    1, ?, 1, 0, 0, 0)
            """,
            (source_id, name, now, rel, item["home_nav"]),
        )
        action = f"新建内置源 id={source_id}"

    target = spiders_dir / rel
    state = write_script(target, content)
    return f"{action}，脚本 {state}: {target}"


def main() -> int:
    if os.environ.get("CAST_SEED_SPIDERS", "1").strip().lower() in {"0", "false", "no", "off"}:
        log("CAST_SEED_SPIDERS=0，跳过")
        return 0

    db_type = (os.environ.get("DATABASE_TYPE") or "sqlite").strip().lower()
    if db_type not in {"sqlite", "sqlite3", ""}:
        log(f"DATABASE_TYPE={db_type}，非 SQLite，跳过内置源注入")
        return 0

    data_dir = Path(os.environ.get("OMNIBOX_DATA") or os.environ.get("CAST_DATA_DIR") or "/app/data")
    spiders_dir = data_dir / "spiders"
    source_dir = Path(os.environ.get("CAST_SPIDERS") or "/opt/cast/spiders")
    db_path = data_dir / "data.sqlite"
    wait_seconds = env_int("CAST_SEED_WAIT", 60)

    if not source_dir.is_dir():
        log(f"内置脚本目录不存在：{source_dir}")
        return 1

    texts: dict[str, str] = {}
    for item in BUILTINS:
        path = source_dir / item["slug"] / "index.js"
        if not path.is_file():
            log(f"缺少内置脚本：{path}")
            return 1
        texts[item["slug"]] = path.read_text(encoding="utf-8")

    conn = wait_for_table(db_path, "spider_source", wait_seconds)
    if conn is None:
        return 1

    try:
        columns = table_columns(conn, "spider_source")
        missing = REQUIRED_COLUMNS - columns
        if missing:
            log(f"spider_source 缺列：{', '.join(sorted(missing))}，跳过")
            return 1

        for item in BUILTINS:
            for attempt in range(3):
                try:
                    result = upsert_source(conn, item, texts[item["slug"]], spiders_dir)
                    conn.commit()
                    log(result)
                    break
                except sqlite3.OperationalError as exc:
                    if attempt >= 2:
                        raise
                    log(f"数据库忙，重试（{exc}）")
                    time.sleep(0.5)
        conn.commit()
        log(f"完成：{len(BUILTINS)} 个内置源")
        return 0
    except Exception as exc:  # noqa: BLE001 - 启动期兜底，不能阻断上游
        log(f"注入失败：{exc}")
        return 1
    finally:
        try:
            conn.close()
        except Exception:
            pass


if __name__ == "__main__":
    sys.exit(main())
