import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { revalidateLogic, useForm } from "@tanstack/react-form";
import { ListBox, ListBoxItem } from "react-aria-components";
import { invoke } from "../lib/tauri";
import {
  buildDependencyTreeModel,
  filterSearchResults,
  filterSearchRows,
  formatInvokeError,
  nixAttributePath,
  packageAttribute,
  parsePackageDetail,
  shellArgument,
  validSystem,
} from "../lib/inspection";
import { configQueryOptions } from "../lib/config-query";
import {
  DEFAULT_INSTALL_TAB,
  packageSearchParams,
  type InstallTab,
} from "../lib/search-params";
import { defaultSearchSystem, systemOptions } from "../lib/systems";
import { useUrlText } from "../lib/use-url-text";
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
  type NixSearchResults,
} from "../types/nix";

export const Route = createFileRoute("/")({
  validateSearch: packageSearchParams,
  component: Index,
});

const searchForm = z.object({
  query: z.string().trim().min(1, "Enter a search pattern.").max(1024),
  // Undefined until the user picks one, so that the default can load later.
  system: z.string().refine(validSystem).optional(),
});

type SearchForm = z.infer<typeof searchForm>;

type SearchParams = { query: string; system: string };

type SearchFormProps = {
  query: string;
  system: string | undefined;
  defaultSystem: string;
  onSearch: (params: SearchParams) => void;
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
  tab: InstallTab;
  onTabChange: (tab: InstallTab) => void;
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

function NotAvailable() {
  return (
    <div className="text-sm italic text-gray-400 dark:text-gray-600">
      <Text>Not available</Text>
    </div>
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
            <div className="text-sm text-gray-600 dark:text-gray-400">
              <Text>Loading additional details...</Text>
            </div>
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
                <NotAvailable />
              )}
            </div>
            <div>
              <div className="text-sm font-semibold mb-1">Long Description</div>
              {detail?.longDescription ? (
                <Text>{detail.longDescription}</Text>
              ) : (
                <NotAvailable />
              )}
            </div>
            <div>
              <div className="text-sm font-semibold mb-1">Main Program</div>
              {detail?.mainProgram ? (
                <code className="rounded bg-gray-100 px-2 py-1 text-sm dark:bg-gray-800">
                  {detail.mainProgram}
                </code>
              ) : (
                <NotAvailable />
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
                <NotAvailable />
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
                <NotAvailable />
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
                <NotAvailable />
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
                <NotAvailable />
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
                  <div className="text-sm text-gray-600 dark:text-gray-400">
                    <Text>Loading dependencies...</Text>
                  </div>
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
                <NotAvailable />
              )}
            </div>
            {commands && (
              <div>
                <div className="text-sm font-semibold mb-2">
                  Install Commands
                </div>
                <Tabs
                  aria-label="Install methods"
                  selectedKey={props.tab}
                  onSelectionChange={(key) =>
                    props.onTabChange(key as InstallTab)
                  }
                >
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
  const defaultValues: SearchForm = {
    query: props.query,
    system: props.system,
  };
  const form = useForm({
    defaultValues,
    validationLogic: revalidateLogic(),
    validators: {
      onDynamic: searchForm,
    },
    onSubmit: async ({ value }) => {
      props.onSearch({
        query: value.query.trim(),
        system: value.system ?? props.defaultSystem,
      });
    },
  });

  // Back and forward navigation changes the search without a submission.
  useEffect(() => {
    const options = { dontUpdateMeta: true, dontValidate: true };
    form.setFieldValue("query", props.query, options);
    form.setFieldValue("system", props.system, options);
  }, [form, props.query, props.system]);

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
                value={field.state.value ?? props.defaultSystem}
                onChange={(key) => {
                  if (key !== null) field.handleChange(String(key));
                }}
              >
                {systemOptions(
                  props.defaultSystem,
                  field.state.value ?? props.defaultSystem,
                ).map((system) => (
                  <PickerItem key={system} id={system}>
                    {system}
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

type SearchResultsProps = {
  results: NixSearchResults;
};

function SearchResults(props: SearchResultsProps) {
  const {
    filter = "",
    selected,
    tab = DEFAULT_INSTALL_TAB,
  } = Route.useSearch();
  const navigate = Route.useNavigate();
  const [filterText, setFilterText] = useUrlText(filter, (value) =>
    updateView({ filter: value || undefined }),
  );

  function updateView(view: {
    filter?: string;
    selected?: string;
    tab?: InstallTab;
  }) {
    void navigate({
      search: (previous) => ({ ...previous, ...view }),
      replace: true,
    });
  }

  // Sorting dominates, so it runs once per search instead of on every edit.
  const rows = useMemo(
    () => filterSearchResults(props.results, ""),
    [props.results],
  );
  const items = useMemo(
    () => filterSearchRows(rows, filterText),
    [rows, filterText],
  );
  const selectedItem = items.find((item) => item.id === selected);

  return (
    <div className="flex min-h-0 flex-1 gap-6">
      <PackageList
        items={items}
        total={Object.keys(props.results).length}
        filter={filterText}
        onFilterChange={setFilterText}
        selectedKey={selectedItem?.id}
        onSelectionChange={(key) => updateView({ selected: key })}
      />
      {selectedItem && (
        <PackageDetail
          packageKey={selectedItem.key}
          pname={selectedItem.pname}
          version={selectedItem.version}
          description={selectedItem.description}
          tab={tab}
          onTabChange={(key) => updateView({ tab: key })}
          onClose={() => updateView({ selected: undefined })}
        />
      )}
    </div>
  );
}

function Index() {
  const { search: query = "", system: urlSystem } = Route.useSearch();
  const navigate = Route.useNavigate();
  const config = useQuery(configQueryOptions);
  const defaultSystem = defaultSearchSystem(config.data?.systemArchitecture);
  const system = urlSystem ?? defaultSystem;
  // A link without a system waits for the configured default.
  const systemKnown = urlSystem !== undefined || !config.isPending;

  const {
    data: results,
    error,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: ["nix-search", query, system],
    queryFn: async () => {
      const resultJson = await invoke<string>("nix_search", { query, system });
      return searchResultsSchema.parse(JSON.parse(resultJson));
    },
    enabled: query.trim().length > 0 && systemKnown,
  });

  function startSearch(params: SearchParams) {
    void navigate({
      search: { search: params.query, system: params.system },
    });
    if (params.query === query && params.system === system) {
      void refetch();
    }
  }

  return (
    <div className="flex min-h-0 w-full max-w-4xl flex-1 flex-col gap-6">
      <SearchForm
        query={query}
        system={urlSystem}
        defaultSystem={defaultSystem}
        onSearch={startSearch}
        isFetching={isFetching}
      />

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
        <SearchResults key={`${system} ${query}`} results={results} />
      )}
    </div>
  );
}
