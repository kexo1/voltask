import { useEffect, useState } from 'react'

type LoadState<T> =
  { status: 'loading' } | { status: 'ready'; data: T } | { status: 'error'; message: string }

export function useWorkspaceData<T>(load: () => Promise<T>, refreshInterval?: number) {
  const [state, setState] = useState<LoadState<T>>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    let timer: number | undefined

    function refresh(background = false) {
      void load()
        .then((data) => {
          if (active) setState({ status: 'ready', data })
        })
        .catch((error: unknown) => {
          if (active && !background)
            setState({
              status: 'error',
              message: error instanceof Error ? error.message : 'Údaje sa nepodarilo načítať.',
            })
        })
        .finally(() => {
          if (active && refreshInterval) {
            timer = window.setTimeout(() => refresh(true), refreshInterval)
          }
        })
    }

    refresh()
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [load, attempt, refreshInterval])

  function reload(showLoading = true) {
    if (showLoading) setState({ status: 'loading' })
    setAttempt((value) => value + 1)
  }

  return { state, setState, reload }
}
