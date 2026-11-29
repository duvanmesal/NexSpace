"""Exercise the orchestrator in scratch storage, without creating physical evidence."""

from contextlib import closing, redirect_stdout
from importlib.util import module_from_spec, spec_from_file_location
from io import StringIO
import json
from datetime import UTC, datetime, timedelta
from pathlib import Path
import shutil
import sqlite3
import sys
import tempfile
import unittest
from unittest.mock import patch

import beta_install as beta
import beta_library as library
import beta_next as next_beta


spec = spec_from_file_location("test_center", Path(__file__).resolve().parents[1] / "test-center.py")
app = module_from_spec(spec)
spec.loader.exec_module(app)
performance_spec = spec_from_file_location(
    "performance_hours", app.REPO / "prototypes/web-shell/bench/Performance-Hours.py")
performance = module_from_spec(performance_spec)
performance_spec.loader.exec_module(performance)
monitors_spec = spec_from_file_location(
    "monitor_probes", app.REPO / "prototypes/web-shell/bench/Mixed-Dpi.py")
monitors = module_from_spec(monitors_spec)
monitors_spec.loader.exec_module(monitors)


class TestCenterTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        root = Path(self.temp.name)
        self.center = app.Center(root / "center", root / "pilot")
        source = patch.object(app.pilot, "source_identity", return_value={"commit": "test", "dirty": False})
        source.start()
        self.addCleanup(source.stop)

    def test_catalog_and_suite_references(self):
        required = {"name", "description", "type", "category", "component", "platform", "requirements",
                    "preparation", "execution", "verification", "acceptanceCriteria", "timeoutSeconds",
                    "humanRequired", "evidence", "unavailableReason"}
        for entry in self.center.tests.values():
            self.assertTrue(required <= entry.keys())
            self.assertGreater(entry["timeoutSeconds"], 0)
        for suite in self.center.suites.values():
            self.assertTrue(suite["tests"])
            self.assertTrue(set(suite["tests"]) <= self.center.tests.keys())

    def commands(self, code):
        spec = self.center.tests["pilot-tools"]
        spec["execution"] = [["python", "-c", code]]
        return self.center.run("pilot-tools")

    def test_records_a_real_child_failure_as_fail(self):
        result = self.commands("raise SystemExit('criterion failed')")
        self.assertEqual(result["status"], "FAIL")
        self.assertEqual(result["failedCriteria"], ["criterion failed"])
        folder = self.center.folder(result["id"])
        self.assertEqual(app.pilot.read_json(folder / "result.json")["status"], "FAIL")
        self.assertTrue((folder / "run-1.stderr.log").is_file())

    def test_records_missing_executable_as_error(self):
        self.center.tests["pilot-tools"]["execution"] = [["missing-test-center-program.exe"]]
        result = self.center.run("pilot-tools")
        self.assertEqual(result["status"], "ERROR")
        self.assertEqual(result["failedCriteria"], [])

    def test_records_unavailable_git_as_error(self):
        with patch.object(app.pilot, "source_identity", side_effect=OSError("Git inaccesible")):
            result = self.center.run("pilot-tools")
        self.assertEqual(result["status"], "ERROR")
        self.assertEqual(self.center.reports(identity=result["id"])[0]["reason"], "Git inaccesible")

    def test_blocks_human_case_and_continues_suite(self):
        self.center.suites["trial"] = {"tests": ["explorer-drop", "pilot-tools"]}
        self.center.tests["pilot-tools"]["execution"] = [["python", "-c", "print('ok')"]]
        result = self.center.suite("trial")
        self.assertEqual(result["status"], "BLOCKED")
        self.assertEqual(result["blockers"], ["explorer-drop"])
        self.assertEqual(result["approvedCriteria"], ["pilot-tools"])
        self.assertEqual(self.center.reports(suite="trial")[0]["status"], "BLOCKED")
        history = self.center.folder(result["id"]) / "history"
        self.assertEqual(len(list(history.glob("*.json"))), 1)

    def test_does_not_launch_a_second_pilot(self):
        with (
            patch.object(app.pilot, "build_latest", return_value=(Path("build"), {
                "id": "build", "commit": "abc", "dirty": False})),
            patch.object(app.pilot, "processes", return_value=[]),
            patch.object(app.pilot, "active_sessions", return_value=({(4200, "stamp"): {}}, {})),
            patch.object(self.center, "command") as command,
        ):
            result = self.center.run("explorer-drop")
        self.assertEqual(result["status"], "BLOCKED")
        self.assertIn("piloto abierto", result["reason"])
        command.assert_not_called()

    def test_performance_hours_requires_opt_in(self):
        with patch.object(self.center, "command") as command:
            result = self.center.run("performance-hours")
            automatic = self.center.run("performance-hours", in_suite=True)
        self.assertEqual(result["status"], "BLOCKED")
        self.assertIn("-LongRun", result["reason"])
        self.assertIsNone(result["hostPid"])
        self.assertEqual(automatic["status"], "BLOCKED")
        command.assert_not_called()

    def test_failed_preflight_never_launches_pilot(self):
        def fail_preflight(command, values, folder, phase, deadline):
            self.assertEqual(phase, "prepare")
            app.pilot.write_json(values["{preflight}"], {"status": "BLOCKED", "reason": "Falló el preflight.",
                                                          "collectorError": "Add-Type: invalid source"})
            return 2, None, ""

        with (
            patch.object(app.pilot, "build_latest", return_value=(Path("build"), {
                "id": "build", "commit": "abc", "dirty": False})),
            patch.object(app.pilot, "processes", return_value=[]),
            patch.object(self.center, "command", side_effect=fail_preflight) as command,
        ):
            result = self.center.run("performance-hours", performance_mode="long")
        command.assert_called_once()
        self.assertIsNone(result["hostPid"])
        self.assertEqual(result["status"], "BLOCKED")
        self.assertIn("Add-Type", result["details"]["collectorError"])
        self.assertEqual(self.center.verify(result["id"])["reason"], result["reason"])

    def test_prepare_launches_host_without_starting_warmup(self):
        with (
            patch.object(app.pilot, "build_latest", return_value=(Path("build"), {
                "id": "build", "commit": "abc", "dirty": False})),
            patch.object(app.pilot, "processes", return_value=[]),
            patch.object(self.center, "command", return_value=(0, None, "")) as command,
            patch.object(self.center, "managed", return_value={"hostPid": 42, "sidecarPid": 43}),
        ):
            result = self.center.run("performance-hours", performance_mode="prepare")
        self.assertTrue(result["performancePrepared"])
        self.assertEqual(result["hostPid"], 42)
        self.assertEqual(result["status"], "BLOCKED")
        self.assertEqual([call.args[3] for call in command.call_args_list], ["prepare", "run-1"])

    def test_mixed_dpi_blocks_before_launch_and_keeps_measurement(self):
        measured = dict(readyForMixedDpi=False, monitors=[{"dpi": 96}, {"dpi": 96}],
                        reason="Se requieren dos pantallas con escalas diferentes.")

        def check_monitors(command, values, folder, phase, deadline):
            self.assertEqual(phase, "prepare")
            app.pilot.write_json(values["{mixedDpiPreflight}"], measured)
            return 2, None, ""

        with (
            patch.object(app.pilot, "build_latest", return_value=(Path("build"), {
                "id": "build", "commit": "abc", "dirty": False})),
            patch.object(app.pilot, "processes", return_value=[]),
            patch.object(self.center, "command", side_effect=check_monitors) as command,
        ):
            result = self.center.run("windows-mixed-dpi")
        command.assert_called_once()
        self.assertEqual(result["details"], measured)
        self.assertIsNone(result["hostPid"])
        self.assertEqual(result["status"], "BLOCKED")

    def test_monitor_reconnect_suite_never_launches_the_physical_pilot(self):
        with patch.object(self.center, "command") as command:
            result = self.center.run("windows-monitors-100", in_suite=True)
        self.assertEqual(result["status"], "BLOCKED")
        self.assertIsNone(result["hostPid"])
        command.assert_not_called()

    def test_monitor_reconnect_stop_keeps_a_bound_closure(self):
        folder, session = self.center.session("6" * 32, test="windows-monitors-100")
        evidence = folder / "pilot-evidence"
        evidence.mkdir()
        trace = evidence / "monitors.jsonl"
        trace.write_text('{"stage":"display-changed"}\n', encoding="utf-8")
        session.update(pilotReceipt="isolated receipt", pilotEvidence=str(evidence), buildId="build", hostPid=42, sidecarPid=43)
        app.pilot.write_json(folder / "session.json", session)
        self.assertEqual(self.center.record(folder)["monitorTrace"], str(trace))
        closure = {"session": session["id"], "status": "closed", "observedProcesses": 12, "remaining": []}
        with patch.object(app.pilot, "stop_session", return_value=closure):
            self.assertEqual(self.center.stop(session["id"]), closure)
        receipt = app.pilot.read_json(folder / "monitors-100-closure.json")
        self.assertEqual((receipt["buildId"], receipt["hostPid"], receipt["sidecarPid"]), ("build", 42, 43))
        self.assertEqual(self.center.record(folder)["closure"], receipt)
        archived = folder / trace.name
        self.assertEqual(archived.read_bytes(), trace.read_bytes())
        self.assertEqual(self.center.record(folder)["monitorTrace"], str(archived))

    def test_resume_prepared_host_keeps_identity(self):
        identity = "4" * 32
        folder, session = self.center.session(identity, test="performance-hours")
        bound = dict(buildId="test", gitSha="test", hostPid=42, sidecarPid=43, database="isolated.db")
        app.pilot.write_json(folder / "session.json", {**session, **bound, "performancePrepared": True})
        with (
            patch.object(self.center, "managed", return_value=bound),
            patch.object(self.center, "command", return_value=(0, None, "")) as command,
        ):
            result = self.center.start_prepared_performance(identity)
        self.assertFalse(result["performancePrepared"])
        self.assertEqual(result["hostPid"], 42)
        self.assertEqual([call.args[3] for call in command.call_args_list], ["prepare", "start"])
        self.assertEqual(command.call_args.args[1]["{session}"], identity)
        self.assertEqual(command.call_args.args[1]["{performanceMode}"], "long")

    def test_manual_start_keeps_one_id_and_opens_the_confirmed_source(self):
        with (
            patch.object(app.pilot, "build_latest", return_value=(Path("build"), {
                "id": "build", "commit": "abc", "dirty": False})),
            patch.object(app.pilot, "processes", return_value=[]),
            patch.object(self.center, "command", return_value=(0, None, "")) as command,
            patch.object(self.center, "managed", return_value={"sourceFolder": "confirmed", "hostPid": 42}) as managed,
            patch.object(app.os, "startfile") as explorer,
        ):
            result = self.center.run("explorer-drop")
        self.assertEqual(result["status"], "BLOCKED")
        self.assertEqual(result["hostPid"], 42)
        self.assertEqual(command.call_args.args[1]["{session}"], result["id"])
        managed.assert_called_once_with(result["id"])
        explorer.assert_called_once_with("confirmed")

    def test_tray_manual_start_has_no_explorer_fixture(self):
        with (
            patch.object(app.pilot, "build_latest", return_value=(Path("build"), {
                "id": "build", "commit": "abc", "dirty": False})),
            patch.object(app.pilot, "processes", return_value=[]),
            patch.object(self.center, "command", return_value=(0, None, "")) as command,
            patch.object(self.center, "managed", return_value={"trayTrace": "tray.jsonl", "hostPid": 42}),
            patch.object(app.os, "startfile") as explorer,
        ):
            result = self.center.run("windows-tray")
        self.assertEqual(result["status"], "BLOCKED")
        self.assertEqual(result["trayTrace"], "tray.jsonl")
        self.assertEqual(command.call_args.args[1]["{session}"], result["id"])
        self.assertIn("--tray", command.call_args.args[0])
        explorer.assert_not_called()

    def test_explorer_observation_uses_recorded_session_and_keeps_probe_attempt(self):
        identity = "3" * 32
        folder, session = self.center.session(identity, test="windows-explorer", source=False)
        session["trayTrace"] = "test trace path"
        app.pilot.write_json(folder / "session.json", session)
        recorded = {"status": "BLOCKED", "checkpoint": {"phase": "during", "note": "probe fixture"}}
        reply = folder / "reply.json"
        app.pilot.write_json(reply, recorded)
        with patch.object(self.center, "command", return_value=(2, reply, "")) as command:
            result = self.center.observe(identity, "during", "pass", "test report")
        self.assertTrue(result["checkpointRecorded"])
        self.assertEqual(app.pilot.read_json(folder / "explorer-during.json"), recorded["checkpoint"])
        values = command.call_args.args[1]
        self.assertEqual(values["{session}"], identity)
        self.assertEqual(values["{evidence}"], folder)
        self.assertEqual(app.pilot.read_json(values["{operator}"])["note"], "test report")

    def test_historical_report_and_filters(self):
        session = "bcbf8d92f0094c6cb2dbc4c4be989051"
        report, = self.center.reports(identity=session)
        self.assertEqual(report["status"], "PASS")
        self.assertEqual(report["details"]["oleReferences"], 4)
        self.assertEqual(self.center.reports(start="2026-11-25", end="2026-11-25",
                                             test="explorer-drop", build=report["buildId"]), [report])
        self.assertEqual(self.center.reports(end="2026-11-24"), [])
        self.assertIn(session, app.markdown([report]))
        self.assertNotIn("AppData", json.dumps(report))

    def test_expired_evidence_preserves_public_acceptance(self):
        session = "bcbf8d92f0094c6cb2dbc4c4be989051"
        with patch.object(app.pilot, "session_path", return_value=Path(self.temp.name) / "expired"):
            result = self.center.verify(session)
        self.assertEqual(result["status"], "BLOCKED")
        self.assertEqual(result["historicalStatus"], "PASS")
        self.assertEqual(self.center.reports(identity=session)[0]["status"], "PASS")

    def test_sessions_cannot_escape_artifact_storage_or_swap_library(self):
        with self.assertRaisesRegex(RuntimeError, "inválido"):
            self.center.folder("../outside")
        identity = "1" * 32
        root = Path(self.temp.name) / "pilot-session"
        evidence = root / "evidence"
        evidence.mkdir(parents=True)
        (root / "floating.db").touch()
        app.pilot.write_json(root / "drop-trial.json", {})
        app.pilot.write_json(root / "before.json", {})
        receipt = app.pilot.receipt_path(self.center.pilot_storage, identity)
        receipt.parent.mkdir(parents=True)
        app.pilot.write_json(receipt, {"id": identity, "build": "same", "process": [42, "1"],
                                      "executable": str(root / "host.exe"), "evidence": str(evidence),
                                      "database": str(root / "different" / "floating.db")})
        app.pilot.write_json(evidence / "ready.json",
                             {"session": identity, "build": "same", "hostPid": 42,
                              "executable": str(root / "host.exe"), "database": str(root / "floating.db")})
        with patch.object(app.pilot, "session_path", return_value=root):
            self.assertEqual(self.center.verify(identity)["status"], "ERROR")


