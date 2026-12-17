import styles from './settingsUi.module.css'

/** 开关：设置行右侧的 iOS 风格开关 */
export const SettingsSwitch = ({
  label,
  checked,
  toggle,
}: {
  label: string
  checked: boolean
  toggle?: () => void
}) => (
  <button
    type="button"
    className={styles.switch}
    role="switch"
    aria-label={label}
    aria-checked={checked}
    disabled={!toggle}
    onClick={toggle}
  >
    <span />
  </button>
)

/** 单选项右侧的对勾圆点 */
export const SettingsCheck = ({ selected }: { selected: boolean }) => (
  <span
    className={styles.check}
    data-checked={selected ? '' : undefined}
    aria-hidden="true"
  >
    ✓
  </span>
)

/** 复选项：带文字的复选框 */
export const SettingsCheckbox = ({
  label,
  checked,
  disabled,
  onChange,
}: {
  label: string
  checked: boolean
  disabled?: boolean
  onChange: (checked: boolean) => void
}) => (
  <label className={styles.checkbox}>
    <input
      type="checkbox"
      checked={checked}
      disabled={disabled}
      onChange={(event) => onChange(event.target.checked)}
    />
    <span>{label}</span>
  </label>
)
