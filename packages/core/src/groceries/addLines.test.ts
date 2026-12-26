import { describe, expect, test } from 'vitest'
import {
  addGroceryAmounts,
  combineGroceryLines,
  type GroceryListItem,
  isShareOf,
  mealDish,
  mealRemovalChange,
  mealSharesNote,
  mergeMealShares,
  newShares,
  offerAfterHandover,
  offerAfterReplace,
  planGroceryAdds,
  planGroceryAddsWithShares,
  readIngredientLine,
  replacedMeal,
  scaleGroceryQuantity,
  sharesOnto,
  withoutMeal,
} from './addLines'

describe('readIngredientLine', () => {
  test.each([
    ['6 eieren', { name: 'Eieren', quantity: 6 }],
    ['2 blikken tomatenblokjes (400 g)', { name: 'Tomatenblokjes', quantity: 2, unit: 'blik' }],
    ["2 rode paprika's, in reepjes", { name: "Rode paprika's", quantity: 2 }],
    ['1 ui, gesnipperd', { name: 'Ui', quantity: 1 }],
    ['een ui', { name: 'Ui', quantity: 1 }],
    ['200 g feta', { name: 'Feta', quantity: 200, unit: 'g' }],
    ['1 bosje verse koriander', { name: 'Verse koriander', quantity: 1, unit: 'bos' }],
    ['snufje chilivlokken', { name: 'Chilivlokken', quantity: 1, unit: 'snuf' }],
    ['2 teentjes knoflook, fijngehakt', { name: 'Knoflook', quantity: 2, unit: 'teentje' }],
    ['2 el olijfolie', { name: 'Olijfolie', quantity: 2, unit: 'el' }],
    ['zout en peper naar smaak', { name: 'Zout en peper' }],
    ['olijfolie', { name: 'Olijfolie' }],
    ['2-3 tomaten', { name: 'Tomaten', quantity: 3 }],
    ['1 1/2 l melk', { name: 'Melk', quantity: 1.5, unit: 'l' }],
    ['1,5 l melk', { name: 'Melk', quantity: 1.5, unit: 'l' }],
    ['½ tl komijn', { name: 'Komijn', quantity: 0.5, unit: 'tl' }],
    ['250 ml slagroom (optioneel)', { name: 'Slagroom', quantity: 250, unit: 'ml' }],
  ])('%s', (line, read) => {
    expect(readIngredientLine(line)).toEqual(read)
  })

  test.each([
    'sap van 1 citroen',
    'een handje verse basilicum',
    'een flinke hand spinazie',
    '1 kopje rijst',
    'wat peterselie',
    '',
    '  ',
  ])('%s needs the AI', (line) => {
    expect(readIngredientLine(line)).toBeNull()
  })
})

describe('scaleGroceryQuantity', () => {
  test('the recipe’s own servings keep the amount as written', () => {
    expect(scaleGroceryQuantity(10, 'g', 1)).toBe(10)
    expect(scaleGroceryQuantity(2.5, undefined, 1)).toBe(2.5)
  })
  test('grams and millilitres round to a step that grows with the amount', () => {
    expect(scaleGroceryQuantity(200, 'g', 6 / 4)).toBe(300)
    expect(scaleGroceryQuantity(200, 'g', 5 / 4)).toBe(250)
    expect(scaleGroceryQuantity(330, 'ml', 3 / 4)).toBe(250)
    expect(scaleGroceryQuantity(10, 'g', 2 / 4)).toBe(5)
    expect(scaleGroceryQuantity(20, 'g', 2 / 4)).toBe(10)
    expect(scaleGroceryQuantity(5, 'g', 2)).toBe(10)
    expect(scaleGroceryQuantity(7, 'g', 3 / 4)).toBe(5)
    expect(scaleGroceryQuantity(150, 'g', 3 / 4)).toBe(115)
  })
  test('counts round up', () => {
    expect(scaleGroceryQuantity(6, undefined, 5 / 4)).toBe(8)
    expect(scaleGroceryQuantity(2, 'blik', 5 / 4)).toBe(3)
    expect(scaleGroceryQuantity(1, undefined, 1 / 4)).toBe(1)
  })
  test('spoons and kilos go in halves', () => {
    expect(scaleGroceryQuantity(2, 'el', 5 / 4)).toBe(2.5)
    expect(scaleGroceryQuantity(1, 'kg', 1 / 4)).toBe(0.25)
    expect(scaleGroceryQuantity(0.25, 'l', 2 / 4)).toBe(0.25)
  })
  test('fewer servings never ask for more than the recipe wrote', () => {
    const units = [undefined, 'g', 'ml', 'kg', 'l', 'el', 'tl', 'blik'] as const
    for (const unit of units)
      for (const quantity of [0.25, 0.5, 1, 2, 3, 5, 7, 10, 30, 49, 120, 330, 1000])
        for (const [wanted, written] of [[1, 2], [1, 4], [2, 4], [3, 4], [5, 6], [1, 8]])
          expect(scaleGroceryQuantity(quantity, unit, wanted / written)).toBeLessThanOrEqual(quantity)
  })
})

