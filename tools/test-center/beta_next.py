"""Record physical restart and installer transitions. All Windows actions are operator-owned."""

import argparse
from datetime import datetime
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
import winreg

import beta_install as beta
import beta_library as library

RESTART = "windows-beta-restart"
UNINSTALL = "windows-beta-uninstall"
UPGRADE = "windows-beta-upgrade"
PHASES = {
    RESTART: ("restartbaseline", "beforerestart", "afterrestart", "restartclosed"),
    UNINSTALL: ("transitionbefore", "uninstalled", "reinstalled", "transitionclosed"),
    UPGRADE: ("transitionbefore", "upgraded", "transitionclosed"),
}
PREFIX = "beta-next"
RECEIPT = f"{PREFIX}-plan.json"
ABORTED = (beta.Blocked, OSError, subprocess.SubprocessError)


def powershell(command):
    result = subprocess.check_output([beta.pilot.powershell(), "-NoProfile", "-NonInteractive", "-Command",
                                      "[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);"
                                      "$ErrorActionPreference='Stop';" + command], timeout=20)
    return json.loads(result.decode("utf-8-sig"))


def windows_identity():
    row = powershell("$computer=Get-CimInstance Win32_ComputerSystem;"
                     "$product=Get-CimInstance Win32_ComputerSystemProduct;"
                     "$machine=Get-ItemPropertyValue 'HKLM:\\SOFTWARE\\Microsoft\\Cryptography' MachineGuid;"
                     "@{maker=$computer.Manufacturer;model=$computer.Model;uuid=$product.UUID;machine=$machine} | ConvertTo-Json -Compress")
    maker, model = row["maker"].casefold(), row["model"].casefold()
    vm = (maker == "microsoft corporation" and model == "virtual machine"
          or "vmware" in maker or model in ("virtualbox", "kvm", "standard pc (q35 + ich9, 2009)")
          or "parallels" in maker)
    return dict(machineSha256=hashlib.sha256((row["uuid"] + "|" + row["machine"]).encode()).hexdigest(), vm=vm)


def moment(value):
    result = datetime.fromisoformat(value)
    if result.utcoffset() is None:
        raise ValueError("La hora de Windows debe contener zona horaria.")
    return result


def boot_evidence():
    row = powershell("$os=Get-CimInstance Win32_OperatingSystem;"
                     "$event=Get-WinEvent -FilterHashtable @{LogName='System';ProviderName='Microsoft-Windows-Kernel-General';Id=12} -MaxEvents 1;"
                     "$xml=[xml]$event.ToXml();"
                     "$start=($xml.Event.EventData.Data | Where-Object {$_.Name -eq 'StartTime'}).'#text';"
                     "@{bootUtc=$os.LastBootUpTime.ToUniversalTime().ToString('o');eventStartUtc=$start;"
                     "eventUtc=$event.TimeCreated.ToUniversalTime().ToString('o');recordId=$event.RecordId;"
                     "eventId=$event.Id;provider=$event.ProviderName} | ConvertTo-Json -Compress")
    validate_boot(row)
    return row


def validate_boot(row):
    boot = moment(row["bootUtc"])
    if (row["eventId"] != 12 or row["provider"] != "Microsoft-Windows-Kernel-General" or row["recordId"] <= 0
            or moment(row["eventStartUtc"]) != boot or abs((moment(row["eventUtc"]) - boot).total_seconds()) > 120):
        raise beta.Blocked("El evento 12 de Kernel-General no coincide con el arranque de Windows.")
    return boot


def require_restart(before, after, closed_utc):
    first, second = validate_boot(before), validate_boot(after)
    if second <= max(first, moment(closed_utc)) or after["recordId"] <= before["recordId"]:
        raise beta.Blocked("Falta un arranque nuevo de Windows posterior al cierre inicial de NexSpace.")


def version_key(version):
    release, sep, suffix = version.partition("-")
    tokens = tuple((0, int(word)) if word.isdecimal() else (1, word) for word in suffix.split(".")) if suffix else ()
    return tuple(map(int, release.split("."))), not sep, tokens


