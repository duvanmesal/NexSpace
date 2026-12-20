import test from "node:test";
import assert from "node:assert/strict";
import { dayCurve, deskKindOf, formatClock, freeSide, health, lastOpened, monthCells, notesOf, openedAgo, readNote, readsLarge, roundsDone, savedAgo, smooth, strip, tankLevel, timerSkip, timerStep, toggleTask, type TimerState } from "./model.ts";

const run = (s: Partial<TimerState>): TimerState => ({ phase: "work", round: 1, running: true, left: 0, total: 25 * 60000, endsAt: 1000, ...s });

test("widgets: solo se reconocen las cinco ventanas de widget", () => {
  assert.equal(deskKindOf("widget-clock"), "clock");
  assert.equal(deskKindOf("widget-links"), "links");
  assert.equal(deskKindOf("widget-"), null);
  assert.equal(deskKindOf("player"), null);
  assert.equal(deskKindOf("widget-clockx"), null);
});

test("widgets: el reloj da la hora y la fecha larga en español", () => {
  const { time, date } = formatClock(new Date(2026, 11, 16, 21, 47), "es");
  assert.equal(time, "21:47");
  assert.equal(date, "miércoles, 16 de diciembre");
});

test("widgets: el temporizador no cambia antes de tiempo ni en pausa", () => {
  const s = run({ endsAt: 5000 });
  assert.equal(timerStep(s, 4000, 25), s);
  const paused = run({ running: false, endsAt: 0 });
  assert.equal(timerStep(paused, 99999, 25), paused);
});

test("widgets: tras el enfoque empieza el descanso, y el largo tras la cuarta ronda", () => {
  assert.deepEqual(timerStep(run({ round: 1 }), 2000, 25), { phase: "break", round: 1, running: true, left: 5 * 60000, total: 5 * 60000, endsAt: 2000 + 5 * 60000 });
  assert.equal(timerStep(run({ round: 4 }), 2000, 25).phase, "long");
  assert.equal(timerStep(run({ round: 4 }), 2000, 25).total, 15 * 60000);
});

test("widgets: tras el descanso la siguiente ronda espera en pausa", () => {
  assert.deepEqual(timerStep(run({ phase: "break", round: 2 }), 2000, 50), { phase: "work", round: 3, running: false, left: 50 * 60000, total: 50 * 60000, endsAt: 0 });
  const after = timerStep(run({ phase: "long", round: 4 }), 2000, 25);
  assert.equal(after.round, 1);
  assert.equal(after.running, false);
});

test("widgets: «p. m.» va aparte de la hora, y con 24 h no existe", () => {
  const late = new Date(2026, 11, 18, 20, 38);
  const us = formatClock(late, "en-US");
  assert.deepEqual([us.time, us.half], ["8:38", "PM"]);
  assert.equal(formatClock(late, "es-ES").half, "");
  assert.equal(formatClock(late, "es").short, "vie 18");
});

test("reloj: la curva del día toca el suelo a medianoche y el techo a mediodía", () => {
  assert.equal(dayCurve(0), 0);
  assert.equal(dayCurve(12), 1);
  assert.ok(Math.abs(dayCurve(24)) < 1e-9 && dayCurve(20) < 0.5);
});

test("reloj: el mes empieza en lunes y cabe en seis semanas", () => {
  const dec = monthCells(new Date(2026, 11, 18));
  assert.deepEqual(dec.slice(0, 3), [null, 1, 2]);
  assert.equal(dec.at(-1), 31);
  for (let m = 0; m < 24; m++) assert.ok(monthCells(new Date(2026, m, 1)).length <= 42);
});

test("reloj: siempre hay un lado libre para la fecha, lejos de las dos agujas", () => {
  const at = { right: 90, left: 270, bottom: 180, top: 0 };
  for (let t = 0; t < 1440; t += 7) {
    const now = new Date(2026, 11, 18, 0, t), side = at[freeSide(now)];
    for (const hand of [now.getMinutes() * 6, ((now.getHours() % 12) + now.getMinutes() / 60) * 30]) {
      const gap = Math.abs(side - hand);
      assert.ok(Math.min(gap, 360 - gap) > 36, now.toTimeString());
    }
  }
});

test("temporizador: enfocarse vacía el depósito y descansar lo llena", () => {
  assert.equal(tankLevel("work", 25, 25), 1);
  assert.equal(tankLevel("work", 0, 25), 0);
  assert.equal(tankLevel("break", 5, 5), 0);
  assert.equal(tankLevel("long", 0, 15), 1);
  assert.equal(roundsDone({ phase: "work", round: 2 }), 1);
  assert.equal(roundsDone({ phase: "break", round: 2 }), 2);
});

