"use client";

import { useOptimistic, useState, useTransition } from "react";
import { STATUSES, type Status } from "@/lib/domain";
import { setStatus } from "./actions";

/** Inline status change: the most frequent edit, done without opening the record. */
export function StatusSelect({
  id,
  status,
  labels,
  label,
  failed,
}: {
  id: string;
  status: Status;
  labels: Record<Status, string>;
  label: string;
  failed: string;
}) {
  const [optimistic, setOptimistic] = useOptimistic(status);
  const [pending, start] = useTransition();
  const [error, setError] = useState(false);

  return (
    <span className="inline-flex flex-wrap items-center gap-x-2">
    <label className="relative inline-flex items-center">
      <span className="sr-only">{label}</span>
      <span
        aria-hidden
        className="pointer-events-none absolute left-2.5 size-2.5 rounded-full"
        style={{ background: `var(--st-${optimistic})` }}
      />
      <select
        value={optimistic}
        disabled={pending}
        onChange={(e) => {
          const next = e.target.value as Status;
          setError(false);
          start(async () => {
            setOptimistic(next);
            // On failure the optimistic value falls back to the saved one.
            const { ok } = await setStatus(id, next);
            if (!ok) setError(true);
          });
        }}
        className="h-8 cursor-pointer appearance-none rounded-md border border-transparent bg-transparent pl-7 pr-3 text-sm text-ink hover:border-rule-strong hover:bg-sheet-raised focus-visible:border-tape disabled:opacity-60"
      >
        {STATUSES.map((s) => (
          <option key={s} value={s}>
            {labels[s]}
          </option>
        ))}
      </select>
    </label>
      <span role="alert" className="text-xs text-danger empty:hidden">
        {error ? failed : ""}
      </span>
    </span>
  );
}
