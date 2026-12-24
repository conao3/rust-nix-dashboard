import { AlertDialog, DialogContainer } from "@react-spectrum/s2";
import type { Confirmation } from "../lib/confirmations";

type ConfirmDialogProps = {
  confirmation: Confirmation | undefined;
  onConfirm: () => void;
  onDismiss: () => void;
};

/** Asks before an operation runs. Shown while `confirmation` is set. */
export function ConfirmDialog(props: ConfirmDialogProps) {
  return (
    <DialogContainer onDismiss={props.onDismiss}>
      {props.confirmation && (
        <AlertDialog
          title={props.confirmation.title}
          variant={props.confirmation.variant}
          primaryActionLabel={props.confirmation.actionLabel}
          cancelLabel="Cancel"
          autoFocusButton="cancel"
          onPrimaryAction={props.onConfirm}
        >
          {props.confirmation.message}
        </AlertDialog>
      )}
    </DialogContainer>
  );
}
