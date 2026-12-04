import type { Me, PublicConfig } from "@nutstash/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "./api.js";
import { telegram } from "./telegram.js";

export const useConfig = () =>
  useQuery({
    queryKey: ["config"],
    queryFn: () => api<PublicConfig>("/config"),
    staleTime: Infinity,
  });

/**
 * The signed-in user. Inside Telegram we sign in silently with initData
 * (validated on the server); in a browser an existing session cookie is used.
 */
export function useMe() {
  return useQuery({
    queryKey: ["me"],
    retry: false,
    staleTime: 60_000,
    queryFn: async () => {
      const tg = telegram();
      try {
        return await api<Me>("/me");
      } catch (error) {
        if (!(error instanceof ApiError) || error.status !== 401 || !tg) throw error;
        return api<Me>("/auth/mini-app", { method: "POST", body: { initData: tg.initData } });
      }
    },
  });
}

export function useSignedIn() {
  const client = useQueryClient();
  return (me: Me) => client.setQueryData(["me"], me);
}
