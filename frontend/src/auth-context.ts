import { createContext, useContext } from "react";
import type { User } from "./types";

export interface RegistrationData {
  company_name: string;
  name: string;
  email: string;
  password: string;
}

export interface AuthContextValue {
  user: User | null;
  loading: boolean;
  sessionMessage: string | null;
  signIn(email: string, password: string): Promise<void>;
  signUp(data: RegistrationData): Promise<void>;
  signOut(): void;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used within AuthProvider.");
  return value;
}