class PerformanceSeriesTests(unittest.TestCase):
    def test_legacy_compiler_preflight_and_diagnostics(self):
        shell = app.pilot.powershell("powershell.exe")
        with tempfile.TemporaryDirectory() as path, patch.object(performance.pilot, "powershell", return_value=shell):
            folder = Path(path)
            report = performance.preflight("fixture", folder / "valid.json")
            self.assertEqual(report["status"], "PASS", report)
            self.assertTrue(report["version"].startswith("5.1."))
            source = folder / performance.SNAPSHOT.name
            source.write_bytes(performance.SNAPSHOT.read_bytes())
            (folder / "Counters.cs").write_text(
                "public static class Counters { static void Read(out uint value) { value = 0; } "
                "static void Invoke() { Read(out uint owner); } }", encoding="ascii")
            with patch.object(performance, "SNAPSHOT", source):
                report = performance.preflight("fixture", folder / "blocked.json")
            self.assertEqual(report["status"], "BLOCKED")
            self.assertIn("Add-Type", report["collectorError"])
            self.assertIn("Counters.cs", report["collectorError"])
            self.assertEqual(app.pilot.read_json(folder / "blocked.json"), report)

    def setUp(self):
        self.plan = dict(profile="long", binding={"hostPid": 42, "sidecarPid": 43},
                         timingSeconds=performance.PROFILES["long"])

    def samples(self, value, profile="long"):
        warmup, duration, interval = performance.PROFILES[profile]
        start = datetime(2026, 11, 25, tzinfo=UTC)
        return [
            dict(binding=self.plan["binding"], utc=(start + timedelta(seconds=elapsed)).isoformat(),
                 elapsedSeconds=elapsed, hostAlive=True, processCount=2, windows=[11, 12, 13, 14],
                 processes=[
                     dict(pid=pid, parent=parent, started="1", private=value(elapsed), ws=500,
                          handles=45, gdi=10, user=3, cpu=elapsed * 0.02)
                     for pid, parent in ((42, 30), (43, 42))
                 ])
            for elapsed in range(0, warmup + duration + interval, interval)
        ]

    def test_sustained_growth_differs_from_single_jump(self):
        growth = performance.series(self.plan, self.samples(lambda elapsed: 100 + elapsed))
        self.assertEqual(growth["status"], "FAIL")
        self.assertEqual(growth["metrics"], ["private"])
        plateau = performance.series(self.plan, self.samples(lambda elapsed: 500 if elapsed > 3000 else 100))
        self.assertEqual(plateau["status"], "PASS")
        memory = plateau["summary"]["metrics"]["private"]
        self.assertEqual(memory["finalDelta"], 800)

    def test_restart_gap_and_early_stop(self):
        samples = self.samples(lambda _: 500)
        samples[-1]["processes"][-1]["started"] = "2"
        self.assertEqual(performance.series(self.plan, samples)["status"], "FAIL")
        samples[-1]["processes"][-1]["started"] = "1"
        del samples[30:32]
        self.assertEqual(performance.series(self.plan, samples)["status"], "BLOCKED")
        samples = self.samples(lambda _: 500)[:10]
        samples[-1].update(hostAlive=False, stopRequested=True)
        self.assertEqual(performance.series(self.plan, samples)["status"], "BLOCKED")

    def test_partial_evidence_and_probe_cannot_pass(self):
        self.assertEqual(performance.series(self.plan, self.samples(lambda _: 500)[:-1])["status"], "BLOCKED")
        probe = dict(self.plan, profile="probe", timingSeconds=performance.PROFILES["probe"])
        result = performance.series(probe, self.samples(lambda _: 500, "probe"))
        self.assertEqual(result["status"], "BLOCKED")
        self.assertIn("summary", result)

    def test_verify_requires_physical_observation_after_full_run(self):
        with tempfile.TemporaryDirectory() as path:
            folder = Path(path)
            samples = self.samples(lambda _: 500)
            end = dict(binding=self.plan["binding"], status="PASS", finishedUtc="2026-11-25T04:00:00+00:00")
            app.pilot.write_json(folder / "performance-summary.json", end)
            with patch.object(performance, "read_samples", return_value=samples):
                self.assertEqual(performance.verify(folder, self.plan)["status"], "BLOCKED")
                attempt = folder / "observe-1"
                attempt.mkdir()
                app.pilot.write_json(attempt / "result.json", {"checkpoint": {
                    "phase": "incident", "binding": self.plan["binding"], "outcome": "fail", "note": "fixture"}})
                self.assertEqual(performance.verify(folder, self.plan)["status"], "FAIL")


