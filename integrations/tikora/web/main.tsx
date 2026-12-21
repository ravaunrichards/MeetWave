import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import MeetWave from './MeetWave'
import { requestTikoraAuth, subscribeToTikoraAuth } from './lib/tikora-auth'

function StandaloneMeetWave() {
  const [authenticated, setAuthenticated] = useState(false)
  const [requested, setRequested] = useState(false)

  useEffect(() => {
    const unsubscribe = subscribeToTikoraAuth((token) => setAuthenticated(Boolean(token)))
    setRequested(requestTikoraAuth())
    return unsubscribe
  }, [])

  if (!authenticated) {
    return (
      <main className="meetwave-auth-gate">
        <section>
          <p className="meetwave-eyebrow">TIKORA ACCOUNT CONNECTION</p>
          <h1>Connect to MeetWave</h1>
          <p>Open MeetWave from your signed-in Tikora account to continue. Your short-lived access token is held in memory and is never written to browser storage.</p>
          <button onClick={() => setRequested(requestTikoraAuth())}>Request secure Tikora connection</button>
          <p role="status">{requested ? 'Waiting for Tikora to authorize this session…' : 'No trusted Tikora window was detected. Launch MeetWave from Tikora.'}</p>
        </section>
      </main>
    )
  }

  return <MeetWave onClose={() => { window.location.href = import.meta.env.VITE_TIKORA_APP_URL || '/' }} />
}

const root = document.getElementById('root')
if (!root) throw new Error('MeetWave root element is missing.')
createRoot(root).render(<StandaloneMeetWave />)
