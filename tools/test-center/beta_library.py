"""Back up and fingerprint a closed NexSpace beta library without opening it for writes."""

from contextlib import closing, contextmanager
from datetime import UTC, datetime
import hashlib
import json
import msvcrt
from pathlib import Path
import sqlite3
import sys
import uuid

import beta_install as beta

BACKUPS = beta.pilot.REPO / "artifacts/beta/backups"
APP_NAMES = {beta.HOST.casefold(), beta.pilot.CORE.casefold(), beta.pilot.HOST.casefold(), "nexspace.ui.exe"}
QUERIES = {
    "profiles": "SELECT id,name,snapshot FROM profiles ORDER BY id",
    "profileSettings": "SELECT active_id,default_id,restore_last FROM profile_state WHERE id=1",
    "containers": ("SELECT id,name,sort_order,is_collapsed,is_position_locked,view_mode,accent_key,"
                   "monitor_key,x,y,width,height FROM containers ORDER BY id"),
    "references": "SELECT id,kind,target,target_key FROM items ORDER BY id",
    "containerReferences": "SELECT container_id,item_id,sort_order,display_name FROM container_items ORDER BY container_id,item_id",
    "workspace": "SELECT definition FROM workspace_state WHERE id=1",
}


def ensure_closed():
    rows = beta.pilot.processes(beta.pilot.powershell())
    if any(row["Name"].casefold() in APP_NAMES for row in rows):
        raise beta.Blocked("Cierra completamente NexSpace y NexCore antes de leer la biblioteca.")


@contextmanager
def inactive(database):
    ensure_closed()
    # Use the installed host's existing lock without creating, truncating or writing it.
    lock = beta.child_path(database.parent, "instance.lock")
    with lock.open("r+b") as handle:
        try:
            msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
        except OSError as error:
            raise beta.Blocked("La biblioteca sigue bloqueada por NexSpace.") from error
        try:
            ensure_closed()
            before = beta.snapshot_stamp(database)
            yield
            if beta.snapshot_stamp(database) != before:
                raise beta.Blocked("La biblioteca cambió durante la comprobación.")
        finally:
            msvcrt.locking(handle.fileno(), msvcrt.LK_UNLCK, 1)


def digest_rows(rows):
    return hashlib.sha256(json.dumps(rows, sort_keys=True, ensure_ascii=False).encode("utf-8")).hexdigest()


def library_state(database, *, integrity=False):
    try:
        with closing(sqlite3.connect(database.as_uri() + "?mode=ro&immutable=1", uri=True)) as db:
            if integrity and (db.execute("PRAGMA integrity_check").fetchall() != [("ok",)]
                              or db.execute("PRAGMA foreign_key_check").fetchone() is not None):
                raise beta.Failed("La copia SQLite no superó la comprobación de integridad.")
            version = db.execute("PRAGMA user_version").fetchone()[0]
            tables = {table: db.execute(query).fetchall() for table, query in QUERIES.items()}
            if version < 3 or not tables["profileSettings"] or not tables["workspace"]:
                raise beta.Blocked("La biblioteca carece del perfil activo o del formato esperado de la beta.")
    except sqlite3.Error as error:
        raise beta.Blocked("SQLite no pudo leer el esquema de la biblioteca cerrada.") from error
    tables["workspace"] = [json.loads(row[0]) for row in tables["workspace"]]
    tables["profiles"] = [(pid, name, json.loads(snapshot) if snapshot else None)
                          for pid, name, snapshot in tables["profiles"]]
    return dict(schema=version, activeProfile=tables["profileSettings"][0][0],
                counts={name: len(rows) for name, rows in tables.items()},
                fingerprints={name: digest_rows(rows) for name, rows in tables.items()})


def backup(database, root=None):
    """Caller holds inactive(). A receipt is published only after validation."""
    root = (BACKUPS if root is None else root).resolve()
    if root.is_relative_to(database.parent) or database.parent.is_relative_to(root):
        raise beta.Failed("El respaldo requiere un directorio independiente de los datos de NexSpace.")
    folder = root / (datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ") + "-" + uuid.uuid4().hex)
    folder.mkdir(parents=True, exist_ok=False)
    target = folder / "floating.db"
    before = beta.snapshot_stamp(database)
    original_hash = beta.pilot.digest(database)
    state = library_state(database)
    with (closing(sqlite3.connect(database.as_uri() + "?mode=ro&immutable=1", uri=True)) as source,
          closing(sqlite3.connect(target)) as destination):
        source.backup(destination)
    if (beta.snapshot_stamp(database) != before or beta.pilot.digest(database) != original_hash):
        raise beta.Blocked("La base original cambió durante el respaldo.")
    if library_state(target, integrity=True) != state:
        raise beta.Failed("El respaldo no conserva el estado lógico de la biblioteca.")
    result = dict(status="PASS", createdUtc=beta.stamp(), originalSha256=original_hash,
                  files={target.name: beta.pilot.digest(target)}, library=state, integrity="ok",
                  manifest=str(folder / "manifest.json"))
    beta.pilot.write_json(folder / "manifest.json", result)
    return result


def verify_backup(receipt, root=None):
    folder = Path(receipt["manifest"]).parent
    root = (BACKUPS if root is None else root).resolve()
    if folder != beta.child_path(root, folder.name):
        raise beta.Failed("El respaldo no corresponde al directorio autorizado.")
    if beta.pilot.read_json(folder / "manifest.json") != receipt or receipt["status"] != "PASS":
        raise beta.Failed("Cambió el manifiesto del respaldo.")
    target = beta.child_path(folder, "floating.db")
    beta.check_file(target, receipt["files"][target.name])
    if library_state(target, integrity=True) != receipt["library"]:
        raise beta.Failed("Cambió la biblioteca respaldada.")


def file_receipt(reference):
    if not reference or not Path(reference).is_absolute() or not Path(reference).is_file():
        raise beta.Blocked("Indica la ruta absoluta del archivo de prueba existente con -Reference.")
    file = Path(reference)
    before = file.stat()
    sha = beta.pilot.digest(file)
    after = file.stat()
    if (before.st_ino, before.st_size, before.st_mtime_ns) != (after.st_ino, after.st_size, after.st_mtime_ns):
        raise beta.Blocked("El archivo de prueba cambió durante la lectura.")
    return dict(name=file.name, sha256=sha, bytes=after.st_size)


def main():
    if sys.argv[1:] != ["backup"]:
        raise ValueError("Uso: beta_library.py backup")
    database = Path(beta.environment()["database"])
    with inactive(database):
        result = backup(database)
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    try:
        main()
    except (beta.Blocked, OSError) as error:
        print(f"BLOCKED · {error}", file=sys.stderr)
        sys.exit(2)
    except (beta.Failed, RuntimeError, ValueError, sqlite3.Error) as error:
        print(f"FAIL · {error}", file=sys.stderr)
        sys.exit(1)