class MonitorReconnectTests(unittest.TestCase):
    def setUp(self):
        self.session = dict(testId=monitors.RECONNECT_TEST, id="4" * 32, buildId="build", gitSha="sha",
                            hostPid=42, sidecarPid=43)
        self.primary = dict(device="primary", dpi=96, primary=True, bounds=[0, 0, 1920, 1080], work=[0, 0, 1920, 1032])
        self.secondary = dict(device="secondary", dpi=96, primary=False, bounds=[-1920, 0, 0, 1080],
                              work=[-1920, 0, 0, 1032])
        self.preflight = {"monitors": [self.primary, self.secondary]}
        self.points = {}
        pilot_start = datetime(2026, 11, 26, tzinfo=UTC)
        for i, stage in enumerate(monitors.RECONNECT_PHASES):
            on_secondary = stage in ("moved", "reconnected")
            group_x = -1800 if stage != "baseline" else 24
            live_x = group_x if on_secondary else 24
            windows = [dict(name=name, monitor="primary", minimized=False, dpi=96, bounds=[400, 40, 700, 300])
                       for name in sorted(monitors.SURFACES - {"Archivos"})]
            windows.append(dict(name="Archivos", monitor="secondary" if on_secondary else "primary",
                                minimized=False, dpi=96, bounds=[live_x, 24, live_x + 386, 296]))
            groups = [dict(id=1, name="Archivos", monitor_key="secondary" if stage != "baseline" else "primary",
                           x=group_x, y=24, width=386, height=272),
                      dict(id=2, name="Juegos"), dict(id=3, name="Aplicaciones")]
            data = dict(sqlite="ok", activeProfile="profile", profiles=[{"id": "profile", "name": "Default"}],
                        groups=groups, references=[dict(item_id=j, sha256=str(j) if j < 4 else None, exists=True)
                                                   for j in range(9)])
            self.points[stage] = dict(session=self.session["id"], buildId="build", gitSha="sha", hostPid=42,
                                      stage=stage, outcome="pass", note="fixture", hostActive=True, windows=windows,
                                      library=data, observedUtc=(pilot_start + timedelta(minutes=i)).isoformat(),
                                      monitors=[self.primary] if stage == "disconnected" else self.preflight["monitors"])
        self.closure = dict(session=self.session["id"], buildId="build", hostPid=42, sidecarPid=43,
                            status="closed", observedProcesses=12, remaining=[],
                            closedUtc=(pilot_start + timedelta(minutes=4)).isoformat())

    def verify(self, *, closed=True):
        return monitors.verify_reconnect(self.session, self.preflight, self.points,
                                         self.closure if closed else None, self.points["reconnected"]["library"])

    def test_gate_accepts_only_extended_monitors_at_96_dpi(self):
        self.assertTrue(monitors.two_at_100(self.preflight["monitors"]))
        self.assertFalse(monitors.two_at_100([self.primary]))
        self.assertFalse(monitors.two_at_100([self.primary, dict(self.secondary, dpi=120)]))
        self.assertFalse(monitors.two_at_100([self.primary, dict(self.secondary, bounds=self.primary["bounds"])]))

    def test_complete_evidence_requires_human_notes_and_bound_closure(self):
        self.assertEqual(self.verify()["status"], "PASS")
        self.assertEqual(self.verify(closed=False)["status"], "BLOCKED")
        self.closure["hostPid"] = 12
        self.assertEqual(self.verify()["status"], "BLOCKED")
        self.closure["hostPid"] = 42
        self.points["reconnected"]["note"] = ""
        self.assertEqual(self.verify()["status"], "BLOCKED")

    def test_requires_real_topology_change(self):
        self.points["disconnected"]["monitors"] = self.preflight["monitors"]
        self.assertEqual(self.verify()["status"], "BLOCKED")

    def test_detects_offscreen_windows_and_lost_placement(self):
        group = monitors.archivos(self.points["disconnected"])
        group["bounds"][0] = -25
        self.assertEqual(self.verify()["status"], "FAIL")
        group["bounds"][0] = 24
        monitors.saved_archivos(self.points["disconnected"]["library"])["x"] = 24
        self.assertIn("persistida", self.verify()["reason"])

    def test_detects_changed_file_hash_and_residual_process(self):
        reference = self.points["reconnected"]["library"]["references"][0]
        reference["sha256"] = "different"
        self.assertEqual(self.verify()["status"], "FAIL")
        reference["sha256"] = "0"
        self.closure["remaining"] = [43]
        self.assertEqual(self.verify()["status"], "FAIL")


