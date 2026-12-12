import { useState, useCallback } from 'react'

// Setter/remover identities MUST stay stable across renders. Callers put
// them (via useCallback deps) in effect dependency arrays; a fresh identity
// per render turns "refresh user on mount" effects into an infinite
// fetch -> setUser -> rerender -> fetch loop (the 429 flood).
export const useLocalStorage = (key, initialValue) => {
  const [storedValue, setStoredValue] = useState(() => {
    try {
      const item = localStorage.getItem(key)
      return item ? JSON.parse(item) : initialValue
    } catch {
      return initialValue
    }
  })

  const setValue = useCallback((value) => {
    setStoredValue((prev) => {
      const valueToStore = value instanceof Function ? value(prev) : value
      try {
        if (valueToStore === undefined) localStorage.removeItem(key)
        else localStorage.setItem(key, JSON.stringify(valueToStore))
      } catch (error) {
        console.error(`useLocalStorage error for key "${key}":`, error)
      }
      return valueToStore
    })
  }, [key])

  const removeValue = useCallback(() => {
    localStorage.removeItem(key)
    setStoredValue(initialValue)
    // initialValue is a literal (null) at every call site.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  return [storedValue, setValue, removeValue]
}
