"""Collect Windows installation evidence without running or changing the installed beta."""

import argparse
from contextlib import closing
from datetime import UTC, datetime, timedelta
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import sqlite3
import subprocess
import sys
import winreg

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "prototypes/web-shell"))
import pilot_support as pilot

SCENARIO = "windows-beta-install"
RECEIPT = "beta-install-plan.json"
PHASES = ("authorization", "installed", "startmenu", "trayclosed", "referencereopened")
IDENTIFIER = "com.duvanmesal.nexspace"
HOST = "NexSpace.exe"
CORE = f"core/{pilot.CORE}"
UNINSTALL = r"Software\Microsoft\Windows\CurrentVersion\Uninstall\NexSpace"
CODES = {"PASS": 0, "FAIL": 1, "BLOCKED": 2}
PACKAGE_ROOT = pilot.REPO / "artifacts/beta/windows"


class Blocked(Exception):
    pass


class Failed(Exception):
    pass


def local_data():
    return Path(os.environ["LOCALAPPDATA"]).resolve(strict=True)


def stamp():
    return datetime.now(UTC).isoformat(timespec="microseconds")


def child_path(root, relative):
    expected = root / relative
    path = expected.resolve()
    if path != expected or not path.is_relative_to(root) or path == root:
        raise Failed("Un recurso apunta fuera del directorio esperado.")
    return path


def check_file(path, expected):
    if not path.is_file():
        raise Blocked(f"Falta {path.name} en la ruta esperada.")
    actual = pilot.digest(path)
    if not re.fullmatch(r"[a-fA-F0-9]{64}", expected) or actual != expected.lower():
        raise Failed(f"El SHA-256 de {path.name} difiere del build.")
    return actual


def installer_version(path):
    env = dict(os.environ, NEXSPACE_ACCEPT_INSTALLER=str(path))
    command = "(Get-Item -LiteralPath $env:NEXSPACE_ACCEPT_INSTALLER -ErrorAction Stop).VersionInfo.ProductVersion"
    return subprocess.check_output([pilot.powershell(), "-NoProfile", "-NonInteractive", "-Command", command],
                                   env=env, timeout=15).decode("ascii").strip()


def package(storage, build, commit):
    if not re.fullmatch(r"[0-9a-f]{8}-[0-9a-f]{32}", build) or not re.fullmatch(r"[0-9a-f]{40}", commit):
        raise Failed("La identidad del build beta es inválida.")
    if not build.startswith(commit[:8] + "-"):
        raise Failed("El ID del build no corresponde al commit.")
    root = child_path(storage.resolve(), f"builds/{build}")
    manifest_path = child_path(root, "package.json")
    manifest = pilot.read_json(manifest_path)
    if (manifest["id"], manifest["commit"], manifest["productName"], manifest["identifier"],
        manifest["architecture"], manifest["installMode"]) != (build, commit, "NexSpace", IDENTIFIER, "x64", "currentUser"):
        raise Failed("El manifiesto no pertenece a esta distribución Windows x64 por usuario.")
    version = manifest["version"]
    if not re.fullmatch(r"\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?", version):
        raise Failed("La versión del manifiesto no es válida.")
    setup = f"NexSpace_{version}_x64-setup.exe"
    if manifest["installer"]["file"] != setup:
        raise Failed("La ruta del instalador no coincide con el nombre del paquete.")
    path = child_path(root, setup)
    sha = check_file(path, manifest["installer"]["sha256"])
    if path.stat().st_size != manifest["installer"]["bytes"] or installer_version(path) != version:
        raise Failed("El tamaño o la versión del instalador no coincide con el manifiesto.")
    hashes = {}
    for binary in (HOST, CORE):
        relative = f"payload/{binary}"
        file = child_path(root, relative)
        hashes[binary] = check_file(file, manifest["files"][relative])
        pilot.x64(file)
    return dict(buildId=build, gitSha=commit, dirty=manifest["dirty"], version=version,
                installer=str(path), installerSha256=sha, installerBytes=path.stat().st_size,
                manifest=str(manifest_path), manifestSha256=pilot.digest(manifest_path), binaries=hashes)


def environment():
    windows_build = sys.getwindowsversion().platform_version[2]
    if windows_build < 22000 or platform.machine().upper() not in ("AMD64", "X86_64"):
        raise Blocked("La aceptación requiere Windows 11 x64.")
    base = local_data()
    install, data = child_path(base, "NexSpace"), child_path(base, IDENTIFIER)
    return dict(windowsBuild=windows_build, install=str(install), database=str(child_path(data, "floating.db")),
                logs=str(child_path(data, "logs")))


def prepare(identity, folder, adapter, storage):
    save_plan(identity, folder, adapter, SCENARIO, active_package(storage), environment(), scope="application-restart")


