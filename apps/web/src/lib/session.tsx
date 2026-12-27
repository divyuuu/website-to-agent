import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { createRequest, errorText, ApiError, type Request } from "./api.js";
import { meSchema, type Me, type Role } from "./schemas.js";

const STORAGE_KEY = "w2a.key";
const RANK: Record<Role, number> = { viewer: 1, operator: 2, owner: 3 };

interface Session {
  me: Me;
  apiKey: string;
  request: Request;
  /** True when the signed-in role is at least `role`. The API enforces the same rule. */
  can: (role: Role) => boolean;
  signOut: () => void;
}

const SessionContext = createContext<Session | null>(null);

export function useSession(): Session {
  const session = useContext(SessionContext);
  if (!session) throw new Error("useSession needs a signed-in session");
  return session;
}

export interface SignInState {
  signIn: (key: string) => void;
  checking: boolean;
  error: string | null;
}

/** Holds the API key for this browser tab only (sessionStorage) and shows `signIn` until the key is valid. */
export function SessionProvider({ children, signIn }: { children: ReactNode; signIn: (state: SignInState) => ReactNode }) {
  const queryClient = useQueryClient();
  const [key, setKey] = useState(() => sessionStorage.getItem(STORAGE_KEY) ?? "");
  const [notice, setNotice] = useState<string | null>(null);

  const forget = useCallback(
    (message: string | null) => {
      sessionStorage.removeItem(STORAGE_KEY);
      setKey("");
      setNotice(message);
      queryClient.clear();
    },
    [queryClient]
  );
  const request = useMemo(
    () => createRequest(key, () => forget("That API key was not accepted. It may be mistyped or revoked.")),
    [key, forget]
  );
  const me = useQuery({ queryKey: ["me", key], queryFn: () => request(meSchema, "/me"), enabled: key !== "", staleTime: Infinity });

  const session = useMemo<Session | null>(
    () =>
      me.data
        ? {
            me: me.data,
            apiKey: key,
            request,
            can: (role) => RANK[me.data.role] >= RANK[role],
            signOut: () => forget(null),
          }
        : null,
    [me.data, key, request, forget]
  );

  if (key && session) return <SessionContext.Provider value={session}>{children}</SessionContext.Provider>;
  const failure = me.error instanceof ApiError && me.error.status === 401 ? null : me.error;
  return signIn({
    checking: key !== "" && me.isFetching,
    error: notice ?? (failure ? errorText(failure) : null),
    signIn: (next) => {
      setNotice(null);
      sessionStorage.setItem(STORAGE_KEY, next);
      if (next === key) void me.refetch();
      setKey(next);
    },
  });
}
