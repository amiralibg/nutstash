import type { Me, PublicConfig } from "@wisp/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { isDesktop } from "../desktop/bridge.js";
import { api } from "./api.js";
import { connection } from "./server.js";

export const useConfig = () =>
  useQuery({
    queryKey: ["config"],
    queryFn: () => api<PublicConfig>("/config"),
    staleTime: Infinity,
  });

/** The signed-in user, from the session cookie (or the desktop app's device token). */
export function useMe() {
  return useQuery({
    queryKey: ["me"],
    // The desktop app asks nothing until it is paired with a server.
    enabled: !isDesktop() || !!connection().token,
    retry: false,
    staleTime: 60_000,
    queryFn: () => api<Me>("/me"),
  });
}

export function useSignedIn() {
  const client = useQueryClient();
  return (me: Me) => client.setQueryData(["me"], me);
}
