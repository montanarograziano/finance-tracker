import { useId, useState } from 'react'
export function SearchSelect({
  items,
  label,
  value,
  onChange,
  all,
  showLabel = false,
}: {
  items: { id: string; name: string }[]
  label: string
  value: string
  onChange: (v: string) => void
  all?: string
  showLabel?: boolean
}) {
  const id = useId()
  const [query, setQuery] = useState('')
  return (
    <div className="min-w-0 space-y-1">
      {showLabel && (
        <label className="form-label" htmlFor={id}>
          {label}
        </label>
      )}
      {items.length > 8 && (
        <input
          type="search"
          aria-label={'🔍 ' + label}
          placeholder={'🔍 ' + label}
          className="input"
          aria-controls={id}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      )}
      <select
        required={!all}
        id={id}
        className="input"
        aria-label={label}
        value={value}
        onChange={(e) => {
          onChange(e.target.value)
          setQuery('')
        }}
      >
        {all && <option value="">{all}</option>}
        {items
          .filter(
            (item) =>
              item.id === value || item.name.toLowerCase().includes(query.trim().toLowerCase()),
          )
          .map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
      </select>
    </div>
  )
}