describe('addGroceryAmounts', () => {
  test('counts add up, with or without stuks', () => {
    expect(addGroceryAmounts({ quantity: 10 }, { quantity: 6 })).toEqual({ quantity: 16 })
    expect(addGroceryAmounts({ quantity: 2, unit: 'stuks' }, { quantity: 1 })).toEqual({
      quantity: 3,
      unit: 'stuks',
    })
  })
  test('an item without an amount is one of it', () => {
    expect(addGroceryAmounts({}, { quantity: 6 })).toEqual({ quantity: 7 })
  })
  test('the same unit adds up', () => {
    expect(addGroceryAmounts({ quantity: 1, unit: 'blik' }, { quantity: 2, unit: 'blik' })).toEqual({
      quantity: 3,
      unit: 'blik',
    })
  })
  test('weights and volumes add up in the item’s unit', () => {
    expect(addGroceryAmounts({ quantity: 1, unit: 'kg' }, { quantity: 500, unit: 'g' })).toEqual({
      quantity: 1.5,
      unit: 'kg',
    })
    expect(addGroceryAmounts({ quantity: 250, unit: 'ml' }, { quantity: 1, unit: 'l' })).toEqual({
      quantity: 1250,
      unit: 'ml',
    })
  })
  test('a line without an amount changes nothing', () => {
    expect(addGroceryAmounts({ quantity: 1, unit: 'fles' }, {})).toEqual({ quantity: 1, unit: 'fles' })
  })
  test('units that do not add up are refused', () => {
    expect(addGroceryAmounts({ quantity: 1, unit: 'blik' }, { quantity: 400, unit: 'g' })).toBeNull()
    expect(addGroceryAmounts({ quantity: 2 }, { quantity: 1, unit: 'l' })).toBeNull()
    expect(addGroceryAmounts({ quantity: 1, unit: 'g' }, { quantity: 1, unit: 'ml' })).toBeNull()
  })
})

describe('planGroceryAdds', () => {
  const item = (id: string, title: string, extra: Partial<GroceryListItem> = {}): GroceryListItem => ({
    id,
    title,
    done: false,
    ...extra,
  })

  test('the same name with a compatible unit merges; anything else is new', () => {
    const items = [item('a', 'eieren', { quantity: 10 }), item('b', 'Feta', { quantity: 1, unit: 'pak' })]
    expect(
      planGroceryAdds(items, [
        { title: 'Eieren', quantity: 6 },
        { title: 'Feta', quantity: 200, unit: 'g' },
        { title: 'Ui', quantity: 1 },
      ]),
    ).toEqual([
      { kind: 'merge', into: 'a', from: { quantity: 10 }, to: { quantity: 16 } },
      { kind: 'new' },
      { kind: 'new' },
    ])
  })

  test('names match on their stems: "ei" is "eieren", "tomaat" is "tomaten"', () => {
    const items = [item('a', 'ei', { quantity: 2 }), item('b', 'tomaat')]
    expect(
      planGroceryAdds(items, [
        { title: 'Eieren', quantity: 4 },
        { title: 'Tomaten', quantity: 3 },
      ]).map((plan) => plan.kind),
    ).toEqual(['merge', 'merge'])
  })

  test('a checked item is bought, so it is not merged into', () => {
    const items = [item('a', 'eieren', { quantity: 10, done: true })]
    expect(planGroceryAdds(items, [{ title: 'Eieren', quantity: 6 }])).toEqual([{ kind: 'new' }])
  })

  test('an item typed before amounts keeps its title and is not merged into ("2 pak melk")', () => {
    const items = [item('a', '2 pak melk')]
    expect(planGroceryAdds(items, [{ title: 'Melk', quantity: 1, unit: 'pak' }])).toEqual([{ kind: 'new' }])
  })

  test('a name twice in one add goes on the list once', () => {
    expect(
      planGroceryAdds(
        [],
        [
          { title: 'Eieren', quantity: 2 },
          { title: 'Ei', quantity: 1 },
        ],
      ),
    ).toEqual([{ kind: 'new' }, { kind: 'merge', into: 'pending:0', from: { quantity: 2 }, to: { quantity: 3 } }])
  })

  test('merges add up one after another', () => {
    const items = [item('a', 'Melk', { quantity: 1, unit: 'l' })]
    const plans = planGroceryAdds(items, [
      { title: 'melk', quantity: 500, unit: 'ml' },
      { title: 'melk', quantity: 250, unit: 'ml' },
    ])
    expect(plans[1]).toEqual({
      kind: 'merge',
      into: 'a',
      from: { quantity: 1.5, unit: 'l' },
      to: { quantity: 1.75, unit: 'l' },
    })
  })
})