def active_package(storage):
    status = pilot.read_json(storage / "build-status.json")
    if status["status"] != "ready":
        raise Blocked("No hay un paquete beta listo en artifacts/beta/windows.")
    return package(storage, status["id"], status["commit"])


def save_plan(identity, folder, adapter, scenario, evidence, host, *, receipt=RECEIPT, **fields):
    descriptor = pilot.read_json(folder / "session.json")
    pilot.require((descriptor["id"], descriptor["testId"]) == (identity, scenario), "Identidad de sesión incoherente.")
    plan = dict(evidence, **host, session=identity, test=scenario, preparedUtc=stamp(),
                runnerGitSha=descriptor["gitSha"], **fields)
    pilot.write_json(folder / receipt, plan)
    pilot.write_json(adapter, dict(buildId=plan["buildId"], gitSha=plan["gitSha"], dirty=plan["dirty"],
                                  database=plan["database"], nativeEvidence=str(folder / receipt)))


def binding(plan):
    return {key: plan[key] for key in ("session", "test", "buildId", "gitSha", "installerSha256", "preparedUtc")}


def context(identity, folder, scenario=SCENARIO, receipt=RECEIPT):
    plan = pilot.read_json(folder / receipt)
    descriptor = pilot.read_json(folder / "session.json")
    pilot.require((plan["session"], plan["test"], plan["buildId"], plan["gitSha"], plan["database"])
                  == (identity, scenario, descriptor["buildId"], descriptor["gitSha"], descriptor["database"])
                  and (descriptor["id"], descriptor["testId"]) == (identity, scenario),
                  "El recibo no coincide con la sesión de Windows.")
    return plan


def check_environment(plan):
    if any(plan[key] != value for key, value in environment().items()):
        raise Blocked("Usa el mismo entorno Windows y perfil de usuario que prepararon la sesión.")


def registration():
    fields = ("DisplayName", "DisplayVersion", "Publisher", "InstallLocation", "MainBinaryName", "UninstallString")
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, UNINSTALL, 0, winreg.KEY_READ) as entry:
            return {key: winreg.QueryValueEx(entry, key)[0] for key in fields}
    except FileNotFoundError as error:
        raise Blocked("Falta el registro NSIS de NexSpace en HKCU o está incompleto.") from error


def check_installation(plan):
    root = Path(plan["install"])
    row = registration()
    if (row["DisplayName"], row["DisplayVersion"], row["Publisher"], row["MainBinaryName"]) != (
            "NexSpace", plan["version"], "duvanmesal", HOST):
        raise Failed("La identidad registrada en HKCU difiere del instalador beta.")
    if not (pilot.same_path(row["InstallLocation"].strip('"'), root)
            and pilot.same_path(row["UninstallString"].strip('"'), child_path(root, "uninstall.exe"))):
        raise Failed("El registro NSIS apunta a una instalación distinta.")
    if not child_path(root, "uninstall.exe").is_file():
        raise Blocked("Falta el desinstalador registrado de NexSpace.")
    hashes = {binary: check_file(child_path(root, binary), plan["binaries"][binary]) for binary in (HOST, CORE)}
    if not Path(plan["database"]).is_file() or not Path(plan["logs"]).is_dir():
        raise Blocked("Falta SQLite o el directorio de logs del primer inicio.")
    return dict(scope="HKCU", version=row["DisplayVersion"], binaries=hashes,
                database=str(plan["database"]), logs=str(plan["logs"]))


def processes(plan):
    rows = pilot.processes(pilot.powershell())
    root = Path(plan["install"])
    candidates = {Path(file).name.casefold(): [] for file in (HOST, CORE)}
    expected = {Path(file).name.casefold(): root / file for file in (HOST, CORE)}
    for row in rows:
        name = row["Name"].casefold()
        if name in expected and not row["ExecutablePath"]:
            raise Blocked("Windows no devolvió la ruta de un proceso NexSpace. Comprueba la sesión del operador.")
        if name in expected and pilot.same_path(row["ExecutablePath"], expected[name]):
            candidates[name].append(row)
    return rows, candidates[HOST.casefold()], candidates[pilot.CORE.casefold()]


def live(plan):
    rows, hosts, cores = processes(plan)
    if len(hosts) != 1 or len(cores) != 1 or cores[0]["ParentProcessId"] != hosts[0]["ProcessId"]:
        raise Blocked("Abre la instalación desde Inicio y deja NexDock abierto para identificar un host y su NexCore.")
    host, core = pilot.pid_key(hosts[0]), pilot.pid_key(cores[0])
    tree = pilot.process_tree(rows, host)
    if core not in tree:
        raise Blocked("NexCore no pertenece al árbol de la instalación.")
    return dict(host=list(host), core=list(core), tree=sorted(map(list, tree)))


