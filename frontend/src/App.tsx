import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { Toaster } from 'react-hot-toast'
import Navbar from './components/Navbar'
import Home from './pages/Home'
import Cases from './pages/Cases'
import CaseDetail from './pages/CaseDetail'
import EvidenceDetail from './pages/EvidenceDetail'
import PublicVerify from './pages/PublicVerify'
import MobileCapture from './pages/MobileCapture'
import Login from './pages/Login'
import { AuthProvider, useAuth } from './context/AuthContext'

function RequireAuth({ children }: { children: JSX.Element }) {
  const { user, loading } = useAuth()
  const location = useLocation()

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center text-white/70 text-sm">
        Checking session...
      </div>
    )
  }

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />
  }

  return children
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Navbar />
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/login" element={<Login />} />
          <Route path="/verify" element={<PublicVerify />} />
          <Route path="/verify/:id" element={<PublicVerify />} />
          <Route
            path="/cases"
            element={
              <RequireAuth>
                <Cases />
              </RequireAuth>
            }
          />
          <Route
            path="/cases/:id"
            element={
              <RequireAuth>
                <CaseDetail />
              </RequireAuth>
            }
          />
          <Route
            path="/evidence/:id"
            element={
              <RequireAuth>
                <EvidenceDetail />
              </RequireAuth>
            }
          />
          <Route
            path="/mobile"
            element={
              <RequireAuth>
                <MobileCapture />
              </RequireAuth>
            }
          />
        </Routes>
        <Toaster
          position="bottom-right"
          toastOptions={{
            style: {
              background: '#EFE7DC',
              color: '#3A0A10',
              border: '1px solid #E4D9CA',
              borderRadius: '9999px',
              padding: '10px 20px',
              fontSize: '14px',
              fontWeight: 500,
              fontFamily: 'Montserrat, sans-serif',
              boxShadow: '0 8px 30px rgba(42, 7, 11, 0.35)',
            },
            success: {
              iconTheme: { primary: '#3FA27A', secondary: '#EFE7DC' },
            },
            error: {
              iconTheme: { primary: '#E5484D', secondary: '#EFE7DC' },
            },
          }}
        />
      </BrowserRouter>
    </AuthProvider>
  )
}