def package_inventory():
    entries = []
    for path in beta.PACKAGE_ROOT.glob("builds/*/package.json"):
        row = beta.pilot.read_json(path)
        name = row["installer"]["file"]
        if (row["id"] == path.parent.name and name == f"NexSpace_{row['version']}_x64-setup.exe"
                and re.fullmatch(r"\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?", row["version"])
                and (path.parent / name).is_file()):
            entries.append(row)
    return sorted(entries, key=lambda row: (version_key(row["version"]), row["id"]))


def choose_upgrade(entries, before):
    candidates = [row for row in entries if version_key(row["version"]) > version_key(before["version"])
                  and row["id"] != before["buildId"] and row["installer"]["sha256"].lower() != before["installerSha256"]]
    if not candidates:
        raise beta.Blocked("Falta un segundo NSIS verificable con una versión posterior y un SHA-256 distinto.")
    row = candidates[-1]
    return beta.package(beta.PACKAGE_ROOT, row["id"], row["commit"])


def installed_package(host, entries):
    version = beta.registration()["DisplayVersion"]
    sha = beta.pilot.digest(beta.child_path(Path(host["install"]), beta.HOST))
    for row in entries:
        if row["version"] == version and row["files"][f"payload/{beta.HOST}"].lower() == sha:
            evidence = beta.package(beta.PACKAGE_ROOT, row["id"], row["commit"])
            beta.check_installation(dict(host, **evidence))
            return evidence
    raise beta.Blocked("No se encontró el NSIS original correspondiente a los binarios instalados.")


def prepare(identity, folder, adapter, scenario):
    machine = windows_identity()
    entries = package_inventory()
    fields = {}
    if scenario == RESTART:
        boot_evidence()
    else:
        versions = sorted({row["version"] for row in entries}, key=version_key)
        requirements = []
        if not machine["vm"]:
            requirements.append("Falta una VM Windows 11 x64 independiente con datos desechables.")
        if scenario == UPGRADE and len(versions) < 2:
            requirements.append("Falta un segundo instalador de versión superior. Versiones locales: " + (", ".join(versions) or "ninguna") + ".")
        if requirements:
            raise beta.Blocked(" ".join(requirements))
    host = beta.environment()
    initial = installed_package(host, entries)
    if scenario == UPGRADE:
        fields["nextPackage"] = choose_upgrade(entries, initial)
    beta.save_plan(identity, folder, adapter, scenario, initial, host, receipt=RECEIPT, machine=machine, **fields)


def check_machine(plan):
    beta.check_environment(plan)
    if windows_identity() != plan["machine"] or (plan["test"] != RESTART and not plan["machine"]["vm"]):
        raise beta.Blocked("Usa el mismo Windows, cuenta y entorno aislado con los que se preparó el ensayo.")


def check_package(evidence):
    current = beta.package(beta.PACKAGE_ROOT, evidence["buildId"], evidence["gitSha"])
    if any(evidence[key] != value for key, value in current.items()):
        raise beta.Failed("Cambió el instalador o su manifiesto después de preparar el ensayo.")


def shortcuts():
    roots = powershell("@{menu=[Environment]::GetFolderPath('Programs');"
                       "desktop=[Environment]::GetFolderPath('DesktopDirectory')} | ConvertTo-Json -Compress")
    menu, desktop = Path(roots["menu"]), Path(roots["desktop"])
    return dict(menu=sorted(str(path) for path in menu.rglob("NexSpace.lnk") if path.is_file()),
                desktop=(desktop / "NexSpace.lnk").is_file())


