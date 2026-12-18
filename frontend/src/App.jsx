import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import LinearProgress from '@mui/material/LinearProgress'
import { useAuth } from './auth'
import Layout from './components/Layout'
import Login from './pages/Login'
import Applications from './pages/Applications'
import Account from './pages/Account'

// The data-grid pages load on first visit, so sign-in and the overview stay light.
const ApplicationDetail = lazy(() => import('./pages/ApplicationDetail'))
const AuditLog = lazy(() => import('./pages/AuditLog'))
const page = (el) => <Suspense fallback={<LinearProgress aria-label="Loading" />}>{el}</Suspense>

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
        <Route path="/apps/:appId" element={page(<ApplicationDetail />)} />
        <Route path="/audit" element={page(<AuditLog />)} />
        <Route path="/account" element={<Account />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
