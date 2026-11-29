import { createContext, useContext, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api, setUnauthorizedHandler, tokenStore } from './api'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const navigate = useNavigate()
  const [user, setUser] = useState(() => sessionStorage.getItem('vault.user'))

  const logout = () => {
    tokenStore.clear()
    sessionStorage.removeItem('vault.user')
    setUser(null)
    navigate('/login')
  }

  useEffect(() => { setUnauthorizedHandler(logout) }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const login = async (username, password) => {
    const res = await api.login(username, password)
    tokenStore.set(res.token)
    sessionStorage.setItem('vault.user', res.username)
    setUser(res.username)
  }

  return <AuthContext.Provider value={{ user, login, logout }}>{children}</AuthContext.Provider>
}

export const useAuth = () => useContext(AuthContext)