class BetaInstallFixture(unittest.TestCase):
    """Synthetic package, registry values and process rows. Only fixture SQLite is read."""

    def patch(self, target, name, **options):
        patcher = patch.object(target, name, **options)
        value = patcher.start()
        self.addCleanup(patcher.stop)
        return value

    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name).resolve()
        self.center = app.Center(root / "center", root / "pilot")
        self.storage = root / "package"
        self.commit = "a" * 40
        self.build = "aaaaaaaa-" + "b" * 32
        self.version = "0.2.0-beta.1"
        self.package = self.storage / "builds" / self.build
        self.package.mkdir(parents=True)
        self.setup = self.package / f"NexSpace_{self.version}_x64-setup.exe"
        self.setup.write_bytes(b"Fixture NSIS")
        self.install = root / "LocalAppData" / "NexSpace"
        (self.install / "core").mkdir(parents=True)
        (self.install / "uninstall.exe").touch()
        hashes = {}
        for relative in (beta.HOST, beta.CORE):
            path = self.package / "payload" / relative
            path.parent.mkdir(parents=True, exist_ok=True)
            image = bytearray(134)
            image[:2], image[60], image[128:] = b"MZ", 128, b"PE\0\0\x64\x86"
            path.write_bytes(image + relative.encode())
            hashes[f"payload/{relative}"] = app.pilot.digest(path)
            shutil.copyfile(path, self.install / relative)
        self.manifest = dict(id=self.build, commit=self.commit, dirty=False, version=self.version,
                             productName="NexSpace", identifier=beta.IDENTIFIER, architecture="x64", installMode="currentUser",
                             installer=dict(file=self.setup.name, sha256=app.pilot.digest(self.setup), bytes=self.setup.stat().st_size),
                             files=hashes)
        app.pilot.write_json(self.package / "package.json", self.manifest)
        app.pilot.write_json(self.storage / "build-status.json", dict(status="ready", id=self.build, commit=self.commit))
        self.data = self.install.parent / beta.IDENTIFIER
        (self.data / "logs").mkdir(parents=True)
        self.db = self.data / "floating.db"
        self.reference = root / "Ensayo único.txt"
        self.reference.write_bytes(b"Contenido de prueba\n")
        (self.data / "instance.lock").touch()
        with closing(sqlite3.connect(self.db)) as connection:
            connection.executescript("""PRAGMA user_version=3;
                CREATE TABLE profiles(id TEXT, name TEXT, snapshot TEXT);
                CREATE TABLE profile_state(id INTEGER, active_id TEXT, default_id TEXT, restore_last INTEGER);
                CREATE TABLE containers(id TEXT, name TEXT, sort_order INTEGER, is_collapsed INTEGER,
                    is_position_locked INTEGER, view_mode TEXT, accent_key TEXT, monitor_key TEXT, x INTEGER, y INTEGER,
                    width INTEGER, height INTEGER);
                CREATE TABLE items(id TEXT, kind TEXT, target TEXT, target_key TEXT);
                CREATE TABLE container_items(item_id TEXT, container_id TEXT, sort_order INTEGER, display_name TEXT);
                CREATE TABLE workspace_state(id INTEGER, revision INTEGER, definition TEXT);
                INSERT INTO profiles VALUES('principal', 'Principal', NULL);
                INSERT INTO profile_state VALUES(1, 'principal', 'principal', 1);
                INSERT INTO workspace_state VALUES(1, 1, '{"theme":"Dark"}');
                INSERT INTO containers VALUES('archivos', 'Archivos', 0, 0, 0, 'list', '', 'primary', 0, 0, 100, 100);
                INSERT INTO container_items VALUES('ref', 'archivos', 0, 'Ensayo');""")
            connection.execute("INSERT INTO items VALUES('ref', 'file', ?, ?)", (str(self.reference), beta.path_key(str(self.reference)).upper()))
            connection.commit()
        self.patch(beta, "PACKAGE_ROOT", new=self.storage)
        self.patch(library, "BACKUPS", new=root / "backups")
        self.patch(beta, "local_data", return_value=self.install.parent)
        self.patch(beta, "installer_version", return_value=self.version)
        self.registry = self.patch(beta, "registration", return_value=dict(
            DisplayName="NexSpace", DisplayVersion=self.version, Publisher="duvanmesal", MainBinaryName=beta.HOST,
            InstallLocation=f'"{self.install}"', UninstallString=f'"{self.install / "uninstall.exe"}"'))
        self.rows = self.patch(app.pilot, "processes", return_value=[])
        self.patch(app.pilot, "source_identity", return_value=dict(commit="c" * 40, dirty=False))
        self.patch(self.center, "command", side_effect=self.command)

    def command(self, tokens, values, folder, phase, deadline):
        argv = [str(values.get(token, token)) for token in tokens[2:]]
        output = StringIO()
        module = next_beta if Path(tokens[1]).name == "beta_next.py" else beta
        with patch.object(sys, "argv", [tokens[1], *argv]), redirect_stdout(output):
            code = module.main()
        path = folder / f"{phase}.stdout.log"
        path.write_text(output.getvalue(), encoding="utf-8")
        return code, path, app.last_message(path)

    def start(self, scenario=beta.SCENARIO):
        result = self.center.run(scenario)
        self.assertEqual(result["status"], "BLOCKED")
        self.assertEqual(result["buildId"], self.build)
        self.assertEqual(result["gitSha"], self.commit)
        if scenario == beta.SCENARIO:
            self.registry.assert_not_called()
        return result["id"]

    def sample(self, pid, after=None):
        epoch = datetime(1601, 1, 1, tzinfo=UTC)
        moment = datetime.fromisoformat(after or "2020-01-01T00:00:00Z") + timedelta(milliseconds=1)
        ticks = (moment - epoch) // timedelta(microseconds=1) * 10
        self.rows.return_value = [dict(Name=Path(name).name, ExecutablePath=str(self.install / name),
                                       ProcessId=pid + offset, ParentProcessId=pid if offset else 1,
                                       Started=str(ticks + offset)) for offset, name in enumerate((beta.HOST, beta.CORE))]

    def observe(self, identity, phase, outcome="pass", reference=None):
        return self.center.observe(identity, phase, outcome, "Observación de la prueba automatizada.", reference)

    def checkpoint(self, identity, phase, prefix="beta-install"):
        return app.pilot.read_json(self.center.folder(identity) / f"{prefix}-{phase}.json")

    def record_openings(self, identity):
        self.observe(identity, "authorization")
        self.observe(identity, "installed")
        self.sample(300, self.checkpoint(identity, "installed")["observedUtc"])
        self.observe(identity, "startmenu")
        self.rows.return_value = []
        self.observe(identity, "trayclosed", reference=str(self.reference))
        self.sample(400, self.checkpoint(identity, "trayclosed")["observedUtc"])
        self.observe(identity, "referencereopened")


