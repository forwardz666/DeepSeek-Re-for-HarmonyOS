import styles from './settingsUi.module.css'

/** 胶囊式分段切换（时间范围、分类等） */
export const SettingsTabs = <T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T
  options: readonly { id: T; label: string }[]
  onChange: (value: T) => void
  label?: string
}) => (
  <div className={styles.tabs} role="tablist" aria-label={label}>
    {options.map((option) => (
      <button
        key={option.id}
        type="button"
        role="tab"
        aria-selected={value === option.id}
        className={styles.tab}
        data-active={value === option.id ? '' : undefined}
        onClick={() => onChange(option.id)}
      >
        {option.label}
      </button>
    ))}
  </div>
)