describe('planGroceryAdds with top-up lines (the week menu, APP-321)', () => {
  const item = (id: string, title: string, extra: Partial<GroceryListItem> = {}): GroceryListItem => ({
    id,
    title,
    done: false,
    ...extra,
  })

  test('an item with less grows to what the line asks; one with enough is covered', () => {
    const items = [item('a', 'Rode uien', { quantity: 3 }), item('b', 'Eieren', { quantity: 12 })]
    expect(
      planGroceryAdds(items, [
        { title: 'Rode uien', quantity: 5, topUp: true },
        { title: 'Eieren', quantity: 6, topUp: true },
      ]),
    ).toEqual([
      { kind: 'merge', into: 'a', from: { quantity: 3 }, to: { quantity: 5 } },
      { kind: 'covered', by: 'b', have: { quantity: 12 } },
    ])
  })

  test('a second run for the same week adds nothing', () => {
    const week = [
      { title: 'Rode paprika', quantity: 4, topUp: true },
      { title: 'Feta', quantity: 200, unit: 'g' as const, topUp: true },
      { title: 'Olijfolie', topUp: true },
    ]
    // The list after the first run: everything the week asked for.
    const after = [
      item('a', 'Rode paprika', { quantity: 4 }),
      item('b', 'Feta', { quantity: 200, unit: 'g' }),
      item('c', 'Olijfolie'),
    ]
    expect(planGroceryAdds(after, week).map((plan) => plan.kind)).toEqual(['covered', 'covered', 'covered'])
  })

  test('a meal planned since the first run adds only the difference', () => {
    const items = [item('a', 'Eieren', { quantity: 6 })]
    expect(planGroceryAdds(items, [{ title: 'Eieren', quantity: 10, topUp: true }])).toEqual([
      { kind: 'merge', into: 'a', from: { quantity: 6 }, to: { quantity: 10 } },
    ])
  })

  test('the need is measured in the item’s unit: 1,5 kg covers 800 g, 0,5 kg grows to 0,8', () => {
    expect(
      planGroceryAdds(
        [item('a', 'Aardappelen', { quantity: 1.5, unit: 'kg' })],
        [{ title: 'Aardappelen', quantity: 800, unit: 'g', topUp: true }],
      ),
    ).toEqual([{ kind: 'covered', by: 'a', have: { quantity: 1.5, unit: 'kg' } }])
    expect(
      planGroceryAdds(
        [item('a', 'Aardappelen', { quantity: 0.5, unit: 'kg' })],
        [{ title: 'Aardappelen', quantity: 800, unit: 'g', topUp: true }],
      ),
    ).toEqual([
      {
        kind: 'merge',
        into: 'a',
        from: { quantity: 0.5, unit: 'kg' },
        to: { quantity: 0.8, unit: 'kg' },
      },
    ])
  })

  test('a name already on the list never gets a second row, even when the units differ', () => {
    const items = [item('a', 'Tomatenblokjes', { quantity: 2, unit: 'blik' })]
    expect(planGroceryAdds(items, [{ title: 'Tomatenblokjes', quantity: 400, unit: 'g', topUp: true }])).toEqual([
      { kind: 'covered', by: 'a', have: { quantity: 2, unit: 'blik' } },
    ])
  })

  test('top-up lines for the same item ask together', () => {
    const items = [item('a', 'Eieren', { quantity: 6 })]
    expect(
      planGroceryAdds(items, [
        { title: 'Eieren', quantity: 4, topUp: true },
        { title: 'Eieren', quantity: 4, topUp: true },
      ]),
    ).toEqual([
      { kind: 'covered', by: 'a', have: { quantity: 6 } },
      { kind: 'merge', into: 'a', from: { quantity: 6 }, to: { quantity: 8 } },
    ])
  })

  test('a checked item is bought: the line is new', () => {
    const items = [item('a', 'Eieren', { quantity: 6, done: true })]
    expect(planGroceryAdds(items, [{ title: 'Eieren', quantity: 6, topUp: true }])).toEqual([{ kind: 'new' }])
  })

  test('a line without top-up still adds on top (the recipe sheet)', () => {
    const items = [item('a', 'Eieren', { quantity: 6 })]
    expect(planGroceryAdds(items, [{ title: 'Eieren', quantity: 6 }])).toEqual([
      { kind: 'merge', into: 'a', from: { quantity: 6 }, to: { quantity: 12 } },
    ])
  })
})

describe('combineGroceryLines', () => {
  test('the same item from several recipes is one line, amounts added up', () => {
    expect(
      combineGroceryLines([
        { title: 'Rode uien', quantity: 1 },
        { title: 'Feta', quantity: 200, unit: 'g' },
        { title: 'rode ui', quantity: 2 },
        { title: 'Olijfolie', quantity: 2, unit: 'el' },
        { title: 'Olijfolie', quantity: 1, unit: 'el' },
      ]),
    ).toEqual([
      { title: 'Rode uien', quantity: 3, from: [0, 2] },
      { title: 'Feta', quantity: 200, unit: 'g', from: [1] },
      { title: 'Olijfolie', quantity: 3, unit: 'el', from: [3, 4] },
    ])
  })

  test('units that do not add up stay apart; kilos and grams add up', () => {
    expect(
      combineGroceryLines([
        { title: 'Tomatenblokjes', quantity: 1, unit: 'blik' },
        { title: 'Tomatenblokjes', quantity: 400, unit: 'g' },
        { title: 'Gehakt', quantity: 0.5, unit: 'kg' },
        { title: 'Gehakt', quantity: 300, unit: 'g' },
      ]),
    ).toEqual([
      { title: 'Tomatenblokjes', quantity: 1, unit: 'blik', from: [0] },
      { title: 'Tomatenblokjes', quantity: 400, unit: 'g', from: [1] },
      { title: 'Gehakt', quantity: 0.8, unit: 'kg', from: [2, 3] },
    ])
  })
})