class BetaInstallTests(BetaInstallFixture):
    def test_historical_blocked_is_untouched_and_new_session_is_independent(self):
        old = "0ebb64c444044be5bf4ce20869e5ecfb"
        folder, session = self.center.session(old, test=beta.SCENARIO)
        self.center.save(folder, session, "BLOCKED", "Recibo manual anterior.")
        before = app.pilot.snapshot(folder)
        self.assertEqual(self.center.verify(old)["status"], "BLOCKED")
        with self.assertRaises(ValueError):
            self.observe(old, "authorization")
        identity = self.start()
        self.assertNotEqual(old, identity)
        self.assertEqual(app.pilot.snapshot(folder), before)
        self.assertEqual(self.center.verify(identity)["details"]["pending"], list(beta.PHASES))
        self.assertEqual(len(list(self.center.folder(identity).glob("history/*.json"))), 2)
        self.assertEqual(self.center.tests[beta.SCENARIO]["manualEvidence"]["phases"], list(beta.PHASES))

    def test_complete_integration_requires_reopen_and_clean_exit_and_keeps_library_read_only(self):
        identity = self.start()
        before = app.pilot.snapshot(self.data)
        self.record_openings(identity)
        self.assertEqual(self.center.verify(identity)["status"], "BLOCKED")
        self.rows.return_value = []
        verdict = self.center.verify(identity)
        self.assertEqual(verdict["status"], "PASS")
        self.assertEqual(verdict["details"]["osRestart"], "NOT_TESTED")
        self.assertEqual(verdict["details"]["finalExit"], dict(observedProcesses=2, remaining=[]))
        self.assertEqual(app.pilot.snapshot(self.data), before)
        self.assertNotIn(str(self.reference), json.dumps(verdict))
        private_report = app.markdown(self.center.reports(identity=identity))
        self.assertIn(self.manifest["installer"]["sha256"], private_report)
        self.assertIn("reiniciar Windows · NOT_TESTED", private_report)
        (self.center.folder(identity) / beta.RECEIPT).unlink()
        missing_receipt = self.center.verify(identity)
        self.assertEqual((missing_receipt["status"], missing_receipt["historicalStatus"]), ("BLOCKED", "PASS"))

    def test_stale_processes_and_missing_reference_cannot_approve_a_phase(self):
        identity = self.start()
        self.assertFalse(self.observe(identity, "installed")["checkpointRecorded"])
        self.observe(identity, "authorization")
        self.observe(identity, "installed")
        self.sample(280)
        self.assertFalse(self.observe(identity, "startmenu")["checkpointRecorded"])
        self.sample(300, self.checkpoint(identity, "installed")["observedUtc"])
        self.assertTrue(self.observe(identity, "startmenu")["checkpointRecorded"])
        self.assertFalse(self.observe(identity, "trayclosed", reference=str(self.reference))["checkpointRecorded"])
        self.rows.return_value = []
        self.assertFalse(self.observe(identity, "trayclosed")["checkpointRecorded"])
        self.assertFalse(self.observe(identity, "trayclosed", reference=str(self.reference.with_name("inexistente.txt")))["checkpointRecorded"])
        self.assertEqual(self.center.verify(identity)["status"], "BLOCKED")

    def test_blocked_operator_observation_resumes_but_fail_is_preserved(self):
        identity = self.start()
        self.observe(identity, "authorization", "blocked")
        self.assertEqual(self.center.verify(identity)["status"], "BLOCKED")
        self.observe(identity, "authorization")
        self.assertEqual(self.observe(identity, "installed", "fail")["status"], "FAIL")
        self.assertFalse(self.observe(identity, "installed")["checkpointRecorded"])
        verdict = self.center.verify(identity)
        self.assertEqual(verdict["status"], "FAIL")
        self.assertEqual(verdict["details"]["failedPhase"], "installed")
        self.assertEqual(len(list(self.center.folder(identity).glob("observe-*/operator.json"))), 4)

    def test_rejects_wrong_hkcu_path_and_installed_binary_hash_as_fail(self):
        for incorrect in ("path", "hash"):
            with self.subTest(incorrect=incorrect):
                identity = self.center.run(beta.SCENARIO)["id"]
                self.observe(identity, "authorization")
                if incorrect == "path":
                    self.registry.return_value["InstallLocation"] = str(self.install.parent / "Ajena")
                else:
                    self.registry.return_value["InstallLocation"] = str(self.install)
                    (self.install / beta.CORE).write_bytes(b"unrelated build")
                self.assertEqual(self.observe(identity, "installed")["status"], "FAIL")
                self.assertEqual(self.center.verify(identity)["status"], "FAIL")

    def test_rejects_mismatched_nsis_hash_and_manifest_path_traversal(self):
        self.setup.write_bytes(b"changed")
        self.assertEqual(self.center.run(beta.SCENARIO)["status"], "FAIL")
        self.manifest["installer"]["file"] = "../NexSpace.exe"
        app.pilot.write_json(self.package / "package.json", self.manifest)
        verdict = self.center.run(beta.SCENARIO)
        self.assertEqual(verdict["status"], "FAIL")
        self.assertIn("ruta del instalador", verdict["reason"])

    def test_database_change_after_reopen_is_fail_and_pending_journal_is_blocked(self):
        identity = self.start()
        self.record_openings(identity)
        self.rows.return_value = []
        journal = self.db.with_name(self.db.name + "-wal")
        journal.write_bytes(b"fixture")
        self.assertEqual(self.center.verify(identity)["status"], "BLOCKED")
        self.assertEqual(journal.read_bytes(), b"fixture")
        journal.unlink()
        with closing(sqlite3.connect(self.db)) as connection:
            connection.execute("DELETE FROM container_items")
            connection.commit()
        self.assertEqual(self.center.verify(identity)["status"], "FAIL")

    def test_rejects_cross_session_evidence(self):
        first = self.start()
        self.observe(first, "authorization")
        second = self.start()
        row = self.checkpoint(first, "authorization")
        app.pilot.write_json(self.center.folder(second) / "beta-install-authorization.json", row)
        # The command boundary maps an invalid evidence binding to the existing ERROR status.
        self.assertEqual(self.center.verify(second)["status"], "ERROR")


