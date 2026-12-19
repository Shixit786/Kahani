import { createContext, useContext, useEffect, useState, useCallback, type ReactNode } from 'react'
import {
  type AuthUser,
  getStoredToken,
  getStoredUser,
  setStoredAuth,
  clearStoredAuth,
  loginUser,
  registerUser,
  getMe,
} from '../lib/api'

interface AuthContextValue {
  user: AuthUser | null
  token: string | null
  loading: boolean
  login: (email: string, password: string) => Promise<AuthUser>
  register: (payload: {
    name: string
    email: string
    password: string
    badgeOrOrg?: string
  }) => Promise<AuthUser>
  logout: () => void
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(() => getStoredUser())
  const [token, setToken] = useState<string | null>(() => getStoredToken())
  const [loading, setLoading] = useState<boolean>(() => Boolean(getStoredToken()))

  const syncFromStorage = useCallback(() => {
    setToken(getStoredToken())
    setUser(getStoredUser())
  }, [])

  useEffect(() => {
    window.addEventListener('kahani:auth-changed', syncFromStorage)
    window.addEventListener('storage', syncFromStorage)
    return () => {
      window.removeEventListener('kahani:auth-changed', syncFromStorage)
      window.removeEventListener('storage', syncFromStorage)
    }
  }, [syncFromStorage])

  useEffect(() => {
    const currentToken = getStoredToken()
    if (!currentToken) {
      setLoading(false)
      return
    }
    let active = true
    getMe()
      .then((freshUser) => {
        if (!active) return
        setStoredAuth(currentToken, freshUser)
      })
      .catch(() => {
        if (!active) return
        clearStoredAuth()
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  const login = async (email: string, password: string) => {
    const res = await loginUser({ email, password })
    setStoredAuth(res.token, res.user)
    return res.user
  }

  const register = async (payload: {
    name: string
    email: string
    password: string
    badgeOrOrg?: string
  }) => {
    const res = await registerUser(payload)
    setStoredAuth(res.token, res.user)
    return res.user
  }

  const logout = () => {
    clearStoredAuth()
  }

  return (
    <AuthContext.Provider value={{ user, token, loading, login, register, logout }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
