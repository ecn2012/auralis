// Shared validation helpers for accounts and URLs.

export function validateUsername(username: string): string | null {
  if (!username) return 'Username is required.'
  if (!/^[a-zA-Z0-9_]{3,24}$/.test(username)) return 'Username must be 3–24 characters: letters, numbers and underscores.'
  return null
}

export function validateEmail(email: string): string | null {
  if (!email) return 'Email is required.'
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return 'Enter a valid email address.'
  return null
}

export function validatePassword(password: string): string | null {
  if (!password) return 'Password is required.'
  if (password.length < 8) return 'Password must be at least 8 characters.'
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) return 'Password must contain letters and numbers.'
  return null
}

export function isHttpUrl(value: string): boolean {
  try {
    const u = new URL(value)
    return u.protocol === 'http:' || u.protocol === 'https:'
  } catch {
    return false
  }
}
