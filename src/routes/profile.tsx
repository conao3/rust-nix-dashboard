import { createFileRoute } from "@tanstack/react-router";
import { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { invoke } from "../lib/tauri";
import { ansiToPlainText, formatInvokeError } from "../lib/inspection";
import { Button, Heading, Text, ProgressCircle } from "@react-spectrum/s2";
import { ConfirmDialog } from "../components/confirm-dialog";
import { profileConfirmation, type ProfileAction } from "../lib/confirmations";
import { profileSearchParams } from "../lib/search-params";
import { profileListSchema } from "../types/nix";

export const Route = createFileRoute("/profile")({
  validateSearch: profileSearchParams,
  component: Profile,
});

/** One element, or every element when `element` is null. */
type UpgradeTarget = { element: string | null };

function Profile() {
  const queryClient = useQueryClient();
  const { showHistory = false } = Route.useSearch();
  const navigate = Route.useNavigate();
  const [confirming, setConfirming] = useState<ProfileAction>();

  const {
    data: profileData,
    error,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: ["nix-profile-list"],
    queryFn: async () => {
      const resultJson = await invoke<string>("nix_profile_list");
      return profileListSchema.parse(JSON.parse(resultJson));
    },
  });

  const removeMutation = useMutation({
    mutationFn: async (element: string) => {
      await invoke<string>("nix_profile_remove", { element });
    },
    onMutate: () => {
      upgradeMutation.reset();
      rollbackMutation.reset();
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["nix-profile-list"] });
      void queryClient.invalidateQueries({ queryKey: ["nix-profile-history"] });
    },
  });

  const upgradeMutation = useMutation({
    mutationFn: async (target: UpgradeTarget) => {
      await invoke<string>("nix_profile_upgrade", { element: target.element });
    },
    onMutate: () => {
      removeMutation.reset();
      rollbackMutation.reset();
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["nix-profile-list"] });
      void queryClient.invalidateQueries({ queryKey: ["nix-profile-history"] });
    },
  });

  const {
    data: historyData,
    error: historyError,
    isFetching: isFetchingHistory,
    refetch: refetchHistory,
  } = useQuery({
    queryKey: ["nix-profile-history"],
    queryFn: async () => {
      return await invoke<string>("nix_profile_history");
    },
    enabled: showHistory,
  });

  const rollbackMutation = useMutation({
    mutationFn: async () => {
      await invoke<string>("nix_profile_rollback");
    },
    onMutate: () => {
      removeMutation.reset();
      upgradeMutation.reset();
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["nix-profile-list"] });
      void queryClient.invalidateQueries({ queryKey: ["nix-profile-history"] });
    },
  });

  const profileEntries = profileData
    ? Object.entries(profileData.elements)
    : [];

  const historyText = useMemo(() => {
    if (!historyData) return "";
    return ansiToPlainText(historyData);
  }, [historyData]);

  const mutationPending =
    removeMutation.isPending ||
    upgradeMutation.isPending ||
    rollbackMutation.isPending;

  const isUpgradeAllPending =
    upgradeMutation.isPending && upgradeMutation.variables.element === null;

  const mutationError =
    removeMutation.error ?? upgradeMutation.error ?? rollbackMutation.error;

  function runConfirmed(action: ProfileAction) {
    switch (action.kind) {
      case "remove":
        return removeMutation.mutate(action.element);
      case "upgradeAll":
        return upgradeMutation.mutate({ element: null });
      case "rollback":
        return rollbackMutation.mutate();
    }
  }

  return (
    <div className="flex min-h-0 w-full max-w-4xl flex-1 flex-col gap-6">
      <ConfirmDialog
        confirmation={confirming && profileConfirmation(confirming)}
        onConfirm={() => confirming && runConfirmed(confirming)}
        onDismiss={() => setConfirming(undefined)}
      />
      <div className="flex-none rounded-lg border border-gray-200 bg-white p-6 shadow-sm dark:border-gray-800 dark:bg-gray-900">
        <div className="mb-4 flex items-center justify-between">
          <Heading level={1}>Installed Packages</Heading>
          <div className="flex gap-2">
            <Button
              variant="secondary"
              onPress={() =>
                void navigate({
                  search: { showHistory: !showHistory || undefined },
                  replace: true,
                })
              }
            >
              {showHistory ? "Hide History" : "Show History"}
            </Button>
            <Button
              variant="secondary"
              onPress={() => void refetch()}
              isDisabled={isFetching || mutationPending}
            >
              Refresh
            </Button>
            <Button
              variant="accent"
              onPress={() => setConfirming({ kind: "upgradeAll" })}
              isPending={isUpgradeAllPending}
              isDisabled={mutationPending && !isUpgradeAllPending}
            >
              Upgrade All
            </Button>
          </div>
        </div>

        {isFetching && (
          <div className="mb-4 flex items-center gap-3 rounded border border-blue-200 bg-blue-50 p-4 dark:border-blue-800 dark:bg-blue-900/20">
            <ProgressCircle
              aria-label="Loading profile"
              isIndeterminate
              size="S"
            />
            <Text>Loading installed packages...</Text>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="mb-4 rounded border border-red-200 bg-red-50 p-3 dark:border-red-800 dark:bg-red-900/20"
          >
            <Text>Could not load profile: {formatInvokeError(error)}</Text>
          </div>
        )}

        {mutationError && (
          <div
            role="alert"
            className="mb-4 rounded border border-red-200 bg-red-50 p-3 dark:border-red-800 dark:bg-red-900/20"
          >
            <Text>
              Profile operation failed: {formatInvokeError(mutationError)}
            </Text>
          </div>
        )}

        {showHistory && (
          <div className="mb-4">
            <div className="mb-2 flex items-center justify-between">
              <Heading level={3}>Profile History</Heading>
              <Button
                variant="negative"
                onPress={() => setConfirming({ kind: "rollback" })}
                isPending={rollbackMutation.isPending}
                isDisabled={mutationPending && !rollbackMutation.isPending}
              >
                Rollback to Previous
              </Button>
            </div>
            {isFetchingHistory && (
              <div className="flex items-center gap-3 rounded border border-blue-200 bg-blue-50 p-4 dark:border-blue-800 dark:bg-blue-900/20">
                <ProgressCircle
                  aria-label="Loading history"
                  isIndeterminate
                  size="S"
                />
                <Text>Loading profile history...</Text>
              </div>
            )}
            {historyError && (
              <div className="flex flex-col items-start gap-2 rounded border border-red-200 bg-red-50 p-3 dark:border-red-800 dark:bg-red-900/20">
                <p role="alert">
                  Could not load profile history:{" "}
                  {formatInvokeError(historyError)}
                </p>
                <Button
                  variant="secondary"
                  onPress={() => void refetchHistory()}
                >
                  Retry
                </Button>
              </div>
            )}
            {!isFetchingHistory && !historyError && historyData && (
              <div className="rounded border border-gray-200 bg-gray-50 p-4 dark:border-gray-700 dark:bg-gray-800/50">
                <pre className="whitespace-pre-wrap text-sm font-mono">
                  {historyText}
                </pre>
              </div>
            )}
          </div>
        )}

        {!isFetching && !error && profileEntries.length === 0 && (
          <div className="rounded border border-gray-200 bg-gray-50 p-6 text-center dark:border-gray-700 dark:bg-gray-800/50">
            <Text>No packages installed in profile.</Text>
          </div>
        )}

        {!isFetching && profileEntries.length > 0 && (
          <div className="flex flex-col gap-2">
            {profileEntries.map(([packageName, element]) => {
              const rowUpgradePending =
                upgradeMutation.isPending &&
                upgradeMutation.variables.element === packageName;
              const rowRemovePending =
                removeMutation.isPending &&
                removeMutation.variables === packageName;

              return (
                <div
                  key={packageName}
                  className="flex items-center justify-between rounded border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800"
                >
                  <div className="flex-1">
                    <div className="font-semibold">{packageName}</div>
                    <div className="text-sm text-gray-600 dark:text-gray-400">
                      Priority: {element.priority}
                      {!element.active && " (inactive)"}
                    </div>
                    {element.storePaths.length > 0 && (
                      <div className="mt-1 text-xs text-gray-500 dark:text-gray-500 font-mono">
                        {element.storePaths[0]}
                      </div>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <Button
                      variant="secondary"
                      onPress={() =>
                        upgradeMutation.mutate({ element: packageName })
                      }
                      isPending={rowUpgradePending}
                      isDisabled={mutationPending && !rowUpgradePending}
                    >
                      Upgrade
                    </Button>
                    <Button
                      variant="negative"
                      onPress={() =>
                        setConfirming({ kind: "remove", element: packageName })
                      }
                      isPending={rowRemovePending}
                      isDisabled={mutationPending && !rowRemovePending}
                    >
                      Remove
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