describe('week menu shares across open rows (APP-2039)', () => {
  const title = 'Kikkererwten'
  const unit = 'blik' as const
  const row = (mealId: string, quantity: number) => ({
    id: mealId, title, quantity, unit, done: false, meals: [{ mealId, quantity, unit }],
  })
  const monday = row('mon', 2)
  const thursday = row('thu', 2)
  const week = [{ title, quantity: 4, unit, topUp: true, meals: [...monday.meals, ...thursday.meals] }]

  test('both dinners are covered in either order, even with excess', () => {
    for (const items of [[monday, thursday], [thursday, monday], [row('mon', 3), thursday]]) {
      const { plans, shares } = planGroceryAddsWithShares(items, week)
      expect(plans[0].kind).toBe('covered')
      expect(shares.size).toBe(0)
    }
  })

  test('a line without a usable amount does not copy a meal from the other row', () => {
    const meals = [{ mealId: 'mon' }, { mealId: 'thu' }]
    for (const amount of [{}, { quantity: 400, unit: 'g' as const }]) {
      const line = { title, topUp: true, meals, ...amount }
      expect(planGroceryAddsWithShares([monday, thursday], [line]).shares.size).toBe(0)
    }
  })

  test('a measured line naming dinners without amounts uses the pick sheet split', () => {
    const partial = row('thu', 1)
    const line = { ...week[0], meals: [{ mealId: 'mon' }, { mealId: 'thu' }] }
    const { plans, shares } = planGroceryAddsWithShares([partial, monday], [line])
    expect(plans[0]).toMatchObject({ kind: 'merge', into: 'thu', to: { quantity: 2, unit } })
    expect(shares).toEqual(new Map([['thu', thursday.meals]]))
    const after = [{ ...partial, quantity: 2, meals: shares.get('thu') }, monday]
    const again = planGroceryAddsWithShares(after, [line])
    expect(again.plans[0]).toMatchObject({ kind: 'covered', have: { quantity: 4, unit } })
    expect(again.shares.size).toBe(0)
  })

  test('a split count stays unitless and does not count the previous dish', () => {
    const eggs = { title: 'Eieren', done: false, quantity: 1 }
    const meal = { mealId: 'thu', dish: 'new', quantity: 1 }
    const items = [
      { ...eggs, id: 'a', meals: [{ ...meal, dish: 'old' }] },
      { ...eggs, id: 'b', meals: [meal] },
    ]
    const line = { title: eggs.title, topUp: true, quantity: 2, meals: [{ ...meal, quantity: 2 }] }
    const { plans, shares } = planGroceryAddsWithShares(items, [line])
    expect(plans[0]).toMatchObject({ kind: 'merge', into: 'a', to: { quantity: 2 } })
    expect(shares.get('a')).toStrictEqual([...items[0].meals, meal])
  })

  test('the covered amount includes both kilograms and grams', () => {
    const items = [
      { id: 'a', title, done: false, quantity: 500, unit: 'g' as const,
        meals: [{ mealId: 'mon', quantity: 500, unit: 'g' as const }] },
      { id: 'b', title, done: false, quantity: 0.5, unit: 'kg' as const,
        meals: [{ mealId: 'mon', quantity: 0.5, unit: 'kg' as const }] },
    ]
    const line = { title, topUp: true, quantity: 1, unit: 'kg' as const,
      meals: [{ mealId: 'mon', quantity: 1, unit: 'kg' as const }] }
    expect(planGroceryAdds(items, [line])[0]).toMatchObject({
      kind: 'covered', have: { quantity: 1000, unit: 'g' },
    })
  })

  test('fractional grams add up before conversion to a rounded kilogram total', () => {
    const rows = [0.001, 0.4, 0.4, 0.2].map((quantity, index) => {
      const amount = { quantity, unit: index === 0 ? 'kg' as const : 'g' as const }
      return { title, id: String(index), done: false, ...amount, meals: [{ mealId: 'mon', ...amount }] }
    })
    const amount = { quantity: 0.002, unit: 'kg' as const }
    const line = { title, ...amount, topUp: true, meals: [{ mealId: 'mon', ...amount }] }
    expect(planGroceryAdds(rows, [line])[0]).toMatchObject({ kind: 'covered', have: amount })
    expect(planGroceryAdds([...rows].reverse(), [line])[0]).toMatchObject({
      kind: 'covered', have: { quantity: 2, unit: 'g' },
    })
  })

  test('a meal already named on a tin does not get tagged again on grams', () => {
    const amount = { quantity: 2, unit: 'g' as const }
    const grams = { ...monday, ...amount, meals: [{ mealId: 'mon', ...amount }] }
    const line = { ...amount, title, topUp: true, meals: [...grams.meals, { mealId: 'thu' }] }
    expect(planGroceryAddsWithShares([grams, thursday], [line]).shares.size).toBe(0)
  })

  test('new rows remember the split when the week names meals without amounts', () => {
    const line = { ...week[0], meals: [{ mealId: 'mon' }, { mealId: 'thu' }] }
    const { shares } = planGroceryAddsWithShares([], [line])
    expect(shares.get('pending:0')).toEqual(week[0].meals)
    const after = { ...monday, quantity: 4, meals: shares.get('pending:0') }
    expect(planGroceryAdds([after], [line])[0].kind).toBe('covered')
  })

  test('the target row and the other rows round together, in either order', () => {
    const grams = (quantity: number) => ({ mealId: 'mon', quantity, unit: 'g' as const })
    const kg = { id: 'kg', title, done: false, quantity: 0.003, unit: 'kg' as const, meals: [grams(1.5)] }
    const g = { id: 'g', title, done: false, quantity: 0.5, unit: 'g' as const, meals: [grams(0.5)] }
    const line = { title, quantity: 3, unit: 'g' as const, topUp: true, meals: [grams(3)] }
    for (const [first, second] of [[kg, g], [g, kg]]) {
      const { plans, shares } = planGroceryAddsWithShares([first, second], [line])
      const [plan] = plans
      expect(plan.kind).toBe('merge')
      if (plan.kind !== 'merge') throw new Error('Expected the missing gram')
      expect(plan.to.quantity).toBe(first === kg ? 0.004 : 1.5)
      expect(shares.get(first.id)).toEqual([grams(first === kg ? 2.5 : 1.5)])
      const after = [{ ...first, ...plan.to, meals: shares.get(first.id) }, second]
      const again = planGroceryAddsWithShares(after, [line])
      expect(again.plans[0].kind).toBe('covered')
      expect(again.shares.size).toBe(0)
    }
  })

  test('only the missing tin belongs on the first row and a repeat adds nothing', () => {
    const partial = row('thu', 1)
    const items = [monday, partial, { ...thursday, done: true }, row('other', 3),
      { ...row('grams', 400), unit: 'g' as const, meals: [{ mealId: 'thu', quantity: 400, unit: 'g' as const }] }]
    const { plans, shares } = planGroceryAddsWithShares(items, week)
    expect(plans[0]).toMatchObject({ kind: 'merge', into: 'mon', to: { quantity: 3, unit } })
    expect(shares).toEqual(new Map([['mon', [...monday.meals, ...partial.meals]]]))
    const after = [{ ...monday, quantity: 3, meals: shares.get('mon') }, partial]
    const repeat = planGroceryAddsWithShares(after, week)
    expect(repeat.plans[0].kind).toBe('covered')
    expect(repeat.shares.size).toBe(0)
  })
})

