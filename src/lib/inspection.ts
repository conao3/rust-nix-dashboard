import type { NixGcRootsSummary, NixSearchResults } from "../types/nix.ts";

export function filterSearchResults(results: NixSearchResults, filter: string) {
  const needle = filter.trim().toLowerCase();
  return Object.entries(results)
    .filter(([key, { pname, version, description }]) =>
      [key, pname, version, description ?? ""].some((value) =>
        value.toLowerCase().includes(needle),
      ),
    )
    .sort(
      ([keyA, a], [keyB, b]) =>
        a.pname.localeCompare(b.pname) || keyA.localeCompare(keyB),
    )
    .map(([key, pkg]) => ({ ...pkg, id: key, key }));
}

export function filterGcRoots(summary: NixGcRootsSummary, filter: string) {
  const needle = filter.trim().toLowerCase();
  return Object.entries(summary.categories)
    .map(([name, category]) => {
      if (!needle) return { name, ...category };
      const items = category.items.filter((item) =>
        item.toLowerCase().includes(needle),
      );
      return { name, items, count: items.length };
    })
    .filter(({ count }) => count > 0)
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

export function externalWebUrl(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:"
      ? url.href
      : undefined;
  } catch {
    return undefined;
  }
}

export function packageAttribute(key: string): string | undefined {
  const attribute = key.replace(/^(?:legacyPackages|packages)\.[^.]+\./, "");
  return /^[a-zA-Z0-9_'-]+(?:\.[a-zA-Z0-9_'-]+)*$/.test(attribute)
    ? attribute
    : undefined;
}

export function shellArgument(value: string): string {
  return "'" + value.replace(/'/g, "'\\''") + "'";
}
