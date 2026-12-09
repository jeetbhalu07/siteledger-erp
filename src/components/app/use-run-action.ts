"use client";

import { useCallback, useState } from "react";
import { toast } from "sonner";
import type { ActionResult } from "@/server/actions/define-action";
import { useStepUp } from "./step-up";
import { useMessage } from "./use-message";

/**
 * Runs a server action: re-asks for the password when the server requires step-up,
 * shows a toast for non-field errors and tracks the pending state.
 */
export function useRunAction() {
  const stepUp = useStepUp();
  const msg = useMessage();
  const [pending, setPending] = useState(false);

  const run = useCallback(
    async <T,>(call: () => Promise<ActionResult<T>>, opts: { success?: string } = {}): Promise<ActionResult<T>> => {
      setPending(true);
      try {
        let r = await call();
        if (!r.ok && r.error.code === "STEP_UP_REQUIRED" && (await stepUp.request())) r = await call();
        if (r.ok) {
          if (opts.success) toast.success(opts.success);
        } else if (!(r.error.code === "VALIDATION" && r.error.fieldErrors && Object.keys(r.error.fieldErrors).length)) {
          if (r.error.code !== "STEP_UP_REQUIRED") toast.error(msg(r.error.messageKey));
        }
        return r;
      } finally {
        setPending(false);
      }
    },
    [stepUp, msg],
  );
  return { run, pending };
}