def require_uninstalled(plan):
    library.ensure_closed()
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, beta.UNINSTALL, 0, winreg.KEY_READ):
            raise beta.Failed("La entrada de instalación NSIS sigue presente en HKCU.")
    except FileNotFoundError:
        pass
    root = Path(plan["install"])
    residue = sorted(str(path.relative_to(root)) for path in root.rglob("*")
                     if path.suffix.casefold() in (".dll", ".exe") and path.is_file())
    links = shortcuts()
    if residue or links["menu"] or links["desktop"]:
        raise beta.Failed("Quedaron binarios o accesos de NexSpace tras desinstalar.")
    return dict(hkcuAbsent=True, binariesRemaining=residue, shortcuts=links)


def migration_files(database):
    root = beta.child_path(database.parent, "backups")
    return sorted(path.name for path in root.glob("floating.db.pre-v*.bak") if path.is_file())


def compare_state(before, after, *, upgrading=False):
    if (before["activeProfile"], before["fingerprints"]) != (after["activeProfile"], after["fingerprints"]):
        raise beta.Failed("Cambió el perfil, la configuración, la geometría o las referencias guardadas.")
    if after["schema"] < before["schema"] or (after["schema"] != before["schema"] and not upgrading):
        raise beta.Failed("La versión de esquema cambió fuera del alcance esperado.")


def snapshot(plan, reference, *, initial=None, backup=False):
    database = Path(plan["database"])
    with library.inactive(database):
        state = library.library_state(database, integrity=True)
        if initial:
            compare_state(initial["library"], state, upgrading=plan["test"] == UPGRADE)
        identity = beta.reference_probe(database, path=reference)
        file = library.file_receipt(reference)
        if initial:
            if (identity, file) != (initial["reference"], initial["original"]):
                raise beta.Failed("Cambió la referencia de prueba o el SHA-256 del archivo original.")
        result = dict(library=state, reference=identity, original=file, databaseSha256=beta.pilot.digest(database))
        if backup:
            result["backup"] = library.backup(database)
            if plan["test"] == UPGRADE:
                result["migrationFiles"] = migration_files(database)
        return result


def require_migration_backup(plan, initial, current):
    if current["library"]["schema"] == initial["library"]["schema"]:
        return None
    database = Path(plan["database"])
    root = beta.child_path(database.parent, "backups")
    for name in sorted(set(migration_files(database)) - set(initial["migrationFiles"])):
        path = beta.child_path(root, name)
        if library.library_state(path, integrity=True) == initial["library"]:
            return dict(file=name, sha256=beta.pilot.digest(path))
    raise beta.Failed("Cambió el esquema y falta un respaldo de migración íntegro del estado inicial.")


def sample_reboot(plan, phase, records, reference):
    boot = boot_evidence()
    if phase == "restartbaseline":
        processes = beta.live(plan)
        if not beta.started_after(processes, {"observedUtc": plan["preparedUtc"]}):
            raise beta.Blocked("Abre NexSpace desde Inicio después de preparar la sesión.")
        return dict(boot=boot, processes=processes, installation=beta.check_installation(plan))
    first = records["restartbaseline"]["technical"]
    if phase == "beforerestart":
        if boot != first["boot"]:
            raise beta.Blocked("Vuelve a iniciar el recorrido. Cambió el arranque antes de registrar el cierre inicial.")
        return dict(boot=boot, closure=beta.closed(plan, first["processes"]), **snapshot(plan, reference, backup=True))
    row = records["beforerestart"]
    initial = row["technical"]
    require_restart(initial["boot"], boot, row["observedUtc"])
    if phase == "afterrestart":
        processes = beta.live(plan)
        if not beta.started_after(processes, {"observedUtc": boot["bootUtc"]}):
            raise beta.Blocked("Los procesos no corresponden al arranque nuevo de Windows.")
        return dict(boot=boot, processes=processes, installation=beta.check_installation(plan))
    second = records["afterrestart"]["technical"]
    if boot != second["boot"]:
        raise beta.Blocked("Cambió el arranque después de observar la apertura posterior.")
    return dict(boot=boot, closure=beta.closed(plan, second["processes"]), **snapshot(plan, reference, initial=initial))