describe('meals on the list (APP-1990)', () => {
  const salmon = (meals?: GroceryListItem['meals']): GroceryListItem => ({
    id: 'a',
    title: 'Zalmfilet',
    quantity: 3,
    done: false,
    ...(meals ? { meals } : {}),
  })

  test("a second week's meals add up with the first week's", () => {
    const plans = planGroceryAdds(
      [salmon([{ mealId: 'week1', quantity: 3 }])],
      [{ title: 'Zalmfilet', quantity: 2, topUp: true, meals: [{ mealId: 'week2', quantity: 2 }] }],
    )
    expect(plans).toEqual([
      { kind: 'merge', into: 'a', from: { quantity: 3 }, to: { quantity: 5 } },
    ])
  })

  test('the same meals again add nothing, and more servings add the difference', () => {
    const item = salmon([{ mealId: 'week1', quantity: 3 }])
    const again = { title: 'Zalmfilet', quantity: 3, topUp: true, meals: [{ mealId: 'week1', quantity: 3 }] }
    expect(planGroceryAdds([item], [again])[0].kind).toBe('covered')
    expect(
      planGroceryAdds([item], [{ ...again, quantity: 4, meals: [{ mealId: 'week1', quantity: 4 }] }]),
    ).toEqual([{ kind: 'merge', into: 'a', from: { quantity: 3 }, to: { quantity: 4 } }])
  })

  test('a line without meals still tops up as before', () => {
    expect(
      planGroceryAdds([salmon()], [{ title: 'Zalmfilet', quantity: 2, topUp: true }])[0].kind,
    ).toBe('covered')
  })

  test('shares merge by meal, and the note names each meal once', () => {
    const shares = mergeMealShares(
      [{ mealId: 'a', quantity: 1, label: 'Curry · Mon' }],
      [{ mealId: 'a', quantity: 2, label: 'Curry · Mon' }, { mealId: 'b', quantity: 1, label: 'Dal · Tue' }],
      'add',
    )
    expect(shares).toEqual([
      { mealId: 'a', quantity: 3, label: 'Curry · Mon' },
      { mealId: 'b', quantity: 1, label: 'Dal · Tue' },
    ])
    expect(mergeMealShares(shares, [{ mealId: 'a', quantity: 1 }], 'replace')).toEqual([
      { mealId: 'b', quantity: 1, label: 'Dal · Tue' },
      { mealId: 'a', quantity: 1 },
    ])
    expect(mealSharesNote(shares)).toBe('Curry · Mon, Dal · Tue')
    expect(mealSharesNote([])).toBeUndefined()
  })

  test('a meal naming an item without an amount keeps its measured share', () => {
    expect(mergeMealShares([{ mealId: 'a', quantity: 2 }], [{ mealId: 'a' }], 'add')).toEqual([
      { mealId: 'a', quantity: 2 },
    ])
    expect(mergeMealShares([{ mealId: 'a' }], [{ mealId: 'a', quantity: 2 }], 'add')).toEqual([
      { mealId: 'a', quantity: 2 },
    ])
    // Two rows of one meal, "2 eggs" and "eggs", go on as 2 eggs that meal
    // asked for, so the same week again is covered.
    const rows = [
      { title: 'Eieren', quantity: 2, topUp: true, meals: [{ mealId: 'a', quantity: 2 }] },
      { title: 'Eieren', topUp: true, meals: [{ mealId: 'a' }] },
    ]
    const { shares } = planGroceryAddsWithShares([], rows)
    expect(shares.get('pending:0')).toEqual([{ mealId: 'a', quantity: 2 }])
    const after = { id: 'e', title: 'Eieren', quantity: 2, done: false, meals: shares.get('pending:0') }
    expect(planGroceryAdds([after], rows).map((plan) => plan.kind)).toEqual(['covered', 'covered'])
  })
})

describe('shares landing on an item (APP-1990)', () => {
  test('an amountless line records no share on an item typed by hand', () => {
    expect(sharesOnto(undefined, [{ mealId: 'a' }], 'add')).toBeUndefined()
    expect(sharesOnto([], [{ mealId: 'a' }], 'replace')).toEqual([])
  })

  test('it does on an item a meal already wants, and a measured one always does', () => {
    expect(sharesOnto([{ mealId: 'a' }], [{ mealId: 'b' }], 'replace')).toEqual([
      { mealId: 'a' },
      { mealId: 'b' },
    ])
    expect(sharesOnto(undefined, [{ mealId: 'a', quantity: 1 }], 'add')).toEqual([
      { mealId: 'a', quantity: 1 },
    ])
  })

})

