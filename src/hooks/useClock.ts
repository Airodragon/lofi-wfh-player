import { useEffect, useState } from 'react'

export function useClock() {
  const [time, setTime] = useState(() => formatTime(new Date()))

  useEffect(() => {
    const id = setInterval(() => {
      setTime(formatTime(new Date()))
    }, 1000)
    return () => clearInterval(id)
  }, [])

  return time
}

function formatTime(date: Date): string {
  return date.toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  })
}
