import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  api,
  AUTH_EXPIRED_EVENT,
  clearAccessToken,
  getAccessToken,
  setAccessToken,
} from "./api";
import {
  AuthContext,
  type RegistrationData,
} from "./auth-context";
import type { User } from "./types";

interface LoginResponse {
  access_token: string;
  token_type: "bearer";
}

function userIdFromToken(token: string): number {
  const payload = token.split(".")[1];
  if (!payload) throw new Error("The access token is invalid.");
  const base64 = payload.replace(/-/g, "+").replace(/_/g, "/");
  const decoded = JSON.parse(
    window.atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "=")),
  ) as { sub?: unknown };
  const userId = Number(decoded.sub);
  if (!Number.isInteger(userId) || userId < 1) {
    throw new Error("The access token does not identify a user.");
  }
  return userId;
}

async function loadCurrentUser(token: string): Promise<User> {
  const userId = userIdFromToken(token);
  const members = await api.get<User[]>("/users/members");
  const user = members.find((member) => member.id === userId);
  if (!user) throw new Error("The signed-in user could not be found.");
  return user;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(() => Boolean(getAccessToken()));
  const [sessionMessage, setSessionMessage] = useState<string | null>(null);

  const signOut = useCallback(() => {
    clearAccessToken();
    setUser(null);
    setSessionMessage(null);
  }, []);

  useEffect(() => {
    let active = true;
    const token = getAccessToken();
    if (token) {
      void loadCurrentUser(token)
        .then((currentUser) => {
          if (active) setUser(currentUser);
        })
        .catch((error: unknown) => {
          clearAccessToken();
          if (active) {
            setSessionMessage(
              error instanceof Error
                ? error.message
                : "Your session could not be restored. Please sign in.",
            );
          }
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }

    const handleExpired = () => {
      setUser(null);
      setLoading(false);
      setSessionMessage("Your session expired. Please sign in again.");
    };
    window.addEventListener(AUTH_EXPIRED_EVENT, handleExpired);
    return () => {
      active = false;
      window.removeEventListener(AUTH_EXPIRED_EVENT, handleExpired);
    };
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    const result = await api.post<LoginResponse>("/users/login", {
      email,
      password,
    });
    setAccessToken(result.access_token);
    try {
      const currentUser = await loadCurrentUser(result.access_token);
      setUser(currentUser);
      setSessionMessage(null);
    } catch (error) {
      clearAccessToken();
      throw error;
    }
  }, []);

  const signUp = useCallback(
    async (data: RegistrationData) => {
      await api.post<User>("/users/register", data);
      await signIn(data.email, data.password);
    },
    [signIn],
  );

  const value = useMemo(
    () => ({ user, loading, sessionMessage, signIn, signUp, signOut }),
    [user, loading, sessionMessage, signIn, signUp, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