describe('covered lines (APP-1990)', () => {
  test('two rows of one meal ask together, and asking again adds nothing', () => {
    const egg = { id: 'e', title: 'Eieren', quantity: 1, done: false }
    const rows = [
      { title: 'Eieren', quantity: 2, topUp: true, meals: [{ mealId: 'a', quantity: 2 }] },
      { title: 'Eieren', quantity: 4, topUp: true, meals: [{ mealId: 'a', quantity: 4 }] },
    ]
    expect(planGroceryAdds([egg], rows)).toEqual([
      { kind: 'merge', into: 'e', from: { quantity: 1 }, to: { quantity: 3 } },
      { kind: 'merge', into: 'e', from: { quantity: 3 }, to: { quantity: 7 } },
    ])
    const after = { ...egg, quantity: 7, meals: [{ mealId: 'a', quantity: 6 }] }
    expect(planGroceryAdds([after], rows).map((plan) => plan.kind)).toEqual([
      'covered',
      'covered',
    ])
  })

  test('a row with a meal without an amount still counts toward a later row of its other meal', () => {
    // Meal a names eggs without an amount; meal b asks 5 in the combined row
    // (the pick sheet gives it the row's amount) and 4 in a row of its own.
    const item = {
      id: 'e',
      title: 'Eieren',
      quantity: 5,
      done: false,
      meals: [{ mealId: 'a' }, { mealId: 'b', quantity: 5 }],
    }
    const rows = [
      {
        title: 'Eieren',
        quantity: 5,
        topUp: true,
        meals: [{ mealId: 'a' }, { mealId: 'b', quantity: 5 }],
      },
      { title: 'Eieren', quantity: 4, topUp: true, meals: [{ mealId: 'b', quantity: 4 }] },
    ]
    const { plans, shares } = planGroceryAddsWithShares([item], rows)
    expect(plans).toEqual([
      { kind: 'covered', by: 'e', have: { quantity: 5 } },
      { kind: 'merge', into: 'e', from: { quantity: 5 }, to: { quantity: 9 } },
    ])
    expect(shares.get('e')).toEqual([{ mealId: 'a' }, { mealId: 'b', quantity: 9 }])
    // The same rows again add nothing.
    const after = { ...item, quantity: 9, meals: shares.get('e') }
    expect(planGroceryAdds([after], rows).map((plan) => plan.kind)).toEqual([
      'covered',
      'covered',
    ])
  })

  test('a row added on top keeps its part of the share when a later row tops up its meal', () => {
    const item = {
      id: 'e',
      title: 'Eieren',
      quantity: 2,
      done: false,
      meals: [{ mealId: 'a', quantity: 2 }],
    }
    const { plans, shares } = planGroceryAddsWithShares(
      [item],
      [
        { title: 'Eieren', quantity: 2, meals: [{ mealId: 'a', quantity: 2 }] },
        { title: 'Eieren', quantity: 4, topUp: true, meals: [{ mealId: 'a', quantity: 4 }] },
      ],
    )
    expect(plans.map((plan) => plan.kind === 'merge' && plan.to.quantity)).toEqual([4, 6])
    expect(shares.get('e')).toEqual([{ mealId: 'a', quantity: 6 }])
    // The week asked again, as top-ups, adds nothing.
    const after = { ...item, quantity: 6, meals: shares.get('e') }
    const again = [
      { title: 'Eieren', quantity: 2, topUp: true, meals: [{ mealId: 'a', quantity: 2 }] },
      { title: 'Eieren', quantity: 4, topUp: true, meals: [{ mealId: 'a', quantity: 4 }] },
    ]
    expect(planGroceryAdds([after], again).map((plan) => plan.kind)).toEqual([
      'covered',
      'covered',
    ])
  })

  test('a covered line keeps the share a meal has, and records only new meals', () => {
    const [plan] = planGroceryAdds(
      [
        {
          id: 'x',
          title: 'Spaghetti',
          quantity: 300,
          unit: 'g',
          done: false,
          meals: [{ mealId: 'wed', quantity: 300, unit: 'g' }],
        },
      ],
      [
        {
          title: 'Spaghetti',
          quantity: 150,
          unit: 'g',
          topUp: true,
          meals: [{ mealId: 'wed', quantity: 150, unit: 'g' }],
        },
      ],
    )
    expect(plan.kind).toBe('covered')
  })
})

