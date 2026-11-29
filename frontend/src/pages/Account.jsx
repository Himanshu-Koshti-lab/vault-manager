import { useState } from 'react'
import { api } from '../api'
import { useAuth } from '../auth'

export default function Account() {
  const { user } = useAuth()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirmNext, setConfirmNext] = useState('')
  const [msg, setMsg] = useState(null)

  const submit = async (e) => {
    e.preventDefault()
    if (next !== confirmNext) return setMsg({ type: 'error', text: 'New passwords do not match' })
    try {
      await api.changePassword(user, current, next)
      setCurrent(''); setNext(''); setConfirmNext('')
      setMsg({ type: 'success', text: 'Password changed' })
    } catch (err) {
      setMsg({ type: 'error', text: err.message })
    }
  }

  return (
    <>
      <div className="page-head"><h2>Account</h2></div>
      <section className="card narrow">
        <h3>Change password for {user}</h3>
        {msg && <div className={`alert ${msg.type}`}>{msg.text}</div>}
        <form className="form" onSubmit={submit}>
          <label>Current password
            <input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" required />
          </label>
          <label>New password (min 8 characters)
            <input type="password" value={next} onChange={(e) => setNext(e.target.value)} minLength={8} autoComplete="new-password" required />
          </label>
          <label>Confirm new password
            <input type="password" value={confirmNext} onChange={(e) => setConfirmNext(e.target.value)} autoComplete="new-password" required />
          </label>
          <div className="actions"><button className="btn primary">Change password</button></div>
        </form>
      </section>
    </>
  )
}
