import * as z from "zod";

export const nixosRebuildConfigSchema = z.object({
  flakePath: z.string().default(""),
  hostname: z.string().default(""),
  preCommands: z.array(z.string()).default([]),
  rebuildOptions: z.array(z.string()).default([]),
  useSudo: z.boolean().default(false),
  useNom: z.boolean().default(false),
});

export const dashboardConfigSchema = z.object({
  systemArchitecture: z.string().optional(),
  nixosRebuild: nixosRebuildConfigSchema.optional(),
});

export type NixosRebuildConfig = z.infer<typeof nixosRebuildConfigSchema>;
export type NixDashboardConfig = z.infer<typeof dashboardConfigSchema>;
