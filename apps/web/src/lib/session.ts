import type { Me, PublicConfig } from "@wisp/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api.js";

export const useConfig = () =>
  useQuery({
    queryKey: ["config"],
    queryFn: () => api<PublicConfig>("/config"),
    staleTime: Infinity,
  });

/** The signed-in user, from the session cookie. */
export function useMe() {
  return useQuery({
    queryKey: ["me"],
    retry: false,
    staleTime: 60_000,
    queryFn: () => api<Me>("/me"),
  });
}

export function useSignedIn() {
  const client = useQueryClient();
  return (me: Me) => client.setQueryData(["me"], me);
}
