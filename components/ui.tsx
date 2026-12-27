import {
  useState,
  useEffect,
  useLayoutEffect,
  useRef,
  type ReactNode,
} from "react";
import { Check, ChevronDown, Copy, X } from "lucide-react";
import type { Action, Summary } from "@/lib/types";
export type Mutate = (
  action: Action,
) => Promise<{ projectId?: string; token?: string }>;
export const fmt = (n: number) =>
  n.toLocaleString("en-US", { maximumFractionDigits: 1 });
export const compact = (n: number) =>
  n >= 1000000
    ? Number((n / 1e6).toFixed(2)) + "M"
    : n >= 10000
      ? Number((n / 1000).toFixed(1)) + "K"
      : fmt(n);
export const ago = (time: number) => {
  const s = Math.max(0, Math.floor((Date.now() - time) / 1000));
  return s < 10
    ? "Just now"
    : s < 60
      ? s + "s ago"
      : s < 3600
        ? Math.floor(s / 60) + "m ago"
        : s < 86400
          ? Math.floor(s / 3600) + "h ago"
          : Math.floor(s / 86400) + "d ago";
};
export const rate = (s: Summary) =>
  s.requests ? (100 * s.errors) / s.requests : 0;
export const uptime = (s: Summary) =>
  s.requests ? 100 * (1 - s.failed / s.requests) : 0;
export function Logo() {
  return (
    <div className="brand">
      <svg
        width="31"
        height="31"
        viewBox="0 0 32 32"
        fill="currentColor"
        aria-hidden
      >
        <path d="M0 26 12.8 4h7.7L7.7 26zM11 26 22.2 6.8l3.9 6.7L18.7 26zM22 26l5.7-9.7L32 24l-1.2 2z" />
      </svg>
      Relay
    </div>
  );
}
export function Drop({
  label,
  children,
  align = "right",
  className = "",
  title,
}: {
  label: ReactNode;
  children: ReactNode;
  align?: "left" | "right";
  className?: string;
  title?: string;
}) {
  const [open, toggle] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) toggle(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") toggle(false);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  return (
    <div className={"drop " + className} ref={ref}>
      <button
        type="button"
        title={title}
        aria-expanded={open}
        onClick={() => toggle(!open)}
      >
        {label}
      </button>
      {open && (
        <div
          className={"menu " + align}
          onClick={(e) => {
            if ((e.target as Element).closest("button")) toggle(false);
          }}
        >
          {children}
        </div>
      )}
    </div>
  );
}
export function Filter({
  value,
  onChange,
  items,
  icon,
  label,
}: {
  value: string;
  onChange: (v: string) => void;
  items: [string, string][];
  icon?: ReactNode;
  label: string;
}) {
  return (
    <Drop
      title={label}
      label={
        <>
          {icon}
          <span className="truncate">
            {items.find((a) => a[0] === value)?.[1] || value}
          </span>
          <ChevronDown size={14} />
        </>
      }
    >
      <small>{label}</small>
      {items.map(([id, name]) => (
        <button key={id} onClick={() => onChange(id)}>
          {name}
          {value === id && <Check size={15} />}
        </button>
      ))}
    </Drop>
  );
}
export function Modal({
  title,
  children,
  close,
  wide = false,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  // Mount responsive chart children only when the dialog has a measurable width.
  const [visible, setVisible] = useState(false);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    setVisible(true);
    return () => dialog.close();
  }, []);
  useLayoutEffect(() => {
    if (visible)
      ref.current
        ?.querySelector<HTMLElement>("input:not([type=hidden])")
        ?.focus();
  }, [visible]);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={wide ? "wide" : ""}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div>
        <header className="hrow">
          <h2>{title}</h2>
          <button aria-label="Close" className="icon" onClick={close}>
            <X />
          </button>
        </header>
        <div className="modal-body">{visible && children}</div>
      </div>
    </dialog>
  );
}
export function CopyButton({
  value,
  label,
}: {
  value: string;
  label?: string;
}) {
  const [msg, set] = useState("");
  return (
    <button
      className={label ? "btn" : "icon"}
      title="Copy to clipboard"
      aria-label={label || "Copy"}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          set("Copied");
        } catch {
          set("Select text to copy");
        }
        setTimeout(() => set(""), 2000);
      }}
    >
      {msg ? <Check /> : <Copy />}
      {msg || label}
    </button>
  );
}
export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}
export function Badge({ name }: { name: string }) {
  return (
    <span
      className={
        "badge " +
        (name === "production" ? "prod" : name === "staging" ? "stage" : "")
      }
    >
      <i />
      {name}
    </span>
  );
}
