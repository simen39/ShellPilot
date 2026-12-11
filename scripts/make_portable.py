"""Build a clean, self-contained ShellPilot zip from electron-builder's win-unpacked output."""

import argparse
import re
import shutil
import sqlite3
import zipfile
from pathlib import Path


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, required=True, help="win-unpacked directory")
    parser.add_argument("--destination", type=Path, required=True, help="portable directory")
    parser.add_argument("--zip", dest="zip_path", type=Path, required=True, help="output zip")
    parser.add_argument("--main", type=Path, required=True, help="application main.js for database schema")
    args = parser.parse_args()

    source = args.source.resolve()
    destination = args.destination.resolve()
    zip_path = args.zip_path.resolve()
    if not (source / "ShellPilot.exe").is_file():
        raise ValueError("source is missing ShellPilot.exe")
    if destination.exists() or zip_path.exists():
        raise FileExistsError("portable destination or zip already exists")
    if source in destination.parents or source == destination:
        raise ValueError("destination must be outside win-unpacked")
    if (source / "portable.flag").exists() or (source / "userdata").exists():
        raise ValueError("source must not contain a portable marker or user data")

    main_js = args.main.read_text(encoding="utf-8")
    schema_match = re.search(r"db\.exec\(`([\s\S]*?)`\);", main_js)
    if not schema_match or "${" in schema_match.group(1):
        raise ValueError("could not read the static SQLite schema from main.js")

    shutil.copytree(source, destination)
    (destination / "portable.flag").write_text("ShellPilot portable mode\n", encoding="utf-8")
    (destination / "README-portable.txt").write_text(
        "双击 ShellPilot.exe 即可运行。连接、快捷命令和设置保存在本目录的 userdata 中；移动程序时请连同 userdata 一起移动。\n",
        encoding="utf-8",
    )
    database_path = destination / "userdata" / "data" / "shellpilot.db"
    database_path.parent.mkdir(parents=True)
    database = sqlite3.connect(database_path)
    try:
        database.executescript(schema_match.group(1))
        for table in ("servers", "commands", "command_categories", "history"):
            if database.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0] != 0:
                raise ValueError(f"portable database is not empty: {table}")
        if database.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
            raise ValueError("portable database integrity check failed")
    finally:
        database.close()

    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as archive:
        for file in destination.rglob("*"):
            if file.is_file():
                archive.write(file, file.relative_to(destination.parent))
    print(f"Portable zip: {zip_path}")
    print(f"Empty database: {database_path}")


if __name__ == "__main__":
    main()