describe('taking a meal off its groceries (APP-2021)', () => {
  const A = mealDish({ recipeId: 'puttanesca' })
  const B = mealDish({ recipeId: 'curry' })

  test.each([
    ['as much', 2, 4],
    ['less', 1, 3],
    ['more', 3, 5],
  ])('the dish a meal was swapped for asks %s on top of the old dish', (_, asked, total) => {
    const eggs: GroceryListItem = {
      id: 'e',
      title: 'Eieren',
      done: false,
      quantity: 2,
      meals: [{ mealId: 'wed', dish: A, quantity: 2 }],
    }
    const { plans, shares } = planGroceryAddsWithShares(
      [eggs],
      [{ title: 'Eieren', quantity: asked, topUp: true, meals: [{ mealId: 'wed', dish: B, quantity: asked }] }],
    )
    expect(plans[0]).toMatchObject({ kind: 'merge', to: { quantity: total } })
    const meals = shares.get('e')
    expect(meals).toEqual([
      { mealId: 'wed', dish: A, quantity: 2 },
      { mealId: 'wed', dish: B, quantity: asked },
    ])
    // Taking the old dish off leaves what the new one asked.
    const removal = withoutMeal({ ...eggs, quantity: total, meals }, 'wed', A, true)
    expect(removal).toMatchObject({ kind: 'keep', amount: { quantity: asked } })
  })

  test('a dish is its Recipe, else its quick meal, else none', () => {
    expect(A).toBe('recipe:puttanesca')
    expect(mealDish({ mealEntryId: 'toast' })).toBe('entry:toast')
    expect(mealDish({})).toBe('none')
  })

  test("a share is the meal's only for the dish it was for; an old share for any", () => {
    expect(isShareOf({ mealId: 'wed', dish: A }, 'wed', A)).toBe(true)
    expect(isShareOf({ mealId: 'wed', dish: A }, 'wed', B)).toBe(false)
    expect(isShareOf({ mealId: 'wed' }, 'wed', B)).toBe(true)
    expect(isShareOf({ mealId: 'thu', dish: A }, 'wed', A)).toBe(false)
  })

  test('an item only this meal made goes', () => {
    const item: GroceryListItem = {
      id: 's',
      title: 'Spaghetti',
      done: false,
      quantity: 300,
      unit: 'g',
      meals: [{ mealId: 'wed', dish: A, quantity: 300, unit: 'g' }],
    }
    const removal = withoutMeal(item, 'wed', A, true)
    expect(removal?.kind).toBe('delete')
    expect(removal && mealRemovalChange(item, removal)).toEqual({ kind: 'remove' })
    // Swapped since: these are the old dish's, not the new one's.
    expect(withoutMeal(item, 'wed', B, true)).toBeNull()
  })

  test("a shared item shrinks by this meal's amount and keeps the other share", () => {
    const item: GroceryListItem = {
      id: 'k',
      title: 'Kikkererwten',
      done: false,
      quantity: 4,
      unit: 'blik',
      meals: [
        { mealId: 'mon', quantity: 2, unit: 'blik' },
        { mealId: 'thu', quantity: 2, unit: 'blik' },
      ],
    }
    const removal = withoutMeal(item, 'thu', B, true)
    expect(removal).toMatchObject({
      kind: 'keep',
      amount: { quantity: 2, unit: 'blik' },
      meals: [{ mealId: 'mon' }],
    })
    expect(removal && mealRemovalChange(item, removal)).toEqual({
      kind: 'less',
      to: { quantity: 2, unit: 'blik' },
    })
  })

  test('an item the person added to shrinks but never goes', () => {
    const item: GroceryListItem = {
      id: 'e',
      title: 'Eieren',
      done: false,
      quantity: 7,
      meals: [{ mealId: 'wed', quantity: 6 }],
    }
    expect(withoutMeal(item, 'wed', A, false)).toMatchObject({
      kind: 'keep',
      amount: { quantity: 1 },
      meals: [],
    })
    // Brought down by hand to what the meal asked: nothing left to take.
    const down = { ...item, quantity: 6 }
    const removal = withoutMeal(down, 'wed', A, false)
    expect(removal).toMatchObject({ kind: 'keep', amount: { quantity: 6 } })
    expect(removal && mealRemovalChange(down, removal)).toBeNull()
  })

  test('a share in a unit the item no longer adds up with takes nothing off', () => {
    const item: GroceryListItem = {
      id: 't',
      title: 'Tomaten',
      done: false,
      quantity: 2,
      unit: 'blik',
      meals: [
        { mealId: 'wed', quantity: 400, unit: 'g' },
        { mealId: 'thu', quantity: 1, unit: 'blik' },
      ],
    }
    const removal = withoutMeal(item, 'wed', A, true)
    expect(removal).toMatchObject({ kind: 'keep', amount: { quantity: 2, unit: 'blik' } })
    expect(removal && mealRemovalChange(item, removal)).toBeNull()
  })

  test("an amountless share takes the item only when it was the meal's alone", () => {
    const oil: GroceryListItem = {
      id: 'o',
      title: 'Olijfolie',
      done: false,
      meals: [{ mealId: 'wed' }, { mealId: 'thu' }],
    }
    const removal = withoutMeal(oil, 'wed', A, true)
    expect(removal).toMatchObject({ kind: 'keep', meals: [{ mealId: 'thu' }] })
    expect(removal && mealRemovalChange(oil, removal)).toBeNull()
    expect(withoutMeal({ ...oil, meals: [{ mealId: 'wed' }] }, 'wed', A, true)?.kind).toBe(
      'delete',
    )
  })

  test('an amountless share keeps an item another meal measured (APP-2023)', () => {
    const tins: GroceryListItem = {
      id: 't',
      title: 'Tomaten',
      done: false,
      quantity: 2,
      unit: 'blik',
      meals: [
        { mealId: 'wed', dish: A, quantity: 2, unit: 'blik' },
        { mealId: 'thu', dish: B },
      ],
    }
    const removal = withoutMeal(tins, 'wed', A, true)
    expect(removal).toMatchObject({
      kind: 'keep',
      amount: { quantity: 2, unit: 'blik' },
      meals: [{ mealId: 'thu' }],
    })
    expect(removal && mealRemovalChange(tins, removal)).toBeNull()
  })

  test('a share whose meal departed neither keeps the item nor stays on it (APP-2023)', () => {
    const oil: GroceryListItem = {
      id: 'o',
      title: 'Olijfolie',
      done: false,
      meals: [
        { mealId: 'wed', dish: A },
        { mealId: 'thu', dish: B },
      ],
    }
    const gone = (share: { mealId: string }) => share.mealId === 'wed'
    const removal = withoutMeal(oil, 'thu', B, true, gone)
    expect(removal?.kind).toBe('delete')
    expect(removal && mealRemovalChange(oil, removal)).toEqual({ kind: 'remove' })
    // Measured: the departed share no longer holds the amount up, and leaves the item.
    const eggs: GroceryListItem = {
      id: 'e',
      title: 'Eieren',
      done: false,
      quantity: 6,
      meals: [
        { mealId: 'wed', dish: A, quantity: 4 },
        { mealId: 'thu', dish: B, quantity: 2 },
        { mealId: 'fri', dish: B, quantity: 2 },
      ],
    }
    // Its amount goes with it, so Friday's is all that is left.
    expect(withoutMeal(eggs, 'thu', B, true, gone)).toMatchObject({
      kind: 'keep',
      amount: { quantity: 2 },
      meals: [{ mealId: 'fri' }],
    })
  })

  test('two dinners removed before either takes its groceries off: the first takes both amounts (APP-2023)', () => {
    const eggs: GroceryListItem = {
      id: 'e',
      title: 'Eieren',
      done: false,
      quantity: 4,
      meals: [
        { mealId: 'wed', dish: A, quantity: 2 },
        { mealId: 'thu', dish: B, quantity: 2 },
      ],
    }
    const gone = (share: { mealId: string }) => share.mealId === 'wed'
    expect(withoutMeal(eggs, 'thu', B, true, gone)?.kind).toBe('delete')
    // Not made for meals: what the person had stays.
    const own = withoutMeal({ ...eggs, quantity: 5 }, 'thu', B, false, gone)
    expect(own).toMatchObject({ kind: 'keep', amount: { quantity: 1 }, meals: [] })
  })

  test('the groceries offered after a replace are the dish the server replaced (APP-2023)', () => {
    const shown = { id: 'wed', dish: A, title: 'Puttanesca' }
    expect(replacedMeal(null)).toBeNull()
    const was = replacedMeal({ title: 'Curry', recipeId: 'curry' })
    expect(was).toEqual({ dish: B, title: 'Curry' })
    // Someone swapped it to curry first: curry's groceries, not puttanesca's.
    expect(offerAfterReplace(shown, 'entry:toast', was)).toEqual({ id: 'wed', dish: B, title: 'Curry' })
    // The write replaced nothing (another member removed the meal): nothing to offer.
    expect(offerAfterReplace(shown, 'entry:toast', null)).toBeNull()
    // The dish did not change, or nothing was shown: nothing to offer.
    expect(offerAfterReplace(shown, B, was)).toBeNull()
    expect(offerAfterReplace(undefined, B, was)).toBeNull()
  })

  test('after Choose yourself, Pick offers the dish before Kies unless a member swapped between (APP-2023)', () => {
    const handed = { id: 'wed', dish: A, title: 'Puttanesca' }
    const kies = 'entry:soup'
    // Pick's write found the Kies dish: the dish before Kies is offered.
    expect(offerAfterHandover(handed, kies, 'entry:toast', { dish: kies, title: 'Soup' })).toBe(handed)
    // Picked the old dish back: nothing to offer.
    expect(offerAfterHandover(handed, kies, A, { dish: kies, title: 'Soup' })).toBeNull()
    // A member swapped the soup for curry meanwhile: the curry's groceries.
    expect(offerAfterHandover(handed, kies, 'entry:toast', { dish: B, title: 'Curry' })).toEqual({
      id: 'wed',
      dish: B,
      title: 'Curry',
    })
    // A member removed the meal meanwhile: nothing was replaced.
    expect(offerAfterHandover(handed, kies, 'entry:toast', null)).toBeNull()
  })

  test("a swapped meal's new dish gets a share beside the old dish's", () => {
    const old = [{ mealId: 'wed', dish: A, quantity: 300, unit: 'g' as const }]
    const next = [{ mealId: 'wed', dish: B, quantity: 2, unit: 'g' as const }]
    expect(mergeMealShares(old, next, 'add')).toEqual([...old, ...next])
    expect(mergeMealShares(old, next, 'replace')).toEqual([...old, ...next])
    expect(newShares(old, next)).toEqual(next)
  })
})