def sample_transition(plan, phase, records, reference):
    if phase == "transitionbefore":
        registered = beta.check_installation(plan)
        links = shortcuts()
        if not links["menu"]:
            raise beta.Blocked("La entrada inicial de Inicio no se encontró.")
        return dict(installation=registered, shortcuts=links, **snapshot(plan, reference, backup=True))
    row = records["transitionbefore"]
    initial = row["technical"]
    if phase == "uninstalled":
        removed = require_uninstalled(plan)
        if not Path(plan["database"]).is_file():
            raise beta.Failed("La desinstalación eliminó la biblioteca SQLite.")
        current = snapshot(plan, reference, initial=initial)
        if current["databaseSha256"] != initial["databaseSha256"]:
            raise beta.Failed("La desinstalación alteró la base SQLite conservada.")
        return dict(removed=removed, **current)
    candidate = dict(plan, **plan["nextPackage"]) if plan["test"] == UPGRADE else plan
    if phase == "upgraded" or phase == "reinstalled":
        processes = beta.live(candidate)
        if not beta.started_after(processes, records["uninstalled"] if phase == "reinstalled" else row):
            raise beta.Blocked("Abre la nueva instalación desde Inicio después del punto de control previo.")
        links = shortcuts()
        if not links["menu"]:
            raise beta.Failed("La instalación posterior carece de acceso en Inicio.")
        return dict(installation=beta.check_installation(candidate), processes=processes, shortcuts=links)
    live = records["upgraded" if plan["test"] == UPGRADE else "reinstalled"]["technical"]
    final = dict(closure=beta.closed(candidate, live["processes"]), **snapshot(plan, reference, initial=initial))
    if plan["test"] == UPGRADE:
        final["migrationBackup"] = require_migration_backup(plan, initial, final)
    return final


def observe(folder, plan, phase, operator, reference):
    phases = PHASES[plan["test"]]
    records = beta.read_checkpoints(folder, plan, phases, PREFIX)
    if phase in records and records[phase]["operator"]["outcome"] != "blocked":
        raise beta.Blocked("La fase ya tiene una observación definitiva.")
    if any(prior not in records or records[prior]["operator"]["outcome"] != "pass" or records[prior].get("technicalFailure")
           for prior in phases[:phases.index(phase)]):
        raise beta.Blocked("Completa las fases anteriores de la misma sesión en orden.")
    outcome, note = operator["outcome"], operator["note"].strip()
    beta.pilot.require(outcome in ("pass", "fail", "blocked") and note, "Falta la observación del operador.")
    check_machine(plan)
    row = dict(beta.binding(plan), phase=phase, observedUtc=beta.stamp(), operator=dict(outcome=outcome, note=note), technical={})
    reason = "Observación registrada. Continúa con el recorrido y ejecuta -Verify."
    status = "FAIL" if outcome == "fail" else "BLOCKED"
    try:
        if outcome == "pass":
            sampler = sample_reboot if plan["test"] == RESTART else sample_transition
            row["technical"] = sampler(plan, phase, records, reference)
    except beta.Failed as error:
        status, reason = "FAIL", str(error)
        row["technicalFailure"] = reason
    return dict(status=status, reason=reason, checkpoint=row)


