import type { ComponentProps } from "react";
import { Input } from "@/components/ui/input";

/**
 * A date field you type as YYYY-MM-DD. The native <input type="date"> splits the
 * date into day/month/year segments on some browsers, so pasting or typing a full
 * date lands in the wrong segment (once producing year 0007); a plain text field
 * with format validation avoids that. Callers validate with isValidDateString.
 */
export function DateTextInput(props: Omit<ComponentProps<"input">, "type">) {
  return (
    <Input
      type="text"
      inputMode="numeric"
      autoComplete="off"
      placeholder="YYYY-MM-DD"
      maxLength={10}
      {...props}
    />
  );
}
