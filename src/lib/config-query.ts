import { queryOptions } from "@tanstack/react-query";
import { dashboardConfigSchema } from "../types/config";
import { invoke } from "./tauri";

export const configQueryOptions = queryOptions({
  queryKey: ["config"],
  queryFn: async () => {
    const resultJson = await invoke<string>("load_config");
    return dashboardConfigSchema.parse(JSON.parse(resultJson));
  },
});
