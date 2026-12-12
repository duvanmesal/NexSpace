import React, { useCallback, useEffect, useRef, useState } from "react";
import { describe } from "../bridge";
import { highlightRanges } from "../engine/text";

/** Icon button with an accessible name. `name` is both the tooltip and the aria-label. */
export function Button({
  name,
  action,
  children,
  selected = false,
  expanded,
  className = "",
  title,
  disabled,
}: {
  name: string;
  action: React.MouseEventHandler<HTMLButtonElement>;
  children: React.ReactNode;
  selected?: boolean;
  expanded?: boolean;
  className?: string;
  title?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className={(selected ? "selected " : "") + className}
      title={title ?? name}
      aria-label={name}
      aria-expanded={expanded}
      disabled={disabled}
      onClick={action}
    >
      {children}
    </button>
  );
}

/**
 * Soft line-break opportunities after `.`, `_`, `-` and `/` inside a name, so «Informe.docx» wraps at the dot
 * instead of in the middle of a word. Text content is unchanged.
 */
export function softBreaks(text: string): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  const parts = text.split(/([._\-/])/);
  parts.forEach((part, i) => {
    if (!part) return;
    out.push(part);
    if (i % 2 === 1) out.push(<wbr key={i} />);
  });
  return out;
}

/** Text with the matched part of a search emphasised. */
export function Highlighted({ text, query }: { text: string; query: string }) {
  const ranges = highlightRanges(text, query);
  if (!ranges.length) return <>{softBreaks(text)}</>;
  const parts: React.ReactNode[] = [];
  let at = 0;
  ranges.forEach(([start, end], i) => {
    if (start > at) parts.push(...softBreaks(text.slice(at, start)));
    parts.push(
      <mark className="nx-mark-hit" key={i}>
        {text.slice(start, end)}
      </mark>,
    );
    at = end;
  });
  if (at < text.length) parts.push(...softBreaks(text.slice(at)));
  return <>{parts}</>;
}

export function EmptyState({
  icon,
  title,
  text,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  text?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="nx-empty">
      {icon}
      <strong>{title}</strong>
      {text && <p>{text}</p>}
      {children}
    </div>
  );
}

export type Toast = { id: number; text: string; kind: "info" | "error"; action?: { label: string; run: () => void } };

/** Short confirmations and undo offers. Announced politely; never steals focus. */
export function useToasts() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const serial = useRef(0);
  const dismiss = useCallback((id: number) => setToasts((all) => all.filter((t) => t.id !== id)), []);
  const push = useCallback(
    (text: string, options: { kind?: Toast["kind"]; action?: Toast["action"]; ms?: number } = {}) => {
      const id = ++serial.current;
      setToasts((all) => [...all.slice(-2), { id, text, kind: options.kind ?? "info", action: options.action }]);
      window.setTimeout(() => dismiss(id), options.ms ?? (options.action ? 7000 : 4000));
    },
    [dismiss],
  );
  const view = (
    <div className="nx-toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div className={"nx-toast " + t.kind} key={t.id}>
          <span>{t.text}</span>
          {t.action && (
            <button
              type="button"
              className="nx-btn"
              onClick={() => {
                dismiss(t.id);
                t.action!.run();
              }}
            >
              {t.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  );
  return { push, view };
}

export type Form = {
  title: string;
  value?: string;
  confirm: string;
  /** Longest accepted value (default 260; imports of visual profiles need more). */
  maxLength?: number;
  /** 0.3.0-beta.2 · Explanation shown under the title (what the action does and does not do). */
  text?: string;
  apply: (value: string) => Promise<void>;
};

/** State shared by every surface: errors, retry, library change ticks, and the rename/confirm dialog. */
export function useShell() {
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [tick, setTick] = useState(0);
  const [form, setForm] = useState<Form>();
  const [value, setValue] = useState("");
  const [pending, setPending] = useState(false);
  const toasts = useToasts();

  const fail = useCallback((e: unknown) => setError(describe(e)), []);
  const run = useCallback((fn: () => Promise<unknown>) => void fn().catch(fail), [fail]);

  useEffect(() => {
    const change = () => setTick((t) => t + 1);
    // A toast, not the error strip: the library reload that follows every drop clears the strip before it can be read.
    const dropped = (e: Event) => toasts.push(describe((e as CustomEvent).detail), { kind: "error", ms: 9000 });
    window.addEventListener("library-changed", change);
    window.addEventListener("drop-error", dropped);
    return () => {
      window.removeEventListener("library-changed", change);
      window.removeEventListener("drop-error", dropped);
    };
  }, [toasts.push]);

  function ask(f: Form) {
    setValue(f.value || "");
    setForm(f);
  }

  const dialog = form && (
    <form
      className="editor"
      role="dialog"
      aria-label={form.title}
      aria-describedby={form.text ? "nx-editor-text" : undefined}
      onSubmit={(e) => {
        e.preventDefault();
        if (pending) return;
        setPending(true);
        run(async () => {
          try {
            await form.apply(value);
            setForm(undefined);
          } finally {
            setPending(false);
          }
        });
      }}
    >
      <strong>{form.title}</strong>
      {form.text && <p id="nx-editor-text" className="nx-editor-text">{form.text}</p>}
      {form.value !== undefined && (
        <input autoFocus aria-label={form.title} value={value} maxLength={form.maxLength ?? 260} onChange={(e) => setValue(e.target.value)} />
      )}
      <div>
        <button type="button" className="nx-btn" onClick={() => setForm(undefined)}>
          Cancelar
        </button>
        <button disabled={pending} type="submit" className="nx-btn primary">
          {form.confirm}
        </button>
      </div>
    </form>
  );

  return { error, setError, retry, setRetry, tick, form, setForm, ask, dialog, fail, run, toast: toasts.push, toasts: toasts.view };
}
