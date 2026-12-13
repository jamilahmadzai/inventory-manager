import { ArrowDownToLine, ArrowUpFromLine } from 'lucide-react'
import type { Mode } from './inventory.ts'
import type { Text } from './shared.tsx'

export function StockActions({
  disabled,
  canSell,
  start,
  t,
}: {
  disabled: boolean
  canSell: boolean
  start: (mode: Mode) => void
  t: Text
}) {
  return (
    <footer className="pair">
      <button className="secondary" disabled={disabled} onClick={() => start('receive')}>
        <ArrowDownToLine />
        {t('Ajouter', 'Add')}
      </button>
      <button className="primary" disabled={disabled || !canSell} onClick={() => start('sell')}>
        <ArrowUpFromLine />
        {t('Vendre', 'Sell')}
      </button>
    </footer>
  )
}
