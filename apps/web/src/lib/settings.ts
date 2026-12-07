import type { Me, SettingsInput } from "@wisp/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "./api.js";

/** Saves account settings and refreshes the signed-in user. */
export function useSaveSettings() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (patch: SettingsInput) => api<Me>("/me", { method: "PATCH", body: patch }),
    onSuccess: (me) => client.setQueryData(["me"], me),
  });
}
