import type { ItemsResponse, NowResponse, SnoozeOption, Task } from "@nutstash/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api.js";

export const useNow = () =>
  useQuery({ queryKey: ["now"], queryFn: () => api<NowResponse>("/now") });

/** Every task action refreshes the views that may show the task. */
function useTaskMutation<V, R>(fn: (vars: V) => Promise<R>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (data) => {
      if (data && typeof data === "object" && "reasons" in data) client.setQueryData(["now"], data);
      void client.invalidateQueries({ queryKey: ["now"] });
      void client.invalidateQueries({ queryKey: ["today"] });
      void client.invalidateQueries({ queryKey: ["inbox"] });
      void client.invalidateQueries({ queryKey: ["items"] });
    },
  });
}

export const useDone = () =>
  useTaskMutation((id: number) =>
    api<{ task: Task; parentDone: boolean }>(`/items/${id}/done`, { method: "POST" }),
  );
export const useSkip = () =>
  useTaskMutation((id: number) => api<NowResponse>(`/items/${id}/skip`, { method: "POST" }));
export const useDrop = () =>
  useTaskMutation((id: number) => api<NowResponse>(`/items/${id}/drop`, { method: "POST" }));
export const useSnooze = () =>
  useTaskMutation(({ id, option }: { id: number; option: SnoozeOption }) =>
    api<NowResponse & { snoozedUntil: string }>(`/items/${id}/snooze`, {
      method: "POST",
      body: { option },
    }),
  );
export const useEnergy = () =>
  useTaskMutation((energy: "low" | "med" | "high") =>
    api<NowResponse>("/now/energy", { method: "PUT", body: { energy } }),
  );
export const useSplit = () =>
  useTaskMutation(({ id, steps }: { id: number; steps: string[] }) =>
    api<{ first: Task | null }>(`/items/${id}/split`, { method: "POST", body: { steps } }),
  );
export const useFirstStep = () =>
  useTaskMutation(({ id, firstStep }: { id: number; firstStep: string }) =>
    api<Task>(`/items/${id}/first-step`, { method: "PUT", body: { firstStep } }),
  );
export const suggestSteps = (id: number) =>
  api<{ steps: string[] }>(`/items/${id}/split/suggest`, { method: "POST" });

export const useReopen = () =>
  useTaskMutation((id: number) => api<Task>(`/items/${id}/reopen`, { method: "POST" }));
export const useDelete = () =>
  useTaskMutation((id: number) => api<{ ok: true }>(`/items/${id}`, { method: "DELETE" }));

export type ItemsView = "open" | "done";
export const useItems = (view: ItemsView) =>
  useQuery({
    queryKey: ["items", view],
    queryFn: () => api<ItemsResponse>(view === "done" ? "/items?view=done" : "/items"),
  });
