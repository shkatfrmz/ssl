import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { login as apiLogin, logout as apiLogout, me, setToken, signup as apiSignup } from "./api.js";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    me()
      .then((data) => setUser(data.user))
      .catch(() => setUser(null))
      .finally(() => setReady(true));
  }, []);

  const value = useMemo(
    () => ({
      user,
      ready,
      async signup(payload) {
        const data = await apiSignup(payload);
        setToken(data.token || "");
        setUser(data.user);
        return data.user;
      },
      async login(payload) {
        const data = await apiLogin(payload);
        setToken(data.token || "");
        setUser(data.user);
        return data.user;
      },
      async logout() {
        try {
          await apiLogout();
        } finally {
          setToken("");
          setUser(null);
        }
      },
      async refreshUser() {
        const data = await me();
        setUser(data.user);
        return data.user;
      },
    }),
    [user, ready]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}
