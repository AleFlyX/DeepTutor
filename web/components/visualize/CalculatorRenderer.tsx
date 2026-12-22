'use client'

import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { CalculatorPayload } from '@/lib/visualize-types'

export default function CalculatorRenderer({ payload }: { payload: CalculatorPayload }) {
  const { t, i18n } = useTranslation()
  const id = useId()
  const initialValues = payload.sliders.map(slider => slider.initial)
  const [values, setValues] = useState(initialValues)
  const result = payload.sliders.reduce(
    (total, slider, index) => total + (values[index] ?? slider.initial) * slider.coefficient,
    payload.base
  )
  const format = new Intl.NumberFormat(i18n.language, {
    maximumFractionDigits: 6,
  })
  const resultFormat = new Intl.NumberFormat(i18n.language, {
    minimumFractionDigits: payload.precision,
    maximumFractionDigits: payload.precision,
  })
  return (
    <div className="space-y-5">
      <div className="space-y-4">
        {payload.sliders.map((slider, index) => {
          const value = values[index] ?? slider.initial
          const sliderId = `${id}-${index}`
          return (
            <div key={sliderId} className="space-y-1.5">
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <label htmlFor={sliderId} className="font-medium text-[var(--foreground)]">
                  {slider.label}
                </label>
                <output htmlFor={sliderId} className="tabular-nums text-[var(--foreground)]">
                  {format.format(value)} {slider.unit}
                </output>
              </div>
              <input
                id={sliderId}
                type="range"
                min={slider.min}
                max={slider.max}
                step={slider.step}
                value={value}
                onChange={event => {
                  const next = event.currentTarget.valueAsNumber
                  setValues(previous => previous.map((item, i) => (i === index ? next : item)))
                }}
                className="block h-6 w-full cursor-pointer accent-[var(--foreground)]"
              />
              <div
                aria-hidden="true"
                className="flex justify-between text-xs tabular-nums text-[var(--muted-foreground)]"
              >
                <span>{format.format(slider.min)}</span>
                <span>{format.format(slider.max)}</span>
              </div>
            </div>
          )
        })}
      </div>
      <div className="flex items-end justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--muted)]/50 px-4 py-3.5">
        <div className="min-w-0">
          <p id={`${id}-result`} className="mb-1 text-sm text-[var(--muted-foreground)]">
            {payload.result_label}
          </p>
          <output
            aria-labelledby={`${id}-result`}
            className="block break-words text-3xl font-semibold tabular-nums tracking-tight text-[var(--foreground)]"
          >
            {payload.result_prefix}
            {resultFormat.format(result)}
            {payload.result_suffix}
          </output>
        </div>
        <button
          type="button"
          onClick={() => setValues(initialValues)}
          className="shrink-0 rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-1.5 text-xs font-medium text-[var(--foreground)] hover:bg-[var(--muted)]"
        >
          {t('Reset')}
        </button>
      </div>
    </div>
  )
}
