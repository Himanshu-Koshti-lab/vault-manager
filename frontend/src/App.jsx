import { Navigate, Route, Routes } from 'react-router-dom'
import { useAuth } from './auth'
import Layout from './components/Layout'
import Login from './pages/Login'
import Applications from './pages/Applications'
import ApplicationDetail from './pages/ApplicationDetail'
import AuditLog from './pages/AuditLog'
import Account from './pages/Account'

function Protected({ children }) {
  const { user } = useAuth()
  return user ? children : <Navigate to="/login" replace />
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route element={<Protected><Layout /></Protected>}>
        <Route path="/" element={<Applications />} />
        <Route path="/apps/:appId" element={<ApplicationDetail />} />
        <Route path="/audit" element={<AuditLog />} />
        <Route path="/account" element={<Account />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
