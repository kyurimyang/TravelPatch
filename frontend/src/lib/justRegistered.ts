// "등록 끝" (user test 2026-12-03: "내가 잘한 게 맞는지 모르겠어"): the end of registering says so
// once on the next screen, with what to do on the trip. Kept for this tab only; a storage that
// throws (private mode) just means no notice.
const KEY = 'tp-just-registered'

export function markRegistered(): void {
  try {
    sessionStorage.setItem(KEY, '1')
  } catch {
    // no notice then
  }
}

/** Whether registering just ended. Read-only, so a StrictMode double render reads the same. */
export function justRegistered(): boolean {
  try {
    return sessionStorage.getItem(KEY) === '1'
  } catch {
    return false
  }
}

/** The notice was shown: not again. */
export function clearRegistered(): void {
  try {
    sessionStorage.removeItem(KEY)
  } catch {
    // nothing to clear
  }
}
