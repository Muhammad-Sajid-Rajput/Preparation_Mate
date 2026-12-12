// Same-tab restore for ID routes whose data arrives via router state.
// A refresh loses location.state; sessionStorage survives refresh but is
// cleared when the tab closes. Proper GET-by-id endpoints would replace this.
export const saveSessionState = (key, value) => {
  try { sessionStorage.setItem(key, JSON.stringify(value)) } catch { /* storage full or blocked */ }
}

export const loadSessionState = (key) => {
  try {
    const raw = sessionStorage.getItem(key)
    return raw ? JSON.parse(raw) : null
  } catch { return null }
}
export const clearSessionState = (key) => {
  try { sessionStorage.removeItem(key) } catch { /* blocked */ }
}
