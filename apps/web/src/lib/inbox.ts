import type { InboxResponse, ItemPatchInput, Task, TodayResponse } from "@nutstash/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api.js";

export const useInbox = () =>
  useQuery({ queryKey: ["inbox"], queryFn: () => api<InboxResponse>("/inbox") });

function useRefresh() {
  const client = useQueryClient();
  return () => {
    for (const key of ["inbox", "now", "today", "items"])
      void client.invalidateQueries({ queryKey: [key] });
  };
}

export function useCapture() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (text: string) => api<Task>("/items", { method: "POST", body: { text } }),
    onSuccess: refresh,
  });
}

export function usePatchItem() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: ({ id, patch }: { id: number; patch: ItemPatchInput }) =>
      api<Task>(`/items/${id}`, { method: "PATCH", body: patch }),
    onSuccess: refresh,
  });
}

export function useAccept() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (id: number) => api<Task>(`/items/${id}/accept`, { method: "POST" }),
    onSuccess: refresh,
  });
}

export const useToday = () =>
  useQuery({ queryKey: ["today"], queryFn: () => api<TodayResponse>("/today") });

export function useTodayAction() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (
      action:
        | { kind: "plan" }
        | { kind: "swap"; id: number }
        | { kind: "energy"; energy: "low" | "med" | "high" },
    ) =>
      action.kind === "plan"
        ? api<TodayResponse>("/today/plan", { method: "POST" })
        : action.kind === "swap"
          ? api<TodayResponse>(`/today/swap/${action.id}`, { method: "POST" })
          : api<TodayResponse>("/today/energy", { method: "PUT", body: { energy: action.energy } }),
    onSuccess: (data) => {
      client.setQueryData(["today"], data);
      void client.invalidateQueries({ queryKey: ["now"] });
    },
  });
}
