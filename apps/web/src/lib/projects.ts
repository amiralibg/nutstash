import type { Me, ProjectsResponse, SettingsInput } from "@nutstash/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api.js";

export const useProjects = () =>
  useQuery({ queryKey: ["projects"], queryFn: () => api<ProjectsResponse>("/projects") });

/** Project and area edits all answer with the full list, so the cache is just replaced. */
export function useProjectsMutation<V>(request: (vars: V) => Promise<ProjectsResponse>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: request,
    onSuccess: (data) => {
      client.setQueryData(["projects"], data);
      void client.invalidateQueries({ queryKey: ["inbox"] });
    },
  });
}

export function useSaveSettings() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (patch: SettingsInput) => api<Me>("/me", { method: "PATCH", body: patch }),
    onSuccess: (me) => {
      client.setQueryData(["me"], me);
      for (const key of ["now", "today"]) void client.invalidateQueries({ queryKey: [key] });
    },
  });
}
