import type { ErrorComponentProps } from "@tanstack/react-router";
import { Button, Heading, Text } from "@react-spectrum/s2";
import { formatInvokeError } from "../lib/errors";

export function RouteError(props: ErrorComponentProps) {
  return (
    <div className="flex w-full max-w-4xl flex-col self-start rounded-lg border border-gray-200 bg-white p-6 shadow-sm dark:border-gray-800 dark:bg-gray-900">
      <div className="mb-4">
        <Heading level={1}>Something went wrong</Heading>
      </div>
      <div className="mb-4 max-h-64 overflow-auto rounded border border-red-200 bg-red-50 p-3 break-words dark:border-red-800 dark:bg-red-900/20">
        <Text>{formatInvokeError(props.error)}</Text>
      </div>
      <div>
        <Button variant="secondary" onPress={props.reset}>
          Try again
        </Button>
      </div>
    </div>
  );
}