def started_after(sample, checkpoint):
    epoch = datetime(1601, 1, 1, tzinfo=UTC)
    moment = datetime.fromisoformat(checkpoint["observedUtc"])
    return all(epoch + timedelta(microseconds=int(sample[key][1]) // 10) > moment for key in ("host", "core"))


def closed(plan, live_sample):
    rows, hosts, cores = processes(plan)
    remaining = {pilot.pid_key(row) for row in rows} & set(map(tuple, live_sample["tree"]))
    if hosts or cores or remaining:
        raise Blocked("Todavía hay procesos observables de la beta. Sal desde la bandeja y vuelve a comprobar.")
    return dict(observedProcesses=len(live_sample["tree"]), remaining=[])


def snapshot_stamp(database):
    for suffix in ("-wal", "-journal"):
        if database.with_name(database.name + suffix).exists():
            raise Blocked("SQLite mantiene un WAL o journal. Cierra la beta normalmente antes de verificar.")
    stat = database.stat()
    return stat.st_ino, stat.st_size, stat.st_mtime_ns


def path_key(path):
    return os.path.normcase(os.path.normpath(path))


def reference_probe(database, *, path=None, earlier=None):
    if earlier is None and (not path or not Path(path).is_absolute()):
        raise Blocked("Indica con -Reference la ruta absoluta del recurso de prueba ya agregado.")
    before = snapshot_stamp(database)
    try:
        # Read the closed database without SQLite locks or creation of WAL/SHM files in user data.
        with closing(sqlite3.connect(database.as_uri() + "?mode=ro&immutable=1", uri=True)) as connection:
            if connection.execute("PRAGMA user_version").fetchone()[0] < 3:
                raise Blocked("El esquema de la biblioteca no corresponde a esta beta.")
            profile = connection.execute("SELECT active_id FROM profile_state JOIN profiles ON profiles.id=active_id WHERE profile_state.id=1").fetchone()
            if not profile:
                raise Blocked("No se pudo comprobar el perfil activo de la biblioteca.")
            if earlier is not None and profile[0] != earlier["profile"]:
                raise Blocked("Vuelve al perfil que tenía la referencia al registrar TrayClosed.")
            sql = "SELECT i.id, ci.container_id, i.target FROM items i JOIN container_items ci ON ci.item_id=i.id"
            if earlier is None:
                key = path_key(path)
                candidates = connection.execute(sql + " WHERE i.target_key=? OR i.target=?", (key.upper(), path))
                rows = [row for row in candidates if path_key(row[2]) == key]
            else:
                rows = connection.execute(sql + " WHERE i.id=? AND ci.container_id=?",
                                          (earlier["item"], earlier["container"])).fetchall()
    except sqlite3.Error as error:
        raise Blocked("SQLite no pudo leer una vista estable de la biblioteca cerrada.") from error
    if before != snapshot_stamp(database):
        raise Blocked("SQLite cambió durante la lectura. Espera a que termine el cierre.")
    if len(rows) != 1:
        if earlier is not None:
            raise Failed("La referencia original ya no está en el mismo contenedor tras reabrir la beta.")
        raise Blocked("La ruta debe identificar una única referencia en el perfil activo.")
    item, container, target = rows[0]
    result = dict(profile=profile[0], item=item, container=container,
                  targetSha256=hashlib.sha256(path_key(target).encode("utf-8")).hexdigest())
    if earlier is not None and result != earlier:
        raise Failed("La identidad o el destino de la referencia cambió después de reabrir.")
    return result


def read_checkpoints(folder, plan, phases=PHASES, prefix="beta-install"):
    records = {}
    last = plan["preparedUtc"]
    for phase in phases:
        path = folder / f"{prefix}-{phase}.json"
        if not path.is_file():
            break
        row = pilot.read_json(path)
        pilot.require(row["phase"] == phase and all(row[key] == value for key, value in binding(plan).items())
                      and row["observedUtc"] > last and row["operator"]["outcome"] in ("pass", "fail", "blocked")
                      and row["operator"]["note"].strip(), "La observación está incompleta o pertenece a otra sesión.")
        records[phase] = row
        last = row["observedUtc"]
        if row["operator"]["outcome"] != "pass" or row.get("technicalFailure"):
            break
    return records


def observe(folder, plan, phase, operator, reference):
    records = read_checkpoints(folder, plan)
    if phase in records and records[phase]["operator"]["outcome"] != "blocked":
        raise Blocked("La fase ya tiene una observación definitiva en esta sesión.")
    if any(prior not in records or records[prior]["operator"]["outcome"] != "pass" or records[prior].get("technicalFailure")
           for prior in PHASES[:PHASES.index(phase)]):
        raise Blocked("Completa en orden las fases anteriores de la misma sesión.")
    outcome, note = operator["outcome"], operator["note"].strip()
    pilot.require(outcome in ("pass", "fail", "blocked") and note, "Falta la observación explícita del operador.")
    check_environment(plan)
    row = dict(binding(plan), phase=phase, observedUtc=stamp(), operator=dict(outcome=outcome, note=note), technical={})
    reason = "Observación registrada. Completa el recorrido y ejecuta -Verify."
    status = "FAIL" if outcome == "fail" else "BLOCKED"
    try:
        if outcome == "pass":
            if phase == "installed":
                row["technical"] = check_installation(plan)
            elif phase in ("startmenu", "referencereopened"):
                row["technical"] = live(plan)
                prior = "installed" if phase == "startmenu" else "trayclosed"
                if not started_after(row["technical"], records[prior]):
                    raise Blocked("La instancia ya estaba abierta. Completa esta apertura desde Inicio tras la fase anterior.")
            elif phase == "trayclosed":
                row["technical"] = closed(plan, records["startmenu"]["technical"])
                row["technical"]["reference"] = reference_probe(Path(plan["database"]), path=reference)
    except Failed as error:
        status, reason = "FAIL", str(error)
        row["technicalFailure"] = reason
    return dict(status=status, checkpoint=row, session=plan["session"], reason=reason)


def verify(folder, plan, storage):
    records = read_checkpoints(folder, plan)
    for phase, row in records.items():
        if row["operator"]["outcome"] == "fail" or row.get("technicalFailure"):
            return dict(status="FAIL", reason=row.get("technicalFailure") or f"El operador registró un fallo en {phase}.",
                        failedPhase=phase, observations=records)
    missing = [phase for phase in PHASES if records.get(phase, {}).get("operator", {}).get("outcome") != "pass"]
    if missing:
        return dict(status="BLOCKED", reason="Faltan observaciones físicas aprobadas.", pending=missing, observations=records)
    check_environment(plan)
    current = package(storage, plan["buildId"], plan["gitSha"])
    if any(plan[key] != value for key, value in current.items()):
        raise Failed("Cambió el paquete vinculado a la sesión.")
    install = check_installation(plan)
    if install != records["installed"]["technical"]:
        raise Failed("Cambió la instalación registrada después de la observación.")
    start, end = (records[phase]["technical"] for phase in ("startmenu", "referencereopened"))
    if (not started_after(start, records["installed"]) or not started_after(end, records["trayclosed"])
            or not all(sample[key] in sample["tree"] for sample in (start, end) for key in ("host", "core"))
            or any(start[key] == end[key] for key in ("host", "core"))):
        raise Failed("Las observaciones no acreditan dos árboles distintos de NexSpace y NexCore.")
    first_exit = records["trayclosed"]["technical"]
    if first_exit["remaining"] or first_exit["observedProcesses"] != len(start["tree"]):
        raise Failed("El cierre registrado no acredita la salida del primer árbol.")
    final_exit = closed(plan, end)
    reference = reference_probe(Path(plan["database"]), earlier=first_exit["reference"])
    return dict(status="PASS", reason="Instalación por usuario y recorrido físico acreditados, con referencia persistida tras reabrir NexSpace.",
                observations=records, installation=install, finalExit=final_exit, reference=reference)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("prepare", "observe", "verify"))
    parser.add_argument("session")
    parser.add_argument("evidence", type=Path)
    parser.add_argument("--adapter", type=Path)
    parser.add_argument("--phase", choices=PHASES)
    parser.add_argument("--operator", type=Path)
    parser.add_argument("--reference")
    args = parser.parse_args()
    pilot.session_path(args.session)
    folder = args.evidence.resolve(strict=True)
    pilot.require(folder.name == args.session, "La carpeta de evidencia no corresponde a la sesión.")
    try:
        if args.mode == "prepare":
            prepare(args.session, folder, args.adapter, PACKAGE_ROOT)
            return 0
        plan = context(args.session, folder)
        result = (observe(folder, plan, args.phase, pilot.read_json(args.operator), args.reference)
                  if args.mode == "observe" else verify(folder, plan, PACKAGE_ROOT))
    except Failed as error:
        result = dict(status="FAIL", reason=str(error))
    except (Blocked, OSError, subprocess.SubprocessError) as error:
        result = dict(status="BLOCKED", reason=str(error))
    result.update(session=args.session, osRestart="NOT_TESTED")
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return CODES[result["status"]]


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (RuntimeError, KeyError, ValueError) as error:
        print(f"ERROR: {error}", file=sys.stderr)
        sys.exit(3)
