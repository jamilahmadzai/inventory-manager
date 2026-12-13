import { useEffect, useMemo, useState } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, TrendingUp } from 'lucide-react'
import { money, type Product } from './inventory.ts'
import { parisDay, periodStart, summarize, type Period } from './reports.ts'
import type { UI } from './shared.tsx'

export function Dashboard({ items, t, lang }: UI & { items: Product[] }) {
  const { stock, salesFor } = useMemo(() => summarize(items), [items])
  const [period, setPeriod] = useState<Period>('day')
  const [offset, setOffset] = useState(0)
  const [open, setOpen] = useState(false)
  const [today, setToday] = useState(() => parisDay(Date.now()))
  useEffect(() => {
    const update = () => setToday(parisDay(Date.now()))
    const timer = window.setInterval(update, 15000)
    document.addEventListener('visibilitychange', update)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', update)
    }
  }, [])
  const start = periodStart(today, period, offset)
  const totals = salesFor(start, period)
  const locale = lang === 'fr' ? 'fr-FR' : 'en-IE'
  const dates = new Intl.DateTimeFormat(locale, {
    timeZone: 'UTC',
    year: 'numeric',
    month: period === 'month' ? 'long' : 'short',
    day: period === 'month' ? undefined : 'numeric',
  })
  const range =
    period === 'week' ? dates.formatRange(start, periodStart(start, 'day', 6)) : dates.format(start)
  return (
    <section className="dashboard" aria-label={t('Tableau de bord', 'Dashboard')}>
      <dl className="metrics">
        <div>
          <dt>{t('Produits', 'Products')}</dt>
          <dd>{stock.products.toLocaleString(locale)}</dd>
        </div>
        <div>
          <dt>{t('Unités', 'Units')}</dt>
          <dd>{stock.units.toLocaleString(locale)}</dd>
        </div>
        <div>
          <dt>{t('Valeur de vente', 'Selling value')}</dt>
          <dd>{money(stock.cents, lang)}</dd>
        </div>
      </dl>
      <button
        className="sales-toggle"
        aria-expanded={open}
        aria-controls="sales"
        onClick={() => {
          setOpen(!open)
          setPeriod('day')
          setOffset(0)
        }}
      >
        <TrendingUp size={19} aria-hidden="true" />
        {open ? t('Bilan des ventes', 'Sales summary') : t('Ventes du jour', 'Sales today')}
        {!open && <strong>{money(totals.cents, lang)}</strong>}
        <ChevronDown size={18} aria-hidden="true" />
      </button>
      <div id="sales" hidden={!open}>
        <div className="segments">
          {(['day', 'week', 'month'] as const).map((value) => (
            <button
              key={value}
              aria-pressed={period === value}
              onClick={() => {
                setPeriod(value)
                setOffset(0)
              }}
            >
              {{ day: t('Jour', 'Day'), week: t('Semaine', 'Week'), month: t('Mois', 'Month') }[value]}
            </button>
          ))}
        </div>
        <div className="between">
          <button
            aria-label={t('Période précédente', 'Previous period')}
            onClick={() => setOffset(offset - 1)}
          >
            <ChevronLeft size={20} />
          </button>
          <strong>{range}</strong>
          <button
            aria-label={t('Période suivante', 'Next period')}
            disabled={offset === 0}
            onClick={() => setOffset(offset + 1)}
          >
            <ChevronRight size={20} />
          </button>
        </div>
        <dl className="metrics" aria-live="polite">
          <div>
            <dt>{t('Ventes', 'Sales')}</dt>
            <dd>{totals.sales.toLocaleString(locale)}</dd>
          </div>
          <div>
            <dt>{t('Unités vendues', 'Units sold')}</dt>
            <dd>{totals.units.toLocaleString(locale)}</dd>
          </div>
          <div>
            <dt>{t('Montant', 'Revenue')}</dt>
            <dd>{money(totals.cents, lang)}</dd>
          </div>
        </dl>
        <small>
          {t('Heure de Paris · Hors ventes annulées', 'Paris time · Reversed sales excluded')}
        </small>
      </div>
    </section>
  )
}
