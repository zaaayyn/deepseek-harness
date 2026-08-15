/** Platform-balance readout copy (zh/en). */

/** English strings (the key-set source of truth for this pair). */
export const en = {
  'stats.balance': 'Balance {value}',
}

/** Chinese strings, keyed like the English pair. */
export const zh = {
  'stats.balance': '余额 {value}',
}

/** The key-set union for this namespace (the English dict is the source of truth). */
export type PlatformBalanceKey = keyof typeof zh
