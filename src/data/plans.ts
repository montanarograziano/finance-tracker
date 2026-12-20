import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import type { RecurringException } from '../lib/types'

export type Plan = {
  id: string
  kind: 'budget' | 'goal' | 'match'
  amount: number | null
  account_id: string | null
  category_id: string | null
  label: string
  target_date: string | null
}
export function usePlans() {
  return useQuery({
    queryKey: ['plans'],
    queryFn: async () => {
      const { data, error } = await supabase.from('plans').select('*').order('label')
      if (error) throw error
      return data as Plan[]
    },
  })
}
export function useExceptions(from: string, to: string) {
  return useQuery({
    queryKey: ['recurring_rules', 'exceptions', from, to],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('recurring_exceptions')
        .select('*')
        .gte('occurrence_date', from)
        .lte('occurrence_date', to)
      if (error) throw error
      return data as RecurringException[]
    },
  })
}
export function usePlanChange() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async ({
      table,
      values,
      id,
    }: {
      table: 'plans' | 'investments'
      values?: Record<string, string | number>
      id?: string
    }) => {
      const q = supabase.from(table)
      const { error } = await (values
        ? id
          ? q.update(values).eq('id', id)
          : q.insert(values)
        : q.delete().eq('id', id!))
      if (error) throw error
    },
    onSuccess: (_, v) => client.invalidateQueries({ queryKey: [v.table] }),
  })
}