test("temporizador: saltar termina el bloque, también en pausa", () => {
  assert.equal(timerSkip(run({ running: false, endsAt: 0, left: 9999 }), 2000, 25).phase, "break");
  const next = timerSkip(run({ phase: "break", round: 2 }), 2000, 25);
  assert.deepEqual([next.phase, next.round, next.running], ["work", 3, false]);
});

const GB = 1024 ** 3;
test("equipo: la frase dice qué pasa, y solo cuando pasa", () => {
  const ok = { cpu: 20, memory: { used: 9 * GB, total: 16 * GB }, disk: { free: 170 * GB, total: 476 * GB, drive: "C:" } };
  assert.equal(health(null, []).text, "Todo va bien");
  assert.equal(health(ok, [95, 95]).about, null);
  assert.equal(health({ ...ok, memory: { used: 15 * GB, total: 16 * GB } }, []).text, "Queda poca memoria");
  assert.equal(health({ ...ok, disk: { ...ok.disk, free: 6 * GB } }, []).text, "Queda poco espacio en C:");
  assert.equal(health({ ...ok, disk: { free: 9 * GB, total: 64 * GB, drive: "C:" } }, []).about, null);
  assert.equal(health(ok, Array(10).fill(96)).about, "cpu");
});

test("equipo: el trazo pasa por todos los puntos", () => {
  const d = smooth([[0, 5], [10, 1], [20, 9]]);
  assert.ok(d.startsWith("M0.0,5.0") && d.includes(" 10.0,1.0") && d.endsWith("20.0,9.0"));
  assert.equal(smooth([]), "");
});

test("accesos: cuándo se abrió, en palabras", () => {
  const now = new Date(2026, 11, 18, 10, 0).getTime(), min = 60000;
  assert.equal(openedAgo(now - 20000, now), "Ahora mismo");
  assert.equal(openedAgo(now + 5000, now), "Ahora mismo");
  assert.equal(openedAgo(now - 20 * min, now), "Hace 20 min");
  assert.equal(openedAgo(now - 3 * 60 * min, now), "Hace 3 h");
  assert.equal(openedAgo(now - 14 * 60 * min, now), "Ayer");
  assert.equal(openedAgo(now - 4 * 1440 * min, now), "Hace 4 días");
  assert.match(openedAgo(now - 30 * 1440 * min, now), /^18 nov/);
});

test("accesos: lo último abierto va primero y la tira no baila", () => {
  const rows = ["a", "b", "c", "d"].map((id) => ({ id }));
  assert.equal(lastOpened(rows, {}), null);
  const last = lastOpened(rows, { b: 5, d: 9, zz: 99 });
  assert.equal(last?.id, "d");
  assert.deepEqual(strip(rows, last, 3).map((r) => r.id), ["a", "b", "d"]);
  assert.deepEqual(strip(rows, rows[1], 3).map((r) => r.id), ["a", "b", "c"]);
});

test("nota: la de antes pasa a ser la primera, sin perder nada", () => {
  assert.deepEqual(notesOf({ text: "hola", at: 7 }), { notes: [{ text: "hola", at: 7 }], page: 0 });
  assert.deepEqual(notesOf({}), { notes: [{ text: "", at: 0 }], page: 0 });
  assert.equal(notesOf({ notes: [{ text: "a", at: 1 }, { text: "b", at: 2 }], page: 9 }).page, 1);
  assert.equal(notesOf({ notes: Array(20).fill({ text: "a", at: 1 }) }).notes.length, 8);
});

test("nota: título, texto y tareas; marcar una no cambia el resto", () => {
  const text = "Viaje\n\n- Reservar\n- [x] Pasajes\nLlevar abrigo";
  assert.deepEqual(readNote(text).map((l) => l.kind), ["title", "gap", "task", "task", "text"]);
  assert.equal(readNote("- Pan\n- Leche")[0].kind, "task");
  assert.equal(readNote("solo esto")[0].kind, "text");
  assert.equal(toggleTask(text, 2), "Viaje\n\n- [x] Reservar\n- [x] Pasajes\nLlevar abrigo");
  assert.equal(toggleTask(toggleTask(text, 3), 3), text);
  assert.equal(toggleTask(text, 0), text);
  assert.ok(readsLarge("Recoger el paquete antes de las 6") && !readsLarge("- Pan") && !readsLarge("a\nb"));
});

test("nota: cuándo se guardó", () => {
  const now = new Date(2026, 11, 18, 10, 0).getTime();
  assert.equal(savedAgo(0, now), "");
  assert.equal(savedAgo(now, now), "Guardada ahora");
  assert.equal(savedAgo(now - 120000, now), "Guardada hace 2 min");
  assert.match(savedAgo(now - 30 * 86400000, now), /^Guardada el 18 nov/);
});