def verify(folder, plan):
    scenario = plan["test"]
    phases = PHASES[scenario]
    records = beta.read_checkpoints(folder, plan, phases, PREFIX)
    for phase, row in records.items():
        if row["operator"]["outcome"] == "fail" or row.get("technicalFailure"):
            return dict(status="FAIL", reason=row.get("technicalFailure") or f"El operador registró un fallo en {phase}.", observations=records)
    pending = [phase for phase in phases if records.get(phase, {}).get("operator", {}).get("outcome") != "pass"]
    if pending:
        return dict(status="BLOCKED", reason="Faltan observaciones físicas de la misma sesión.", pending=pending, observations=records)
    check_machine(plan)
    check_package(plan)
    if scenario == UPGRADE:
        check_package(plan["nextPackage"])
    technical = {phase: row["technical"] for phase, row in records.items()}
    initial = technical["beforerestart" if scenario == RESTART else "transitionbefore"]
    final = technical[phases[-1]]
    library.verify_backup(initial["backup"])
    candidate = dict(plan, **plan["nextPackage"]) if scenario == UPGRADE else plan
    beta.check_installation(candidate)
    live = technical[{RESTART: "afterrestart", UNINSTALL: "reinstalled", UPGRADE: "upgraded"}[scenario]]
    closure = beta.closed(candidate, live["processes"])
    if final["closure"] != closure or final["reference"] != initial["reference"] or final["original"] != initial["original"]:
        raise beta.Failed("El cierre o la referencia no coincide entre los puntos de control.")
    compare_state(initial["library"], final["library"], upgrading=scenario == UPGRADE)
    database = Path(plan["database"])
    with library.inactive(database):
        if (library.library_state(database, integrity=True) != final["library"]
                or beta.reference_probe(database, earlier=initial["reference"]) != final["reference"]):
            raise beta.Failed("La biblioteca ya no coincide con el estado registrado tras el cierre.")
    if scenario == RESTART:
        require_restart(initial["boot"], final["boot"], records["beforerestart"]["observedUtc"])
        if (boot_evidence() != live["boot"] or final["boot"] != live["boot"]
                or not beta.started_after(live["processes"], {"observedUtc": final["boot"]["bootUtc"]})):
            raise beta.Blocked("Los indicios de arranque posterior no corresponden al Windows actual.")
        before = technical["restartbaseline"]["processes"]
        if (not beta.started_after(before, {"observedUtc": plan["preparedUtc"]})
                or initial["closure"] != dict(observedProcesses=len(before["tree"]), remaining=[])):
            raise beta.Failed("Falta el cierre inicial de NexSpace antes del reinicio.")
    elif scenario == UNINSTALL:
        after_removal = technical["uninstalled"]
        if (not after_removal["removed"]["hkcuAbsent"] or after_removal["databaseSha256"] != initial["databaseSha256"]
                or after_removal["removed"]["binariesRemaining"] or any(after_removal["removed"]["shortcuts"].values())):
            raise beta.Failed("La evidencia de desinstalación o conservación de datos es insuficiente.")
    elif require_migration_backup(plan, initial, final) != final["migrationBackup"]:
        raise beta.Failed("El respaldo de migración difiere del registrado.")
    return dict(status="PASS", reason="El recorrido físico y la preservación de la biblioteca quedaron acreditados.",
                observations=records, backup=initial["backup"]["manifest"], finalExit=closure,
                osRestart="PASS" if scenario == RESTART else "NOT_TESTED")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("prepare", "observe", "verify"))
    parser.add_argument("scenario", choices=PHASES)
    parser.add_argument("session")
    parser.add_argument("evidence", type=Path)
    parser.add_argument("--adapter", type=Path)
    parser.add_argument("--phase")
    parser.add_argument("--operator", type=Path)
    parser.add_argument("--reference")
    args = parser.parse_args()
    beta.pilot.session_path(args.session)
    folder = args.evidence.resolve(strict=True)
    beta.pilot.require(folder.name == args.session, "La carpeta de evidencia no corresponde a la sesión.")
    try:
        if args.mode == "prepare":
            prepare(args.session, folder, args.adapter, args.scenario)
            return 0
        plan = beta.context(args.session, folder, args.scenario, RECEIPT)
        result = (observe(folder, plan, args.phase, beta.pilot.read_json(args.operator), args.reference)
                  if args.mode == "observe" else verify(folder, plan))
    except beta.Failed as error:
        result = dict(status="FAIL", reason=str(error))
    except ABORTED as error:
        result = dict(status="BLOCKED", reason=str(error))
    result.update(session=args.session)
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return beta.CODES[result["status"]]


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (RuntimeError, KeyError, ValueError) as error:
        print(f"ERROR: {error}", file=sys.stderr)
        sys.exit(3)
