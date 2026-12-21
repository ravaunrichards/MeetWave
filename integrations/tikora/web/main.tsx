import React from 'react'
import { createRoot } from 'react-dom/client'
import MeetWave from './MeetWave'

function StandaloneMeetWave() {
  return <MeetWave onClose={() => { window.location.href = import.meta.env.VITE_TIKORA_APP_URL || '/' }} />
}

const root = document.getElementById('root')
if (!root) throw new Error('MeetWave root element is missing.')
createRoot(root).render(<React.StrictMode><StandaloneMeetWave /></React.StrictMode>)
