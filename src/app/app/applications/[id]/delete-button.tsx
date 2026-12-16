"use client";

import { useState, useTransition } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui";
import { deleteApplication } from "../actions";

export function DeleteButton({ id, label, confirm, failed }: { id: string; label: string; confirm: string; failed: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState(false);
  return (
    <div className="grid justify-items-start gap-2">
      <Button
        type="button"
        variant="danger"
        disabled={pending}
        onClick={() => {
          if (!window.confirm(confirm)) return;
          setError(false);
          start(async () => {
            // On success the action redirects; it only returns on failure.
            await deleteApplication(id);
            setError(true);
          });
        }}
      >
        <Trash2 className="size-4" aria-hidden /> {label}
      </Button>
      <p role="alert" className="text-sm text-danger empty:hidden">
        {error ? failed : ""}
      </p>
    </div>
  );
}
