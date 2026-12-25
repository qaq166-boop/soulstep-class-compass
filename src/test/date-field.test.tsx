import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DateTextInput } from "@/components/date-field";

/** The date fields are typed as YYYY-MM-DD text: the native date input splits the
  date into segments, so typing a full date can land in the wrong segment. */
describe("DateTextInput", () => {
  it("renders a plain text field with the YYYY-MM-DD hint, not a native date picker", () => {
    render(<DateTextInput id="test-date" value="" onChange={() => {}} />);

    const input = screen.getByPlaceholderText("YYYY-MM-DD") as HTMLInputElement;
    expect(input.id).toBe("test-date");
    expect(input.type).toBe("text");
    expect(input.inputMode).toBe("numeric");
    expect(input.getAttribute("autocomplete")).toBe("off");
    expect(input.maxLength).toBe(10);
  });
});
