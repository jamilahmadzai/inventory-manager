import { limits } from './limits.ts'
import { useEffect, useId, useRef, useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import type { Text } from './shared.tsx'

export function PasswordField({
  label,
  t,
  name = 'password',
  current = false,
}: {
  label: string
  t: Text
  name?: 'password' | 'current' | 'next' | 'phrase' | 'repeat'
  current?: boolean
}) {
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const [visible, setVisible] = useState(false)
  const phrase = name === 'phrase' || name === 'repeat'
  const length = phrase ? limits.passphrase : limits.password
  const action = phrase
    ? visible
      ? t('Masquer la phrase secrète', 'Hide passphrase')
      : t('Afficher la phrase secrète', 'Show passphrase')
    : visible
      ? t('Masquer le mot de passe', 'Hide password')
      : t('Afficher le mot de passe', 'Show password')

  useEffect(() => {
    if (!visible) return
    const form = input.current?.form
    const details = input.current?.closest('details')
    const hide = () => setVisible(false)
    form?.addEventListener('submit', hide)
    details?.addEventListener('toggle', hide)
    document.addEventListener('visibilitychange', hide)
    return () => {
      form?.removeEventListener('submit', hide)
      details?.removeEventListener('toggle', hide)
      document.removeEventListener('visibilitychange', hide)
    }
  }, [visible])

  const Icon = visible ? EyeOff : Eye
  return (
    <div className="password-field">
      <label id={id + '-label'} htmlFor={id}>
        {label}
      </label>
      <div>
        <input
          id={id}
          ref={input}
          name={name}
          type={visible ? 'text' : 'password'}
          autoComplete={current ? 'current-password' : 'new-password'}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          minLength={length.min}
          maxLength={length.max}
          required
        />
        <button
          type="button"
          aria-label={action}
          aria-describedby={id + '-label'}
          aria-controls={id}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => setVisible(!visible)}
        >
          <Icon size={20} aria-hidden="true" />
        </button>
      </div>
    </div>
  )
}
