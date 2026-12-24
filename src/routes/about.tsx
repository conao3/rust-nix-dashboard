import { createFileRoute } from "@tanstack/react-router";
import { Heading, Text } from "@react-spectrum/s2";

export const Route = createFileRoute("/about")({
  component: About,
});

function About() {
  return (
    <div className="flex w-full max-w-2xl flex-col gap-4 rounded-lg border border-gray-200 bg-white p-8 shadow-sm dark:border-gray-800 dark:bg-gray-900">
      <div className="text-center">
        <Heading level={1}>About</Heading>
      </div>
      <div className="text-center">
        <Text>nix-dashboard</Text>
      </div>
      <div className="text-center">
        <Text>A desktop frontend for the Nix package manager</Text>
      </div>
      <div className="mt-4">
        <Heading level={2}>Features</Heading>
      </div>
      <div className="flex flex-col gap-1">
        <Text>
          • Package Search: Search nixpkgs by system, inspect metadata and
          derivation trees, and copy install snippets
        </Text>
        <Text>
          • Profile Management: List installed profile packages, view history,
          upgrade, remove, and roll back generations
        </Text>
        <Text>
          • Store Management: Check store filesystem usage, filter GC roots by
          category, run garbage collection, and optimise the store
        </Text>
        <Text>
          • Settings and Local gRPC API: Choose the default system, manage NixOS
          rebuild configuration, and expose operations over an optional local
          gRPC service
        </Text>
      </div>
      <div className="mt-4">
        <Heading level={2}>Built With</Heading>
      </div>
      <div className="text-sm">
        <Text>
          Rust, Tauri, Tonic, React, TypeScript, TanStack Router, TanStack
          Query, React Spectrum S2, and Tailwind CSS
        </Text>
      </div>
    </div>
  );
}
