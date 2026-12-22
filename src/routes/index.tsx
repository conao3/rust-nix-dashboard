import { createFileRoute } from "@tanstack/react-router";
import { useState, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { revalidateLogic, useForm } from "@tanstack/react-form";
import { ListBox, ListBoxItem } from "react-aria-components";
import { invoke } from "../lib/tauri";
import {
  buildDependencyTreeModel,
  filterSearchResults,
  formatInvokeError,
  nixAttributePath,
  packageAttribute,
  parsePackageDetail,
  shellArgument,
} from "../lib/inspection";
import {
  ActionButton,
  Button,
  Heading,
  TextField,
  Text,
  ProgressCircle,
  Tabs,
  TabList,
  Tab,
  TabPanel,
  TooltipTrigger,
  Tooltip,
  TreeView,
  TreeViewItem,
  TreeViewItemContent,
  Picker,
  PickerItem,
  Accordion,
  AccordionItem,
  AccordionItemTitle,
  AccordionItemPanel,
} from "@react-spectrum/s2";
import Copy from "@react-spectrum/s2/icons/Copy";
import Checkmark from "@react-spectrum/s2/icons/Checkmark";
import { clsx } from "clsx";
import * as z from "zod";
import {
  derivationsSchema,
  searchResultsSchema,
  type NixParsedDerivations,
} from "../types/nix";

export const Route = createFileRoute("/")({
  component: Index,
});

const SYSTEMS = [
  { value: "x86_64-linux", label: "x86_64-linux" },
  { value: "aarch64-linux", label: "aarch64-linux" },
  { value: "x86_64-darwin", label: "x86_64-darwin" },
  { value: "aarch64-darwin", label: "aarch64-darwin" },
] as const;

const searchForm = z.object({
  query: z.string().trim().min(1, "Enter a search pattern.").max(1024),
  system: z.enum([
    "x86_64-linux",
    "aarch64-linux",
    "x86_64-darwin",
    "aarch64-darwin",
  ]),
});

type SearchForm = z.infer<typeof searchForm>;

function getStoredSystem(): SearchForm["system"] {
  if (typeof window === "undefined") return "x86_64-linux";
  try {
    const stored = localStorage.getItem("nix-search-system");
    const system = SYSTEMS.find((entry) => entry.value === stored);
    if (system) return system.value;
  } catch {
    // Storage may be disabled. Use the default system.
  }
  return "x86_64-linux";
}

const searchFormDefaultValue: SearchForm = {
  query: "",
  system: getStoredSystem(),
};

type SearchFormProps = {
  onSearch: (params: { query: string; system: string }) => void;
  isFetching: boolean;
};

type PackageListProps = {
  items: Array<{
    id: string;
    key: string;
    pname: string;
    version: string;
    description?: string;
  }>;
  total: number;
  filter: string;
  onFilterChange: (filter: string) => void;
  selectedKey: string | undefined;
  onSelectionChange: (key: string | undefined) => void;
};

function PackageList(props: PackageListProps) {
  return (
    <div className="flex min-h-0 flex-1 flex-col rounded-lg border border-gray-200 bg-white p-6 shadow-sm dark:border-gray-800 dark:bg-gray-900">
      <div className="mb-4 flex flex-none flex-col gap-2">
        <Heading level={2}>Results</Heading>
        {props.total > 0 && (
          <TextField
            label="Filter results"
            description="Match a name, attribute, version or description."
            value={props.filter}
            onChange={props.onFilterChange}
          />
        )}
        <span role="status">
          {props.items.length} of {props.total} packages
        </span>
      </div>
      {props.items.length === 0 ? (
        <div className="rounded border border-gray-200 bg-gray-50 p-6 text-center dark:border-gray-700 dark:bg-gray-800/50">
          <Text>
            {props.total
              ? "No packages match this filter."
              : "No packages found. Try a different search term."}
          </Text>
        </div>
      ) : (
        <ListBox
          aria-label="Search results"
          items={props.items}
          selectionMode="single"
          selectedKeys={props.selectedKey ? [props.selectedKey] : []}
          onSelectionChange={(keys) => {
            const key = Array.from(keys)[0];
            props.onSelectionChange(
              key === undefined ? undefined : String(key),
            );
          }}
          className="flex-1 min-h-0 overflow-auto"
        >
          {(item) => (
            <ListBoxItem
              textValue={`${item.pname} ${item.version}`}
              className="cursor-pointer rounded rac-selected:bg-blue-100 rac-selected:dark:bg-blue-900 rac-hovered:bg-gray-100 rac-hovered:dark:bg-gray-800"
            >
              <div className="flex flex-col gap-1 p-3">
                <div className="font-semibold">
                  {item.pname} {item.version}
                </div>
                <div className="text-sm text-gray-600 dark:text-gray-400">
                  {item.description || item.key}
                </div>
              </div>
            </ListBoxItem>
          )}
        </ListBox>
      )}
    </div>
  );
}

type PackageDetailProps = {
  packageKey: string;
  pname: string;
  version: string;
  description?: string;
  onClose: () => void;
};

type CopyButtonProps = {
  command: string;
};

function CopyButton(props: CopyButtonProps) {
  const [copied, setCopied] = useState(false);

  async function copyToClipboard() {
    try {
      await navigator.clipboard.writeText(props.command);
      setCopied(true);
      setTimeout(() => {
        setCopied(false);
      }, 2000);
    } catch (err) {
      console.error("Failed to copy:", err);
    }
  }

  return (
    <TooltipTrigger>
      <ActionButton aria-label="Copy" onPress={copyToClipboard}>
        <div className="relative inline-flex h-5 w-5 items-center justify-center">
          <div
            className={clsx("absolute transition-all duration-200", {
              "scale-0 opacity-0": copied,
              "scale-100 opacity-100": !copied,
            })}
          >
            <Copy />
          </div>
          <div
            className={clsx("absolute transition-all duration-200", {
              "scale-100 opacity-100": copied,
              "scale-0 opacity-0": !copied,
            })}
          >
            <Checkmark />
          </div>
        </div>
      </ActionButton>
      <Tooltip>Copy</Tooltip>
    </TooltipTrigger>
  );
}

function PackageDetail(props: PackageDetailProps) {
  const {
    data: detail,
    isFetching,
    error: detailError,
  } = useQuery({
    queryKey: ["nix-package-detail", props.packageKey],
    queryFn: async () => {
      const resultJson = await invoke<string>("nix_package_detail", {
        packageKey: props.packageKey,
      });
      return parsePackageDetail(JSON.parse(resultJson));
    },
  });

  const {
    data: dependencies,
    isFetching: isFetchingDeps,
    error: dependenciesError,
  } = useQuery({
    queryKey: ["nix-package-dependencies", props.packageKey],
    queryFn: async () => {
      const resultJson = await invoke<string>("nix_package_dependencies", {
        packageKey: props.packageKey,
      });
      return derivationsSchema.parse(JSON.parse(resultJson));
    },
  });

  const packageName = packageAttribute(props.packageKey);
  const homepages = detail?.homepages ?? [];
  const changelogs = detail?.changelogs ?? [];
  const licenses = detail?.licenses ?? [];
  const platforms = detail?.platforms ?? [];
  const commands = packageName
    ? {
        profile: `nix profile install ${shellArgument(`nixpkgs#${packageName}`)}`,
        nixos: `environment.systemPackages = [ pkgs.${nixAttributePath(packageName)} ];`,
        shell: `nix-shell -p ${shellArgument(packageName)}`,
        env: `nix-env -iA ${shellArgument(`nixpkgs.${packageName}`)}`,
      }
    : undefined;

  function buildDependencyTree(drvResult: NixParsedDerivations) {
    const tree = buildDependencyTreeModel(drvResult, props.pname);
    if (!tree) return null;

    return (
      <TreeViewItem key={tree.drvPath} id={tree.drvPath} textValue={tree.name}>
        <TreeViewItemContent>
          <Text>
            <span className="flex flex-col">
              <span className="font-semibold">{tree.name}</span>
              <span className="text-xs text-gray-600 dark:text-gray-400">
                {tree.system}
              </span>
            </span>
          </Text>
        </TreeViewItemContent>
        {tree.inputs.map((input) => (
          <TreeViewItem key={input.id} id={input.id} textValue={input.name}>
            <TreeViewItemContent>{input.name}</TreeViewItemContent>
          </TreeViewItem>
        ))}
      </TreeViewItem>
    );
  }

  return (
    <div className="w-96 flex-none rounded-lg border border-gray-200 bg-white p-6 shadow-sm dark:border-gray-800 dark:bg-gray-900 overflow-auto">
      <div className="mb-4 flex items-center justify-between">
        <Heading level={2}>Details</Heading>
        <Button
          variant="secondary"
          onPress={props.onClose}
          aria-label="Close details"
        >
          ✕
        </Button>
      </div>
      <div className="flex flex-col gap-4">
        <div>
          <div className="text-lg font-semibold">
            {props.pname} {props.version}
          </div>
          <div className="text-sm text-gray-600 dark:text-gray-400 font-mono">
            {props.packageKey}
          </div>
        </div>
        {isFetching && (
          <div className="flex items-center gap-3">
            <ProgressCircle
              aria-label="Loading details"
              isIndeterminate
              size="S"
            />
            <Text UNSAFE_className="text-sm text-gray-600 dark:text-gray-400">
              Loading additional details...
            </Text>
          </div>
        )}
        {detailError && (
          <p role="alert">
            Could not load package metadata: {formatInvokeError(detailError)}
          </p>
        )}
        {!isFetching && (
          <div className="flex flex-col gap-4">
            {detail &&
              (detail.broken ||
                detail.insecure ||
                detail.unfree ||
                detail.unsupported) && (
                <div className="flex flex-wrap gap-2">
                  {detail.broken && (
                    <span className="rounded bg-red-200 px-2 py-1 text-xs font-semibold text-red-900 dark:bg-red-900 dark:text-red-100">
                      Broken
                    </span>
                  )}
                  {detail.insecure && (
                    <span className="rounded bg-orange-200 px-2 py-1 text-xs font-semibold text-orange-900 dark:bg-orange-900 dark:text-orange-100">
                      Insecure
                    </span>
                  )}
                  {detail.unfree && (
                    <span className="rounded bg-yellow-200 px-2 py-1 text-xs font-semibold text-yellow-900 dark:bg-yellow-900 dark:text-yellow-100">
                      Unfree
                    </span>
                  )}
                  {detail.unsupported && (
                    <span className="rounded bg-gray-300 px-2 py-1 text-xs font-semibold text-gray-900 dark:bg-gray-700 dark:text-gray-100">
                      Unsupported
                    </span>
                  )}
                </div>
              )}
            <div>
              <div className="text-sm font-semibold mb-1">Description</div>
              {detail?.description || props.description ? (
                <Text>{detail?.description || props.description}</Text>
              ) : (
                <Text UNSAFE_className="text-sm italic text-gray-400 dark:text-gray-600">
                  Not available
                </Text>
              )}
            </div>
            <div>
              <div className="text-sm font-semibold mb-1">Long Description</div>
              {detail?.longDescription ? (
                <Text>{detail.longDescription}</Text>
              ) : (
                <Text UNSAFE_className="text-sm italic text-gray-400 dark:text-gray-600">
                  Not available
                </Text>
              )}
            </div>
            <div>
              <div className="text-sm font-semibold mb-1">Main Program</div>
              {detail?.mainProgram ? (
                <code className="rounded bg-gray-100 px-2 py-1 text-sm dark:bg-gray-800">
                  {detail.mainProgram}
                </code>
              ) : (
                <Text UNSAFE_className="text-sm italic text-gray-400 dark:text-gray-600">
                  Not available
                </Text>
              )}
            </div>
            <div>
              <div className="text-sm font-semibold mb-1">Homepage</div>
              {homepages.length > 0 ? (
                <div className="flex flex-col gap-1">
                  {homepages.map((homepage) => (
                    <a
                      key={homepage}
                      href={homepage}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="break-all text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      {homepage}
                    </a>
                  ))}
                </div>
              ) : (
                <Text UNSAFE_className="text-sm italic text-gray-400 dark:text-gray-600">
                  Not available
                </Text>
              )}
            </div>
            <div>
              <div className="text-sm font-semibold mb-1">Changelog</div>
              {changelogs.length > 0 ? (
                <div className="flex flex-col gap-1">
                  {changelogs.map((changelog) => (
                    <a
                      key={changelog}
                      href={changelog}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="break-all text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      {changelog}
                    </a>
                  ))}
                </div>
              ) : (
                <Text UNSAFE_className="text-sm italic text-gray-400 dark:text-gray-600">
                  Not available
                </Text>
              )}
            </div>
            <div>
              <div className="text-sm font-semibold mb-1">License</div>
              {licenses.length > 0 ? (
                <div className="flex flex-col gap-2">
                  {licenses.map((license, idx) => (
                    <div
                      key={`${license.spdxId ?? license.label}-${idx}`}
                      className="flex flex-col gap-1"
                    >
                      <Text>{license.label}</Text>
                      {license.spdxId && (
                        <div className="text-sm text-gray-600 dark:text-gray-400">
                          SPDX: {license.spdxId}
                        </div>
                      )}
                      {license.free !== undefined && (
                        <div className="flex items-center gap-2 text-sm">
                          {license.free ? (
                            <span className="rounded bg-green-200 px-2 py-1 text-xs dark:bg-green-700">
                              Free Software
                            </span>
                          ) : (
                            <span className="rounded bg-orange-200 px-2 py-1 text-xs dark:bg-orange-700">
                              Non-Free
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <Text UNSAFE_className="text-sm italic text-gray-400 dark:text-gray-600">
                  Not available
                </Text>
              )}
            </div>
            <div>
              <div className="text-sm font-semibold mb-1">Platforms</div>
              {platforms.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {platforms.map((platform) => (
                    <span
                      key={platform}
                      className="rounded bg-gray-200 px-2 py-1 text-xs dark:bg-gray-700"
                    >
                      {platform}
                    </span>
                  ))}
                </div>
              ) : (
                <Text UNSAFE_className="text-sm italic text-gray-400 dark:text-gray-600">
                  Not available
                </Text>
              )}
            </div>
            <div>
              <div className="text-sm font-semibold mb-1">
                Build Dependencies
              </div>
              {isFetchingDeps ? (
                <div className="flex items-center gap-2">
                  <ProgressCircle
                    aria-label="Loading dependencies"
                    isIndeterminate
                    size="S"
                  />
                  <Text UNSAFE_className="text-sm text-gray-600 dark:text-gray-400">
                    Loading dependencies...
                  </Text>
                </div>
              ) : dependenciesError ? (
                <p role="alert">
                  Could not load build dependencies:{" "}
                  {formatInvokeError(dependenciesError)}
                </p>
              ) : dependencies &&
                Object.keys(dependencies.derivations).length > 0 ? (
                <Accordion>
                  <AccordionItem id="tree-view">
                    <AccordionItemTitle>Tree View</AccordionItemTitle>
                    <AccordionItemPanel>
                      <div className="max-h-64 overflow-auto rounded border border-gray-200 p-2 dark:border-gray-700">
                        <TreeView aria-label="Package dependencies">
                          {buildDependencyTree(dependencies)}
                        </TreeView>
                      </div>
                    </AccordionItemPanel>
                  </AccordionItem>
                  <AccordionItem id="raw-json">
                    <AccordionItemTitle>Raw JSON</AccordionItemTitle>
                    <AccordionItemPanel>
                      <div className="max-h-64 overflow-auto rounded border border-gray-200 bg-gray-50 p-3 dark:border-gray-700 dark:bg-gray-800">
                        <pre className="whitespace-pre-wrap text-xs font-mono">
                          {JSON.stringify(dependencies, null, 2)}
                        </pre>
                      </div>
                    </AccordionItemPanel>
                  </AccordionItem>
                </Accordion>
              ) : (
                <Text UNSAFE_className="text-sm italic text-gray-400 dark:text-gray-600">
                  Not available
                </Text>
              )}
            </div>
            {commands && (
              <div>
                <div className="text-sm font-semibold mb-2">
                  Install Commands
                </div>
                <Tabs defaultSelectedKey="profile" aria-label="Install methods">
                  <TabList>
                    <Tab id="profile">nix profile</Tab>
                    <Tab id="nixos">NixOS Config</Tab>
                    <Tab id="shell">nix-shell</Tab>
                    <Tab id="env">nix-env</Tab>
                  </TabList>
                  <TabPanel id="profile">
                    <div className="flex items-center gap-2 pt-3">
                      <code className="flex-1 rounded bg-gray-100 px-3 py-2 text-sm dark:bg-gray-800">
                        {commands.profile}
                      </code>
                      <CopyButton command={commands.profile} />
                    </div>
                  </TabPanel>
                  <TabPanel id="nixos">
                    <div className="flex items-center gap-2 pt-3">
                      <code className="flex-1 rounded bg-gray-100 px-3 py-2 text-sm dark:bg-gray-800">
                        {commands.nixos}
                      </code>
                      <CopyButton command={commands.nixos} />
                    </div>
                  </TabPanel>
                  <TabPanel id="shell">
                    <div className="flex items-center gap-2 pt-3">
                      <code className="flex-1 rounded bg-gray-100 px-3 py-2 text-sm dark:bg-gray-800">
                        {commands.shell}
                      </code>
                      <CopyButton command={commands.shell} />
                    </div>
                  </TabPanel>
                  <TabPanel id="env">
                    <div className="flex items-center gap-2 pt-3">
                      <code className="flex-1 rounded bg-gray-100 px-3 py-2 text-sm dark:bg-gray-800">
                        {commands.env}
                      </code>
                      <CopyButton command={commands.env} />
                    </div>
                  </TabPanel>
                </Tabs>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function SearchForm(props: SearchFormProps) {
  const form = useForm({
    defaultValues: searchFormDefaultValue,
    validationLogic: revalidateLogic(),
    validators: {
      onDynamic: searchForm,
    },
    onSubmit: async ({ value }) => {
      props.onSearch({ query: value.query.trim(), system: value.system });
      try {
        localStorage.setItem("nix-search-system", value.system);
      } catch {
        // Storage may be disabled. It should not stop a search.
      }
    },
  });

  return (
    <div className="flex-none rounded-lg border border-gray-200 bg-white p-6 shadow-sm dark:border-gray-800 dark:bg-gray-900">
      <div className="mb-4">
        <Heading level={1}>Nix Package Search</Heading>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          form.handleSubmit();
        }}
        className="flex gap-2 items-start"
      >
        <form.Field
          name="query"
          validators={{
            onDynamic: searchForm.shape.query,
          }}
        >
          {(field) => (
            <div className="flex flex-1 flex-col justify-end">
              <TextField
                aria-label="Search packages"
                placeholder="Search nixpkgs..."
                label="Search packages"
                value={field.state.value}
                onChange={field.handleChange}
                isInvalid={!field.state.meta.isValid}
                errorMessage={field.state.meta.errors
                  .map((e) => e?.message)
                  .join(", ")}
              />
            </div>
          )}
        </form.Field>
        <form.Field
          name="system"
          validators={{
            onDynamic: searchForm.shape.system,
          }}
        >
          {(field) => (
            <div className="flex flex-col justify-end">
              <Picker
                label="System"
                value={field.state.value}
                onChange={(key) => {
                  if (key !== null) {
                    field.handleChange(String(key) as SearchForm["system"]);
                  }
                }}
              >
                {SYSTEMS.map((sys) => (
                  <PickerItem key={sys.value} id={sys.value}>
                    {sys.label}
                  </PickerItem>
                ))}
              </Picker>
            </div>
          )}
        </form.Field>
        <form.Subscribe
          selector={(state) => [state.canSubmit, state.isSubmitting]}
        >
          {([canSubmit, isSubmitting]) => (
            <Button
              type="submit"
              variant="accent"
              isDisabled={!canSubmit}
              isPending={props.isFetching || isSubmitting}
            >
              Search
            </Button>
          )}
        </form.Subscribe>
      </form>
    </div>
  );
}

function Index() {
  const [searchParams, setSearchParams] = useState<{
    query: string;
    system: string;
  } | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | undefined>();
  const [filter, setFilter] = useState("");

  const {
    data: results,
    error,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: ["nix-search", searchParams?.query, searchParams?.system],
    queryFn: async () => {
      if (!searchParams) return {};
      const resultJson = await invoke<string>("nix_search", {
        query: searchParams.query,
        system: searchParams.system,
      });
      return searchResultsSchema.parse(JSON.parse(resultJson));
    },
    enabled: !!searchParams && searchParams.query.trim().length > 0,
  });

  const items = useMemo(
    () => filterSearchResults(results ?? {}, filter),
    [results, filter],
  );

  function startSearch(params: NonNullable<typeof searchParams>) {
    setSelectedKey(undefined);
    setFilter("");
    if (
      searchParams?.query === params.query &&
      searchParams.system === params.system
    ) {
      void refetch();
    } else {
      setSearchParams(params);
    }
  }

  const selectedItem = useMemo(
    () => items.find((item) => item.id === selectedKey) || null,
    [items, selectedKey],
  );

  return (
    <div className="flex min-h-0 w-full max-w-4xl flex-1 flex-col gap-6">
      <SearchForm onSearch={startSearch} isFetching={isFetching} />

      {isFetching && (
        <div className="flex-none rounded-lg border border-gray-200 bg-white p-6 shadow-sm dark:border-gray-800 dark:bg-gray-900">
          <div className="flex items-center gap-3 rounded border border-blue-200 bg-blue-50 p-4 dark:border-blue-800 dark:bg-blue-900/20">
            <ProgressCircle aria-label="Searching" isIndeterminate size="S" />
            <div className="flex flex-col gap-1">
              <Text>Searching nixpkgs...</Text>
              <Text>This may take 10-30 seconds.</Text>
            </div>
          </div>
        </div>
      )}

      {error && (
        <div className="flex-none rounded-lg border border-gray-200 bg-white p-6 shadow-sm dark:border-gray-800 dark:bg-gray-900">
          <div
            role="alert"
            className="rounded border border-red-200 bg-red-50 p-3 dark:border-red-800 dark:bg-red-900/20"
          >
            <Text>{formatInvokeError(error)}</Text>
          </div>
        </div>
      )}

      {!isFetching && !results && !error && (
        <div className="flex-none rounded-lg border border-gray-200 bg-white p-6 shadow-sm dark:border-gray-800 dark:bg-gray-900">
          <div className="rounded border border-gray-200 bg-gray-50 p-4 dark:border-gray-700 dark:bg-gray-800/50">
            <div className="mb-2 font-semibold">Search Tips:</div>
            <div className="flex flex-col gap-1 text-sm text-gray-600 dark:text-gray-400">
              <Text>• First search may take 10-30 seconds</Text>
              <Text>• Try: "hello", "git", "python3", "vim"</Text>
              <Text>
                • Uses regex: "^python" for packages starting with python
              </Text>
            </div>
          </div>
        </div>
      )}

      {results && !isFetching && (
        <div className="flex min-h-0 flex-1 gap-6">
          <PackageList
            items={items}
            total={Object.keys(results).length}
            filter={filter}
            onFilterChange={setFilter}
            selectedKey={selectedItem?.id}
            onSelectionChange={setSelectedKey}
          />
          {selectedItem && (
            <PackageDetail
              packageKey={selectedItem.key}
              pname={selectedItem.pname}
              version={selectedItem.version}
              description={selectedItem.description}
              onClose={() => setSelectedKey(undefined)}
            />
          )}
        </div>
      )}
    </div>
  );
}