describe('a covered line in a unit the item does not add up with (APP-2023)', () => {
  test('records its meal without claiming part of the item', () => {
    const { plans, shares } = planGroceryAddsWithShares(
      [
        {
          id: 't',
          title: 'Tomaten',
          quantity: 2,
          unit: 'blik',
          done: false,
          meals: [{ mealId: 'wed', dish: 'recipe:a', quantity: 2, unit: 'blik' }],
        },
      ],
      [
        {
          title: 'Tomaten',
          quantity: 400,
          unit: 'g',
          topUp: true,
          meals: [{ mealId: 'thu', dish: 'recipe:b', label: 'Curry', quantity: 400, unit: 'g' }],
        },
      ],
    )
    expect(plans.map((plan) => plan.kind)).toEqual(['covered'])
    expect(shares.get('t')).toEqual([
      { mealId: 'wed', dish: 'recipe:a', quantity: 2, unit: 'blik' },
      { mealId: 'thu', dish: 'recipe:b', label: 'Curry' },
    ])
  })

  test('on an item typed by hand records nothing', () => {
    const { plans, shares } = planGroceryAddsWithShares(
      [{ id: 't', title: 'Tomaten', quantity: 2, unit: 'blik', done: false }],
      [{ title: 'Tomaten', quantity: 400, unit: 'g', topUp: true, meals: [{ mealId: 'thu', quantity: 400, unit: 'g' }] }],
    )
    expect(plans.map((plan) => plan.kind)).toEqual(['covered'])
    expect(shares.size).toBe(0)
  })
})

describe('an amountless line on an item with an amount (APP-2020)', () => {
  test('records its meal without claiming part of the item', () => {
    const { plans, shares } = planGroceryAddsWithShares(
      [
        {
          id: 't',
          title: 'Olijfolie',
          quantity: 1,
          unit: 'fles',
          done: false,
          meals: [{ mealId: 'a', quantity: 1, unit: 'fles' }],
        },
      ],
      [
        {
          title: 'Olijfolie',
          topUp: true,
          meals: [{ mealId: 'b', dish: 'recipe:curry', label: 'Curry', quantity: 2, unit: 'el' as const }],
        },
      ],
    )
    expect(plans.map((plan) => plan.kind)).toEqual(['covered'])
    expect(shares.get('t')).toEqual([
      { mealId: 'a', quantity: 1, unit: 'fles' },
      { mealId: 'b', dish: 'recipe:curry', label: 'Curry' },
    ])
  })
})
