export interface Confirmation {
  title: string;
  message: string;
  actionLabel: string;
  variant: "confirmation" | "destructive";
}

export type ProfileAction =
  | { kind: "remove"; element: string }
  | { kind: "upgradeAll" }
  | { kind: "rollback" };

export function profileConfirmation(action: ProfileAction): Confirmation {
  switch (action.kind) {
    case "remove":
      return {
        title: `Remove ${action.element}?`,
        message: `${action.element} is removed from your profile. You can restore it by rolling back the profile.`,
        actionLabel: "Remove",
        variant: "destructive",
      };
    case "upgradeAll":
      return {
        title: "Upgrade all packages?",
        message:
          "Every package in your profile is upgraded to the latest version of its flake. This may download or build many packages.",
        actionLabel: "Upgrade All",
        variant: "confirmation",
      };
    case "rollback":
      return {
        title: "Roll back your profile?",
        message:
          "Your profile switches to its previous generation. Packages installed, upgraded or removed since then change back.",
        actionLabel: "Roll Back",
        variant: "destructive",
      };
  }
}

export type StoreAction =
  { kind: "gc"; preview: string } | { kind: "optimise" };

export function storeConfirmation(action: StoreAction): Confirmation {
  switch (action.kind) {
    case "gc": {
      const summary = lastLine(action.preview);
      return {
        title: "Run garbage collection?",
        message: `${summary ? `Dry run: ${summary}. ` : ""}Unreferenced store paths are deleted permanently. Nix downloads or builds them again when they are needed.`,
        actionLabel: "Delete Paths",
        variant: "destructive",
      };
    }
    case "optimise":
      return {
        title: "Optimise the store?",
        message:
          "Identical files in the store are replaced with hard links. This reads the whole store and may take a long time.",
        actionLabel: "Optimise",
        variant: "confirmation",
      };
  }
}

/** The last line with content, without a final period. */
function lastLine(output: string): string {
  const line = output.trim().split(/\r?\n/).pop() ?? "";
  return line.trim().replace(/\.$/, "");
}
