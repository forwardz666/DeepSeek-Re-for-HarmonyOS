import { useCallback, useEffect, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { formatMoney, type Balance } from '../../services/api/balance.js'
import { fetchBalance } from '../../services/api/balance.js'
import { useSettings } from '../../services/settings.js'
import styles from './BalanceCard.module.css'

/** 余额显示块，嵌在「账户」分组顶部：展示总额、赠金与充值三项 */
export const BalanceCard = () => {
  const t = useTranslate()
  const apiKey = useSettings((state) => state.apiKey)
  const [balance, setBalance] = useState<Balance | null>(null)
  const [state, setState] = useState<'idle' | 'loading' | 'failed'>('idle')

  const load = useCallback(async () => {
    // 余额属于 DeepSeek 账户，与对话走哪个端点无关：只要配了 Key 就能查
    if (!apiKey) {
      setBalance(null)
      setState('idle')
      return
    }
    setState('loading')
    try {
      setBalance(await fetchBalance())
      setState('idle')
    } catch {
      setBalance(null)
      setState('failed')
    }
  }, [apiKey])

  useEffect(() => {
    void load()
  }, [load])

  if (!apiKey) {
    return <p className={styles.note}>{t('settingsBalanceNoKey')}</p>
  }

  const info = balance?.infos[0]
  return (
    <button type="button" className={styles.balance} onClick={() => void load()}>
      <div className={styles.balanceTop}>
        <span className={styles.balanceLabel}>{t('settingsBalance')}</span>
        <span className={styles.balanceAmount}>
          {state === 'loading'
            ? t('settingsBalanceRefreshing')
            : info
              ? formatMoney(info.total, info.currency)
              : '—'}
        </span>
      </div>
      {info ? (
        <div className={styles.balanceDetail}>
          <span>
            {t('settingsBalanceGranted')} {formatMoney(info.granted, info.currency)}
          </span>
          <span>
            {t('settingsBalanceToppedUp')} {formatMoney(info.toppedUp, info.currency)}
          </span>
        </div>
      ) : null}
      {state === 'failed' ? (
        <div className={styles.balanceError}>{t('settingsBalanceFailed')}</div>
      ) : null}
      {balance && !balance.available ? (
        <div className={styles.balanceWarn}>{t('settingsBalanceInsufficient')}</div>
      ) : null}
    </button>
  )
}