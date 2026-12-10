/**
 * The AH products a Group chose for its grocery names (APP-1185): what Naar AH
 * sends with an item, and what the item's own screen shows. One answer per
 * name, for every list of the Group.
 */
import { groceryKey } from '@gather/core/groceries'
import type { AhProduct } from '@gather/core/grocery-ah'
import { useMutation } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import { useMemo } from 'react'

import { api } from '../../convex/api'
import { useQuery } from '../../convex/queries'
import { useGroup } from '../../group/GroupProvider'

const RETAILER = 'albert-heijn'

export type ChosenAhProduct = FunctionReturnType<
  typeof api.groceryRetailerProducts.get
>[number]

/** `loaded` is false until Convex answered; offline it may stay so. */
export function useAhProducts(titles: readonly string[]) {
  const { group } = useGroup()
  const rows = useQuery(
    api.groceryRetailerProducts.get,
    titles.length > 0
      ? {
          groupSlug: group.slug,
          retailer: RETAILER,
          titles: [...new Set(titles)],
        }
      : 'skip',
  )
  const byName = useMemo(
    () => new Map((rows ?? []).map((row) => [row.name, row])),
    [rows],
  )
  return {
    loaded: rows !== undefined || titles.length === 0,
    productOf: (title: string): ChosenAhProduct | null =>
      byName.get(groceryKey(title)) ?? null,
  }
}

/** Choosing a product for an item's name, or going back to text. */
export function useChooseAhProduct() {
  const { group } = useGroup()
  const set = useMutation(api.groceryRetailerProducts.set)
  const remove = useMutation(api.groceryRetailerProducts.remove)
  return {
    choose: (itemTitle: string, product: AhProduct) =>
      set({
        groupSlug: group.slug,
        retailer: RETAILER,
        itemTitle,
        productId: product.productId,
        title: product.title,
        unitSize: product.unitSize,
      }),
    sendAsText: (itemTitle: string) =>
      remove({ groupSlug: group.slug, retailer: RETAILER, itemTitle }),
  }
}

/** "AH Halfvolle melk · 1 l", or only the title when AH gave no size. */
export function ahProductLine(product: { title: string; unitSize: string }) {
  return [product.title, product.unitSize].filter(Boolean).join(' · ')
}
