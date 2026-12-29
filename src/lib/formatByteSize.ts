export function formatCloudRevisionSize(value: number): string {
  if (value < 1024) return `${value} B`
  if (value < 1024 * 1024 && Math.ceil(value / 1024) < 1024) return `${Math.ceil(value / 1024)} KB`
  return `${(value / (1024 * 1024)).toFixed(1)} MB`
}

export function formatUpdateBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB']
  let value = bytes / 1024
  let unit = 0
  while (Math.round(value) >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  return `${value >= 100 ? Math.round(value) : value.toFixed(value >= 10 ? 1 : 2)} ${units[unit]}`
}

export function formatPluginBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024 && Math.round(n / 1024 * 10) < 10240) return `${(n / 1024).toFixed(1)} KB`
  // Carry only the rounded boundary, preserving the existing larger-value format.
  if (n <= 1024 * 1024 * 1024 && Math.round(n / (1024 * 1024) * 10) === 10240) return `${(n / (1024 * 1024 * 1024)).toFixed(1)} GB`
  return `${(n / (1024 * 1024)).toFixed(1)} MB`
}

export function formatRecoveryBytes(chars: number): string {
  if (chars < 1024) return `${chars} B`
  if (chars < 1024 * 1024 && Math.round(chars / 1024 * 10) < 10240) return `${(chars / 1024).toFixed(1)} KB`
  // Carry only the rounded boundary, preserving the existing larger-value format.
  if (Math.round(chars / (1024 * 1024) * 100) === 102400) return `${(chars / (1024 * 1024 * 1024)).toFixed(2)} GB`
  return `${(chars / (1024 * 1024)).toFixed(2)} MB`
}
