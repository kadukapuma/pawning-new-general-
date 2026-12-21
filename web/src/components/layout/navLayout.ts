const KEY = 'sampath.nav.layout'

/** Whether the desktop sidebar is shrunk to icons. Remembered per browser; storage can be unavailable (private mode). */
export function readCollapsedPref(): boolean {
  try {
    return localStorage.getItem(KEY) === 'collapsed'
  } catch {
    return false
  }
}

export function writeCollapsedPref(collapsed: boolean) {
  try {
    localStorage.setItem(KEY, collapsed ? 'collapsed' : 'expanded')
  } catch {
    /* ignore */
  }
}
