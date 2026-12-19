import { useState } from 'react'
import { useNavigate, useLocation, Link } from 'react-router-dom'
import { Lock, ShieldCheck } from 'lucide-react'
import toast from 'react-hot-toast'
import Button from '../components/Button'
import Input from '../components/Input'
import Badge from '../components/Badge'
import { useAuth } from '../context/AuthContext'

export default function Login() {
  const { login, register } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const redirectTo = (location.state as { from?: string } | null)?.from || '/cases'

  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [badgeOrOrg, setBadgeOrOrg] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      setSubmitting(true)
      if (mode === 'login') {
        const user = await login(email, password)
        toast.success(`Signed in as ${user.name}`)
      } else {
        const user = await register({ name, email, password, badgeOrOrg })
        toast.success(`Account created (${user.role})`)
      }
      navigate(redirectTo, { replace: true })
    } catch (err: any) {
      toast.error(err.response?.data?.error || err.message || 'Authentication failed')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="min-h-screen pt-24 pb-16 px-6 flex items-center justify-center">
      <div className="w-full max-w-md rounded-card bg-cream text-ink border border-cream-deep shadow-cream p-8 space-y-6">
        <div className="text-center space-y-2">
          <div className="mb-1">
            <Badge variant="verified" size="sm">
              Authenticated Custody Access
            </Badge>
          </div>
          <h1 className="text-2xl font-medium text-ink">
            {mode === 'login' ? (
              <>
                Sign in to <span className="font-serif-italic font-normal">Kahani</span>
              </>
            ) : (
              <>
                Create <span className="font-serif-italic font-normal">Submitter</span> Account
              </>
            )}
          </h1>
          <p className="text-xs text-ink/70 font-light">
            Custody events and evidence uploads are attributed to your verified account.
          </p>
        </div>

        <div className="flex p-1 bg-cream-deep/60 rounded-full border border-cream-deep text-xs">
          <button
            type="button"
            onClick={() => setMode('login')}
            className={`flex-1 py-1.5 rounded-full font-medium transition-colors ${
              mode === 'login' ? 'bg-white text-ink shadow-sm' : 'text-ink/60 hover:text-ink'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => setMode('register')}
            className={`flex-1 py-1.5 rounded-full font-medium transition-colors ${
              mode === 'register' ? 'bg-white text-ink shadow-sm' : 'text-ink/60 hover:text-ink'
            }`}
          >
            Register
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'register' && (
            <>
              <Input
                variant="light"
                label="Full Name"
                placeholder="e.g. Meena Kumari"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
              <Input
                variant="light"
                label="Badge / Organisation (optional)"
                placeholder="e.g. Complainant / Law Firm"
                value={badgeOrOrg}
                onChange={(e) => setBadgeOrOrg(e.target.value)}
              />
            </>
          )}

          <Input
            variant="light"
            type="email"
            label="Email"
            placeholder="officer@kahani.local"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />

          <Input
            variant="light"
            type="password"
            label="Password"
            placeholder="Minimum 6 characters"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />

          <Button type="submit" size="md" loading={submitting} className="w-full justify-center">
            {mode === 'login' ? 'Sign In' : 'Create Account'}
          </Button>
        </form>

        <div className="pt-3 border-t border-cream-deep flex items-center justify-between text-[11px] text-ink/65">
          <span className="inline-flex items-center gap-1">
            <Lock className="w-3 h-3" />
            JWT Bearer auth
          </span>
          <Link to="/verify" className="inline-flex items-center gap-1 font-medium text-ink hover:text-gold">
            <ShieldCheck className="w-3 h-3" />
            Public Verify (no login)
          </Link>
        </div>
      </div>
    </div>
  )
}
