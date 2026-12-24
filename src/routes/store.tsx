import { createFileRoute } from "@tanstack/react-router";
import { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { invoke } from "../lib/tauri";
import {
  ansiToPlainText,
  filterGcRoots,
  formatInvokeError,
} from "../lib/inspection";
import {
  Button,
  Heading,
  Text,
  TextField,
  ProgressCircle,
  Accordion,
  AccordionItem,
  AccordionItemTitle,
  AccordionItemPanel,
  Badge,
} from "@react-spectrum/s2";
import { ConfirmDialog } from "../components/confirm-dialog";
import { storeConfirmation, type StoreAction } from "../lib/confirmations";
import { storeSearchParams } from "../lib/search-params";
import { useUrlText } from "../lib/use-url-text";
import { gcRootsSummarySchema, storeStatsSchema } from "../types/nix";
import { filesize } from "filesize";

export const Route = createFileRoute("/store")({
  validateSearch: storeSearchParams,
  component: Store,
});

function Store() {
  const queryClient = useQueryClient();
  const [gcOutput, setGcOutput] = useState<string>("");
  const [optimiseOutput, setOptimiseOutput] = useState<string>("");
  const [confirming, setConfirming] = useState<StoreAction>();
  const { showRoots: showGcRoots = false, filter = "" } = Route.useSearch();
  const navigate = Route.useNavigate();
  const [rootFilter, setRootFilter] = useUrlText(filter, (value) => {
    void navigate({
      search: (previous) => ({ ...previous, filter: value || undefined }),
      replace: true,
    });
  });

  const {
    data: storeStats,
    error: statsError,
    refetch: refetchStats,
    isFetching: isFetchingStats,
  } = useQuery({
    queryKey: ["nix-store-stats"],
    queryFn: async () => {
      const resultJson = await invoke<string>("nix_store_stats");
      return storeStatsSchema.parse(JSON.parse(resultJson));
    },
  });

  const {
    data: gcRootsSummary,
    isFetching: isFetchingGcRoots,
    error: rootsError,
    refetch: refetchGcRoots,
  } = useQuery({
    queryKey: ["nix-store-gc-roots"],
    queryFn: async () => {
      const resultJson = await invoke<string>("nix_store_gc_roots");
      return gcRootsSummarySchema.parse(JSON.parse(resultJson));
    },
    enabled: showGcRoots,
  });

  const gcDryRunMutation = useMutation({
    mutationFn: async () => {
      const result = await invoke<string>("nix_store_gc", { dryRun: true });
      return result;
    },
    onMutate: () => {
      gcMutation.reset();
      setGcOutput("");
    },
    onSuccess: setGcOutput,
  });

  const gcMutation = useMutation({
    mutationFn: async () => {
      const result = await invoke<string>("nix_store_gc", { dryRun: false });
      return result;
    },
    onMutate: () => {
      gcDryRunMutation.reset();
      setGcOutput("");
    },
    onSuccess: (data) => {
      setGcOutput(data);
      void queryClient.invalidateQueries({ queryKey: ["nix-store-stats"] });
      void queryClient.invalidateQueries({ queryKey: ["nix-store-gc-roots"] });
    },
  });

  const optimiseMutation = useMutation({
    mutationFn: async () => {
      const result = await invoke<string>("nix_store_optimise");
      return result;
    },
    onMutate: () => setOptimiseOutput(""),
    onSuccess: (data) => {
      setOptimiseOutput(data);
      void queryClient.invalidateQueries({ queryKey: ["nix-store-stats"] });
    },
  });

  const categories = useMemo(
    () => (gcRootsSummary ? filterGcRoots(gcRootsSummary, rootFilter) : []),
    [gcRootsSummary, rootFilter],
  );
  const matchingRoots = categories.reduce(
    (total, category) => total + category.count,
    0,
  );
  const gcError = gcMutation.error ?? gcDryRunMutation.error;
  const storeOperationPending =
    gcDryRunMutation.isPending ||
    gcMutation.isPending ||
    optimiseMutation.isPending;

  function runConfirmed(action: StoreAction) {
    switch (action.kind) {
      case "gc":
        return gcMutation.mutate();
      case "optimise":
        return optimiseMutation.mutate();
    }
  }

  return (
    <div className="flex min-h-0 w-full max-w-4xl flex-1 flex-col gap-6">
      <ConfirmDialog
        confirmation={confirming && storeConfirmation(confirming)}
        onConfirm={() => confirming && runConfirmed(confirming)}
        onDismiss={() => setConfirming(undefined)}
      />
      <div className="flex-none rounded-lg border border-gray-200 bg-white p-6 shadow-sm dark:border-gray-800 dark:bg-gray-900">
        <Heading level={1}>Nix Store Management</Heading>
      </div>

      <div className="flex-none rounded-lg border border-gray-200 bg-white p-6 shadow-sm dark:border-gray-800 dark:bg-gray-900">
        <div className="mb-4">
          <Heading level={2}>Store Information</Heading>
        </div>
        {isFetchingStats && (
          <div className="flex items-center gap-3">
            <ProgressCircle
              aria-label="Loading store stats"
              isIndeterminate
              size="S"
            />
            <Text>Loading store information...</Text>
          </div>
        )}
        {statsError && (
          <div className="flex flex-col items-start gap-2">
            <p role="alert">
              Could not load store information: {formatInvokeError(statsError)}
            </p>
            <Button variant="secondary" onPress={() => void refetchStats()}>
              Retry
            </Button>
          </div>
        )}
        {storeStats && (
          <div className="flex flex-col gap-3">
            <div className="rounded border border-gray-200 bg-gray-50 p-4 dark:border-gray-700 dark:bg-gray-800/50">
              <div className="mb-2 text-sm font-semibold">
                Store Filesystem Usage
              </div>
              <div className="text-2xl font-bold">
                {filesize(storeStats.usedBytes, { standard: "jedec" })}
              </div>
              <div className="text-xs text-gray-600 dark:text-gray-400">
                {storeStats.usedBytes.toLocaleString()} bytes
              </div>
            </div>
            <div className="rounded border border-gray-200 bg-gray-50 p-4 dark:border-gray-700 dark:bg-gray-800/50">
              <div className="mb-2 text-sm font-semibold">Store Paths</div>
              <div className="text-2xl font-bold">
                {storeStats.storePathCount.toLocaleString()}
              </div>
              <div className="text-xs text-gray-600 dark:text-gray-400">
                packages in /nix/store
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="flex-none rounded-lg border border-gray-200 bg-white p-6 shadow-sm dark:border-gray-800 dark:bg-gray-900">
        <div className="mb-4 flex items-center justify-between">
          <Heading level={2}>GC Roots</Heading>
          <Button
            variant="secondary"
            aria-expanded={showGcRoots}
            aria-controls="gc-roots-panel"
            onPress={() =>
              void navigate({
                search: (previous) => ({
                  ...previous,
                  showRoots: !showGcRoots || undefined,
                }),
                replace: true,
              })
            }
          >
            {showGcRoots ? "Hide Roots" : "Show Roots"}
          </Button>
        </div>
        <div className="mb-2">
          <Text>
            GC roots prevent store paths from being garbage collected.
          </Text>
        </div>
        <div id="gc-roots-panel" hidden={!showGcRoots}>
          {showGcRoots && (
            <>
              {isFetchingGcRoots && (
                <div className="flex items-center gap-3 rounded border border-blue-200 bg-blue-50 p-4 dark:border-blue-800 dark:bg-blue-900/20">
                  <ProgressCircle
                    aria-label="Loading GC roots"
                    isIndeterminate
                    size="S"
                  />
                  <Text>Loading GC roots...</Text>
                </div>
              )}
              {rootsError && (
                <div className="flex flex-col items-start gap-2">
                  <p role="alert">
                    Could not load GC roots: {formatInvokeError(rootsError)}
                  </p>
                  <Button
                    variant="secondary"
                    onPress={() => void refetchGcRoots()}
                  >
                    Retry
                  </Button>
                </div>
              )}
              {gcRootsSummary && (
                <div className="flex flex-col gap-3">
                  <div className="rounded border border-gray-200 bg-gray-50 p-4 dark:border-gray-700 dark:bg-gray-800/50">
                    <div className="mb-2 text-sm font-semibold">
                      Total GC Roots
                    </div>
                    <div className="text-2xl font-bold">
                      {gcRootsSummary.total.toLocaleString()}
                    </div>
                  </div>
                  {!!gcRootsSummary.ignoredLines && (
                    <p role="status">
                      Skipped {gcRootsSummary.ignoredLines.toLocaleString()}{" "}
                      unrecognised output lines.
                    </p>
                  )}
                  {gcRootsSummary.total > 0 && (
                    <TextField
                      label="Filter GC roots"
                      description="Match a source or target path."
                      value={rootFilter}
                      onChange={setRootFilter}
                    />
                  )}
                  <p role="status">
                    {matchingRoots.toLocaleString()} of{" "}
                    {gcRootsSummary.total.toLocaleString()} roots
                  </p>
                  {categories.length === 0 ? (
                    <Text>
                      {gcRootsSummary.total
                        ? "No roots match this filter."
                        : "No GC roots reported."}
                    </Text>
                  ) : (
                    <div className="rounded border border-gray-200 bg-gray-50 p-4 dark:border-gray-700 dark:bg-gray-800/50">
                      <div className="mb-3 text-sm font-semibold">
                        Categories Breakdown
                      </div>
                      <Accordion>
                        {categories.map(({ name, count, items }) => (
                          <AccordionItem key={name} id={name}>
                            <AccordionItemTitle>
                              <div>{name}</div>
                              <Badge>{count.toLocaleString()}</Badge>
                            </AccordionItemTitle>
                            <AccordionItemPanel>
                              <div className="max-h-64 overflow-auto rounded border border-gray-200 bg-white p-3 dark:border-gray-700 dark:bg-gray-900">
                                <pre className="whitespace-pre-wrap text-xs font-mono">
                                  {items.slice(0, 100).join("\n")}
                                  {items.length > 100 &&
                                    `\n\n... and ${items.length - 100} more`}
                                </pre>
                              </div>
                            </AccordionItemPanel>
                          </AccordionItem>
                        ))}
                      </Accordion>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      <div className="flex-none rounded-lg border border-gray-200 bg-white p-6 shadow-sm dark:border-gray-800 dark:bg-gray-900">
        <div className="mb-4 flex items-center justify-between">
          <Heading level={2}>Garbage Collection</Heading>
          <div className="flex gap-2">
            <Button
              variant="secondary"
              onPress={() => gcDryRunMutation.mutate()}
              isDisabled={storeOperationPending && !gcDryRunMutation.isPending}
              isPending={gcDryRunMutation.isPending}
            >
              Preview (Dry Run)
            </Button>
            <Button
              variant="negative"
              onPress={() =>
                gcDryRunMutation.mutate(undefined, {
                  onSuccess: (preview) =>
                    setConfirming({ kind: "gc", preview }),
                })
              }
              isDisabled={storeOperationPending && !gcMutation.isPending}
              isPending={gcMutation.isPending}
            >
              Run GC
            </Button>
          </div>
        </div>
        <div className="mb-2">
          <Text>
            Remove unreferenced store paths to free up disk space. A dry run
            shows the result before anything is deleted.
          </Text>
        </div>
        {(gcDryRunMutation.isPending || gcMutation.isPending) && (
          <div className="flex items-center gap-3 rounded border border-blue-200 bg-blue-50 p-4 dark:border-blue-800 dark:bg-blue-900/20">
            <ProgressCircle
              aria-label="Running garbage collection"
              isIndeterminate
              size="S"
            />
            <Text>
              {gcMutation.isPending
                ? "Running garbage collection..."
                : "Finding unreferenced store paths..."}
            </Text>
          </div>
        )}
        {gcError && (
          <p role="alert">
            Garbage collection failed: {formatInvokeError(gcError)}
          </p>
        )}
        {gcOutput && (
          <div className="rounded border border-gray-200 bg-gray-50 p-4 dark:border-gray-700 dark:bg-gray-800/50">
            <pre className="whitespace-pre-wrap text-sm font-mono">
              {ansiToPlainText(gcOutput)}
            </pre>
          </div>
        )}
      </div>

      <div className="flex-none rounded-lg border border-gray-200 bg-white p-6 shadow-sm dark:border-gray-800 dark:bg-gray-900">
        <div className="mb-4 flex items-center justify-between">
          <Heading level={2}>Store Optimisation</Heading>
          <Button
            variant="accent"
            onPress={() => setConfirming({ kind: "optimise" })}
            isDisabled={storeOperationPending && !optimiseMutation.isPending}
            isPending={optimiseMutation.isPending}
          >
            Optimise Store
          </Button>
        </div>
        <div className="mb-2">
          <Text>
            Hard-link identical files in the store to save disk space.
          </Text>
        </div>
        {optimiseMutation.isPending && (
          <div className="flex items-center gap-3 rounded border border-blue-200 bg-blue-50 p-4 dark:border-blue-800 dark:bg-blue-900/20">
            <ProgressCircle
              aria-label="Optimising store"
              isIndeterminate
              size="S"
            />
            <Text>Optimising store...</Text>
          </div>
        )}
        {optimiseMutation.error && (
          <p role="alert">
            Store optimisation failed:{" "}
            {formatInvokeError(optimiseMutation.error)}
          </p>
        )}
        {optimiseOutput && (
          <div className="rounded border border-gray-200 bg-gray-50 p-4 dark:border-gray-700 dark:bg-gray-800/50">
            <pre className="whitespace-pre-wrap text-sm font-mono">
              {ansiToPlainText(optimiseOutput)}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
}