class BetaNextTests(BetaInstallFixture):
    def setUp(self):
        super().setUp()
        self.machine = self.patch(next_beta, "windows_identity", return_value={"machineSha256": "a" * 64, "vm": True})
        self.boot = self.patch(next_beta, "boot_evidence", return_value=self.boot_row("2020-01-01T00:00:00Z", 125))
        self.links = self.patch(next_beta, "shortcuts", return_value={"menu": ["NexSpace.lnk"], "desktop": True})

    def boot_row(self, start, record_id):
        return dict(bootUtc=start, eventStartUtc=start, eventUtc=start, recordId=record_id,
                    eventId=12, provider="Microsoft-Windows-Kernel-General")

    def point(self, identity, phase):
        return self.checkpoint(identity, phase, next_beta.PREFIX)

    def initial_restart(self):
        identity = self.start(next_beta.RESTART)
        plan = app.pilot.read_json(self.center.folder(identity) / next_beta.RECEIPT)
        self.sample(200, plan["preparedUtc"])
        self.assertTrue(self.observe(identity, "restartbaseline")["checkpointRecorded"])
        self.assertFalse(self.observe(identity, "beforerestart", reference=str(self.reference))["checkpointRecorded"])
        self.rows.return_value = []
        self.assertTrue(self.observe(identity, "beforerestart", reference=str(self.reference))["checkpointRecorded"])
        return identity

    def after_restart(self, identity):
        cutoff = (datetime.fromisoformat(self.point(identity, "beforerestart")["observedUtc"]) + timedelta(milliseconds=1)).isoformat()
        self.boot.return_value = self.boot_row(cutoff, self.boot.return_value["recordId"] + 1)
        self.sample(300, cutoff)
        self.assertTrue(self.observe(identity, "afterrestart")["checkpointRecorded"])
        self.rows.return_value = []

    def test_consistent_backup_with_unique_manifests_and_source_untouched(self):
        original = app.pilot.snapshot(self.data)
        self.sample(120)
        with self.assertRaises(beta.Blocked), library.inactive(self.db):
            self.fail("The library was opened while NexSpace was running")
        self.rows.return_value = []
        with library.inactive(self.db):
            first, second = library.backup(self.db), library.backup(self.db)
        self.assertNotEqual(first["manifest"], second["manifest"])
        self.assertEqual(first["library"], second["library"])
        self.assertEqual(app.pilot.snapshot(self.data), original)
        library.verify_backup(first)
        (Path(first["manifest"]).parent / "floating.db").write_bytes(b"invalid")
        with self.assertRaises(beta.Failed):
            library.verify_backup(first)
        library.verify_backup(second)

    def test_restart_requires_new_boot_and_preserves_reference_configuration_and_original(self):
        identity = self.initial_restart()
        self.sample(300)
        self.assertFalse(self.observe(identity, "afterrestart")["checkpointRecorded"])
        self.assertEqual(self.center.verify(identity)["status"], "BLOCKED")
        self.after_restart(identity)
        self.assertTrue(self.observe(identity, "restartclosed", reference=str(self.reference))["checkpointRecorded"])
        result = self.center.verify(identity)
        self.assertEqual((result["status"], result["details"]["osRestart"]), ("PASS", "PASS"))
        self.assertTrue(Path(result["details"]["backup"]).is_file())

    def test_changed_test_file_or_preferences_fail_restart(self):
        for change in ("file", "workspace"):
            with self.subTest(change=change):
                identity = self.initial_restart()
                self.after_restart(identity)
                if change == "file":
                    self.reference.write_bytes(b"other content")
                else:
                    with closing(sqlite3.connect(self.db)) as db:
                        db.execute("UPDATE workspace_state SET definition=?", ('{"theme":"Light"}',))
                        db.commit()
                self.assertEqual(self.observe(identity, "restartclosed", reference=str(self.reference))["status"], "FAIL")
                self.assertEqual(self.center.verify(identity)["status"], "FAIL")

    def test_mismatched_event_or_reuse_of_record_is_blocked(self):
        first = self.boot_row("2026-10-10T00:00:00Z", 1)
        after = self.boot_row("2026-10-10T01:00:00Z", 1)
        with self.assertRaises(beta.Blocked):
            next_beta.require_restart(first, after, "2026-10-10T00:30:00Z")
        after.update(recordId=2, eventStartUtc=first["bootUtc"])
        with self.assertRaises(beta.Blocked):
            next_beta.require_restart(first, after, "2026-10-10T00:30:00Z")

    def test_real_machine_with_one_version_blocked_before_reading_installation(self):
        self.machine.return_value["vm"] = False
        for scenario in (next_beta.UNINSTALL, next_beta.UPGRADE):
            result = self.center.run(scenario)
            self.assertEqual(result["status"], "BLOCKED")
            self.assertIn("VM Windows", result["reason"])
            self.assertFalse((self.center.folder(result["id"]) / next_beta.RECEIPT).exists())
        self.assertIn("segundo instalador", result["reason"])
        self.registry.assert_not_called()

    def test_uninstall_requires_absence_then_compatible_reinstall_in_fixture(self):
        identity = self.start(next_beta.UNINSTALL)
        self.observe(identity, "transitionbefore", reference=str(self.reference))
        paths = (beta.HOST, beta.CORE, "uninstall.exe")
        binaries = {name: (self.install / name).read_bytes() for name in paths}
        for name in paths:
            (self.install / name).unlink()
        self.links.return_value = {"menu": [], "desktop": False}
        with patch.object(next_beta.winreg, "OpenKey", side_effect=FileNotFoundError):
            self.assertTrue(self.observe(identity, "uninstalled", reference=str(self.reference))["checkpointRecorded"])
        for name, content in binaries.items():
            (self.install / name).write_bytes(content)
        self.links.return_value = {"menu": ["NexSpace.lnk"], "desktop": False}
        self.sample(330, self.point(identity, "uninstalled")["observedUtc"])
        self.observe(identity, "reinstalled")
        self.rows.return_value = []
        self.observe(identity, "transitionclosed", reference=str(self.reference))
        self.assertEqual(self.center.verify(identity)["status"], "PASS")

    def prepare_upgrade_fixture(self):
        self.assertEqual(self.center.run(next_beta.UPGRADE)["status"], "BLOCKED")
        version = "0.2.0-beta.2"
        build = "cccccccc-" + "d" * 32
        folder = self.storage / "builds" / build
        shutil.copytree(self.package, folder)
        setup = folder / f"NexSpace_{version}_x64-setup.exe"
        setup.write_bytes(b"Later NSIS fixture")
        source = dict(self.manifest, id=build, commit="c" * 40, version=version,
                      installer=dict(file=setup.name, sha256=app.pilot.digest(setup), bytes=setup.stat().st_size))
        app.pilot.write_json(folder / "package.json", source)
        self.patch(beta, "installer_version", side_effect=lambda path: self.version if path.parent == self.package else version)
        identity = self.start(next_beta.UPGRADE)
        self.observe(identity, "transitionbefore", reference=str(self.reference))
        self.registry.return_value["DisplayVersion"] = version
        self.sample(350, self.point(identity, "transitionbefore")["observedUtc"])
        self.assertTrue(self.observe(identity, "upgraded")["checkpointRecorded"])
        self.rows.return_value = []
        return identity

    def test_upgrade_requires_distinct_new_package_and_detects_missing_migration_backup(self):
        identity = self.prepare_upgrade_fixture()
        with closing(sqlite3.connect(self.db)) as db:
            db.execute("PRAGMA user_version=4")
        result = self.observe(identity, "transitionclosed", reference=str(self.reference))
        self.assertEqual(result["status"], "FAIL")
        self.assertIn("respaldo de migración", result["reason"])

    def test_upgrade_accepts_valid_migration_in_fixture(self):
        identity = self.prepare_upgrade_fixture()
        instant = self.point(identity, "transitionbefore")["technical"]["backup"]
        migration = self.data / "backups" / "floating.db.pre-v4-fixture.bak"
        migration.parent.mkdir()
        shutil.copyfile(Path(instant["manifest"]).parent / "floating.db", migration)
        with closing(sqlite3.connect(self.db)) as db:
            db.execute("PRAGMA user_version=4")
        self.assertTrue(self.observe(identity, "transitionclosed", reference=str(self.reference))["checkpointRecorded"])
        self.assertEqual(self.center.verify(identity)["status"], "PASS")


if __name__ == "__main__":
    unittest.main()
