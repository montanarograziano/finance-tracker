import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { supabase } from '../lib/supabase'
import { downloadBlob } from '../export/download'
import { isoDate } from '../domain/filters'

export function LedgerBackup() {
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  async function run(file?: File) {
    setBusy(true)
    setError(false)
    try {
      if (file) {
        const payload = JSON.parse(await file.text())
        if (payload?.version !== 1 || !Array.isArray(payload.transactions))
          throw new Error('Invalid backup')
        if (!confirm(t('tools.confirm', { count: payload.transactions.length }))) return
        const result = await supabase.rpc('restore_ledger', { payload })
        if (result.error) throw result.error
        location.reload()
      } else {
        const result = await supabase.rpc('ledger_backup')
        if (result.error || result.data?.version !== 1) throw new Error('Backup failed')
        downloadBlob(
          new Blob([JSON.stringify(result.data)], { type: 'application/json' }),
          'ledger-' + isoDate(new Date()) + '.json',
        )
      }
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="space-y-2">
      <p className="text-sm">{t('tools.backupHint')}</p>
      <button className="btn-secondary" disabled={busy} onClick={() => void run()}>
        {t('tools.backup')}
      </button>
      <label className="block text-sm">
        {t('tools.restore')}
        <input
          className="block max-w-full py-2"
          type="file"
          accept=".json"
          disabled={busy}
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) void run(file)
          }}
        />
      </label>
      {error && <p role="alert">{t('tools.backupError')}</p>}
    </div>
  )
}
