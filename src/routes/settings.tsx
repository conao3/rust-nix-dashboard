import { createFileRoute } from "@tanstack/react-router";
import { useState, useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { invoke } from "../lib/tauri";
import {
  formatInvokeError,
  formatLineList,
  parseLineList,
} from "../lib/inspection";
import {
  Button,
  Heading,
  Text,
  TextArea,
  TextField,
  Checkbox,
  ProgressCircle,
} from "@react-spectrum/s2";
import {
  dashboardConfigSchema,
  type NixDashboardConfig,
} from "../types/config";

export const Route = createFileRoute("/settings")({
  component: Settings,
});

function Settings() {
  const queryClient = useQueryClient();
  const [flakePath, setFlakePath] = useState("");
  const [hostname, setHostname] = useState("");
  const [preCommands, setPreCommands] = useState("");
  const [rebuildOptions, setRebuildOptions] = useState("");
  const [useSudo, setUseSudo] = useState(true);
  const [useNom, setUseNom] = useState(true);
  const [isDirty, setIsDirty] = useState(false);

  const {
    data: configData,
    error: loadError,
    isPending: isLoadingConfig,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: ["config"],
    queryFn: async () => {
      const resultJson = await invoke<string>("load_config");
      return dashboardConfigSchema.parse(JSON.parse(resultJson));
    },
  });

  useEffect(() => {
    if (!configData || isDirty) {
      return;
    }
    const rebuild = configData.nixosRebuild;
    setFlakePath(rebuild?.flakePath ?? "");
    setHostname(rebuild?.hostname ?? "");
    setPreCommands(formatLineList(rebuild?.preCommands));
    setRebuildOptions(formatLineList(rebuild?.rebuildOptions));
    setUseSudo(rebuild?.useSudo ?? true);
    setUseNom(rebuild?.useNom ?? true);
  }, [configData, isDirty]);

  function markEdited<T>(setter: (value: T) => void) {
    return (value: T) => {
      setter(value);
      setIsDirty(true);
      if (saveMutation.isSuccess || saveMutation.isError) {
        saveMutation.reset();
      }
    };
  }

  const saveMutation = useMutation({
    mutationFn: async () => {
      const config: NixDashboardConfig = {
        systemArchitecture: configData?.systemArchitecture,
        nixosRebuild: {
          flakePath,
          hostname,
          preCommands: parseLineList(preCommands),
          rebuildOptions: parseLineList(rebuildOptions),
          useSudo,
          useNom,
        },
      };
      await invoke<string>("save_config", {
        configJson: JSON.stringify(config, null, 2),
      });
    },
    onSuccess: () => {
      setIsDirty(false);
      void queryClient.invalidateQueries({ queryKey: ["config"] });
    },
  });

  const showInitialLoading = isLoadingConfig && !loadError;

  return (
    <div className="flex min-h-0 w-full max-w-4xl flex-1 flex-col gap-6">
      <div className="flex-none rounded-lg border border-gray-200 bg-white p-6 shadow-sm dark:border-gray-800 dark:bg-gray-900">
        <Heading level={1}>Settings</Heading>
      </div>

      {showInitialLoading && (
        <div className="flex-none rounded-lg border border-gray-200 bg-white p-6 shadow-sm dark:border-gray-800 dark:bg-gray-900">
          <div className="flex items-center gap-3">
            <ProgressCircle
              aria-label="Loading settings"
              isIndeterminate
              size="S"
            />
            <Text>Loading settings...</Text>
          </div>
        </div>
      )}

      {loadError && (
        <div className="flex-none rounded-lg border border-gray-200 bg-white p-6 shadow-sm dark:border-gray-800 dark:bg-gray-900">
          <div className="flex flex-col items-start gap-3">
            <div
              role="alert"
              className="w-full rounded border border-red-200 bg-red-50 p-3 dark:border-red-800 dark:bg-red-900/20"
            >
              <Text>
                Could not load configuration: {formatInvokeError(loadError)}
              </Text>
            </div>
            <Button
              variant="secondary"
              onPress={() => void refetch()}
              isDisabled={isFetching}
            >
              Retry
            </Button>
          </div>
        </div>
      )}

      {!showInitialLoading && !loadError && (
        <div className="flex-none rounded-lg border border-gray-200 bg-white p-6 shadow-sm dark:border-gray-800 dark:bg-gray-900">
          <div className="mb-4">
            <Heading level={2}>NixOS Rebuild Configuration</Heading>
          </div>

          <div className="flex flex-col gap-4">
            <TextField
              label="Flake Path"
              value={flakePath}
              onChange={markEdited(setFlakePath)}
              placeholder="~/dev/repos/nixos-configuration"
            />

            <TextField
              label="Hostname"
              value={hostname}
              onChange={markEdited(setHostname)}
              placeholder="conao-nixos-helios"
            />

            <TextArea
              label="Pre-build Commands (one per line)"
              value={preCommands}
              onChange={markEdited(setPreCommands)}
              placeholder={"nix flake update\ngit add ."}
            />

            <TextArea
              label="Rebuild Options (one argument per line)"
              value={rebuildOptions}
              onChange={markEdited(setRebuildOptions)}
              placeholder={"--log-format\ninternal-json\n-v\n--show-trace"}
            />

            <div className="flex flex-col gap-2">
              <Checkbox isSelected={useSudo} onChange={markEdited(setUseSudo)}>
                Use sudo
              </Checkbox>
              <Checkbox isSelected={useNom} onChange={markEdited(setUseNom)}>
                Use nom for output formatting
              </Checkbox>
            </div>

            <div className="flex justify-end">
              <Button
                variant="accent"
                onPress={() => saveMutation.mutate()}
                isPending={saveMutation.isPending}
              >
                Save Configuration
              </Button>
            </div>

            {saveMutation.isSuccess && (
              <div className="rounded border border-green-200 bg-green-50 p-3 dark:border-green-800 dark:bg-green-900/20">
                <Text>Configuration saved successfully!</Text>
              </div>
            )}

            {saveMutation.isError && (
              <div
                role="alert"
                className="rounded border border-red-200 bg-red-50 p-3 dark:border-red-800 dark:bg-red-900/20"
              >
                <Text>
                  Failed to save configuration:{" "}
                  {formatInvokeError(saveMutation.error)}
                </Text>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
