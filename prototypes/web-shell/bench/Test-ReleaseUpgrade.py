"""Release Ready 0.3.0 · data upgrade 0.2.0-beta.1 -> 0.3.0-beta.1 with the real binaries of both builds.

Isolated: every run uses a temporary library (%TEMP%\\NexSpace-Phase4-beta-*), never the installed beta or its data.
Steps:
  0. 0.2.0-beta.1 creates the library; its own NexCore adds a profile, a reference to an isolated test file and a
     collapsed container (the same IPC as Test-WindowsBeta persistence).
  1. 0.2.0-beta.1 opens it and closes (smoke mode).
  2. 0.3.0-beta.1 opens it: it must make a `version-change` backup before touching it, write app-version.json
     and keep every table identical.
  3. 0.3.0-beta.1 opens it again: no new backup (idempotent).
Writes upgrade.json with logical hashes per table (content, not file bytes) for each step.

Usage: python Test-ReleaseUpgrade.py <old build folder> <new build folder> <output folder>
"""
from contextlib import closing
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import shutil
import sqlite3
import sys
import tempfile

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
import pilot_support as pilot

spec = importlib.util.spec_from_file_location("beta", HERE / "Test-WindowsBeta.py")
beta = importlib.util.module_from_spec(spec)
spec.loader.exec_module(beta)


def logical(db):
    """sha256 of every table's rows (sorted), so equal content means equal hashes even if pages move."""
    out = {}
    with closing(sqlite3.connect(Path(db).as_uri() + "?mode=ro", uri=True)) as c:
        tables = [r[0] for r in c.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")]
        for t in tables:
            rows = sorted(repr(r) for r in c.execute(f'SELECT * FROM "{t}"'))
            out[t] = {"rows": len(rows), "sha256": hashlib.sha256("\n".join(rows).encode()).hexdigest()}
        out["_userVersion"] = c.execute("PRAGMA user_version").fetchone()[0]
        out["_quickCheck"] = c.execute("PRAGMA quick_check").fetchone()[0]
    return out


def main(old, new, output):
    old, new = Path(old), Path(new)
    output = Path(output)
    output.mkdir(parents=True, exist_ok=True)
    report = {"status": "FAIL", "steps": []}
    data = Path(tempfile.mkdtemp(prefix="NexSpace-Phase4-beta-rr-"))
    stage = Path(tempfile.mkdtemp(prefix="NexSpace-Phase4-beta-rr-stage-"))
    try:
        env = os.environ.copy()
        for name in tuple(env):
            if name.upper().startswith(("NEXSPACE_", "DOTNET_", "CARGO_", "RUSTUP_", "WEBVIEW2_")):
                del env[name]
        shell = pilot.powershell()
        meta = pilot.read_json(old / "package.json")
        payload = stage / meta["id"]
        shutil.copytree(old / "payload", payload)
        first = beta.start_and_close(payload / "NexSpace.exe", stage, data, env, shell, meta)
        original = stage / "Referencia-Release.txt"
        original.write_bytes(b"Archivo de prueba aislado de NexSpace.\n")
        core = payload / "core/NexSpace.CorePilot.exe"
        profile = beta.ipc(core, data, env, [{"op": "createProfile", "name": "Perfil DEMO", "flag": True, "profile": first["profile"]}])[0]
        manifest = beta.ipc(core, data, env, [{"op": "switchProfile", "target": profile, "profile": first["profile"]}, {"op": "manifest"}])[1]
        group = next(row["id"] for row in manifest["groups"] if row["name"] == "Archivos")
        beta.ipc(core, data, env, [{"op": "add", "target": group, "profile": profile, "path": str(original)},
                                   {"op": "collapse", "target": group, "profile": profile, "flag": True}])
        report["seed"] = {"profile": profile, "reference": original.name, "referenceSha256": pilot.digest(original),
                          "library": logical(data / "floating.db")}
        for label, folder in (("0.2.0-beta.1", old), ("0.3.0-beta.1", new), ("0.3.0-beta.1 (segundo inicio)", new)):
            meta = pilot.read_json(folder / "package.json")
            payload = stage / meta["id"]
            if not payload.exists():
                shutil.copytree(folder / "payload", payload)
            runtime = beta.start_and_close(payload / "NexSpace.exe", stage, data, env, shell, meta)
            backups = sorted(p.name for p in (data / "backups").iterdir() if p.is_dir() and "version-change" in p.name) if (data / "backups").exists() else []
            marker = pilot.read_json(data / "app-version.json") if (data / "app-version.json").exists() else None
            report["steps"].append({"version": label, "build": meta["id"], "windows": runtime["windows"],
                                    "remainingProcesses": runtime["remaining"], "versionBackups": backups,
                                    "marker": marker, "library": logical(data / "floating.db")})
        s1, s2, s3 = report["steps"]
        pilot.require(s1["library"]["_quickCheck"] == "ok" and s1["versionBackups"] == [] and s1["marker"] is None,
                      "0.2.0 no abrió la biblioteca como se esperaba.")
        pilot.require(len(s2["versionBackups"]) == 1 and s2["marker"]["version"] == "0.3.0-beta.1",
                      "0.3.0 no hizo la copia de cambio de versión o no anotó la versión.")
        folder = data / "backups" / s2["versionBackups"][0]
        manifest = pilot.read_json(folder / "manifest.json")
        copy = logical(folder / "floating.db")
        pilot.require(manifest["quickCheck"] == "ok" and manifest["method"] == "sqlite-online-backup-api"
                      and manifest["toVersion"] == "0.3.0-beta.1" and pilot.digest(folder / "floating.db") == manifest["sha256"].lower(),
                      "El manifiesto de la copia no es coherente.")
        pilot.require(copy == s1["library"], "La copia no reproduce la biblioteca que dejó 0.2.0.")
        pilot.require(s2["library"] == s1["library"] == s3["library"], "0.3.0 alteró el contenido de la biblioteca.")
        pilot.require(s3["versionBackups"] == s2["versionBackups"], "El segundo inicio repitió la copia.")
        pilot.require(pilot.digest(original) == report["seed"]["referenceSha256"], "Se alteró el archivo referenciado.")
        reference = "SELECT i.target,c.name FROM items i JOIN container_items ci ON i.id=ci.item_id JOIN containers c ON c.id=ci.container_id"
        pilot.require(beta.query(data / "floating.db", reference) == [(str(original), "Archivos")], "La referencia no sobrevivió.")
        report.update(status="PASS", backupManifest=manifest, backupLogicalEqualsLibrary=True)
        return 0
    except Exception as error:  # noqa: BLE001 - recorded as evidence
        report["reason"] = f"{type(error).__name__}: {error}"
        return 1
    finally:
        pilot.write_json(output / "upgrade.json", report)
        shutil.rmtree(stage, ignore_errors=True)
        shutil.rmtree(data, ignore_errors=True)
        print(json.dumps({"status": report["status"], "reason": report.get("reason")}, ensure_ascii=True))


if __name__ == "__main__":
    sys.exit(main(*sys.argv[1:4]))
