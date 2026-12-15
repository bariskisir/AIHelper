import type { ApiBalance, TimeFormat } from '@shared/types'

export const formatDate = (isoDate: string, timeFormat: TimeFormat): string => {
  const date = new Date(isoDate)
  const day = date.getDate().toString().padStart(2, '0')
  const month = (date.getMonth() + 1).toString().padStart(2, '0')
  const year = String(date.getFullYear()).slice(2)
  const minutes = date.getMinutes().toString().padStart(2, '0')
  const localHours = date.getHours()

  if (timeFormat === '12-hour') {
    const hours = (localHours % 12 || 12).toString().padStart(2, '0')
    const period = localHours >= 12 ? 'PM' : 'AM'
    return `${day}.${month}.${year} ${hours}:${minutes} ${period}`
  }

  return `${day}.${month}.${year} ${localHours.toString().padStart(2, '0')}:${minutes}`
}

export const formatBalance = (balances: ApiBalance[]): string =>
  balances
    .map((entry) => {
      if (entry.units === 'USD') return `$${entry.amount.toFixed(2)}`
      if (entry.units === 'CNY') return `¥${entry.amount.toFixed(2)}`
      return `${entry.amount.toFixed(2)} ${entry.units}`
    })
    .join(' · ')
