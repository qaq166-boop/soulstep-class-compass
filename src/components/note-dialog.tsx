import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { FieldError } from "@/components/states";

export type NoteDialogConfig = {
  title: string;
  description: string;
  confirmLabel: string;
  noteLabel?: string;
  noteRequired?: boolean;
  hideNote?: boolean;
  destructive?: boolean;
  onConfirm: (note: string) => void;
};

/** A confirmation step with an optional note; used before every action that changes a record. */
export function NoteDialog({
  config,
  pending,
  onClose,
}: {
  config: NoteDialogConfig | null;
  pending: boolean;
  onClose: () => void;
}) {
  const [note, setNote] = useState("");
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (config) {
      setNote("");
      setError(undefined);
    }
  }, [config]);

  return (
    <Dialog open={config !== null} onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent className="max-w-md">
        {config ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (config.noteRequired && note.trim() === "") {
                setError("請填寫原因");
                return;
              }
              config.onConfirm(note.trim());
            }}
          >
            <DialogHeader>
              <DialogTitle>{config.title}</DialogTitle>
              <DialogDescription>{config.description}</DialogDescription>
            </DialogHeader>
            <div className={config.hideNote ? "hidden" : "my-4"}>
              <Label htmlFor="note-dialog-note">
                {config.noteLabel ?? "備註"}
                {config.noteRequired ? "（必填）" : "（選填）"}
              </Label>
              <Textarea
                id="note-dialog-note"
                className="mt-1.5"
                value={note}
                maxLength={300}
                onChange={(e) => setNote(e.target.value)}
              />
              <FieldError message={error} />
            </div>
            <DialogFooter className="mt-4 gap-2">
              <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
                返回
              </Button>
              <Button type="submit" variant={config.destructive ? "destructive" : "default"} disabled={pending}>
                {pending ? "處理中…" : config.confirmLabel}
              </Button>
            </DialogFooter>
          </form>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
