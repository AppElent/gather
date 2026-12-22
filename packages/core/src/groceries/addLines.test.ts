import { describe, expect, test } from 'vitest'
import {
  addGroceryAmounts,
  combineGroceryLines,
  type GroceryListItem,
  mealSharesNote,
  mergeMealShares,
  planGroceryAdds,
  readIngredientLine,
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

  test('taking the only meal off deletes the item; a shared item keeps the rest', () => {
    const spaghetti: GroceryListItem = {
      id: 's',
      title: 'Spaghetti',
      quantity: 300,
      unit: 'g',
      done: false,
      meals: [{ mealId: 'wed', quantity: 300, unit: 'g', label: 'Puttanesca · Wed' }],
    }
    expect(withoutMeal(spaghetti, 'wed')?.kind).toBe('delete')
    expect(withoutMeal(spaghetti, 'thu')).toBeNull()

    const chickpeas: GroceryListItem = {
      id: 'c',
      title: 'Kikkererwten',
      quantity: 4,
      unit: 'blik',
      done: false,
      meals: [
        { mealId: 'mon', quantity: 2, unit: 'blik', label: 'Curry · Mon' },
        { mealId: 'thu', quantity: 2, unit: 'blik', label: 'Curry · Thu' },
      ],
    }
    expect(withoutMeal(chickpeas, 'thu')).toEqual({
      kind: 'keep',
      share: chickpeas.meals?.[1],
      amount: { quantity: 2, unit: 'blik' },
      meals: [chickpeas.meals?.[0]],
    })
  })

  test('what the person added by hand stays when the meal goes', () => {
    const item: GroceryListItem = {
      id: 'm',
      title: 'Melk',
      quantity: 3,
      done: false,
      meals: [{ mealId: 'wed', quantity: 1 }],
    }
    expect(withoutMeal(item, 'wed')).toMatchObject({ kind: 'keep', amount: { quantity: 2 }, meals: [] })
  })

  test('a share in kilos comes off an item in grams', () => {
    const item: GroceryListItem = {
      id: 'r',
      title: 'Rijst',
      quantity: 1500,
      unit: 'g',
      done: false,
      meals: [
        { mealId: 'a', quantity: 1, unit: 'kg' },
        { mealId: 'b', quantity: 500, unit: 'g' },
      ],
    }
    expect(withoutMeal(item, 'a')).toMatchObject({ kind: 'keep', amount: { quantity: 500, unit: 'g' } })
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

  test('an item only amountless meals still want is one of it again', () => {
    expect(
      withoutMeal(
        {
          id: 'x',
          title: 'Eieren',
          quantity: 3,
          done: false,
          meals: [{ mealId: 'a' }, { mealId: 'b', quantity: 3 }],
        },
        'b',
      ),
    ).toMatchObject({ kind: 'keep', amount: {}, meals: [{ mealId: 'a' }] })
  })
})

describe('amounts the person typed (APP-1990)', () => {
  test('an item the person typed or added to only loses the share', () => {
    expect(
      withoutMeal(
        { id: 'x', title: 'Ui', quantity: 2, done: false, meals: [{ mealId: 'b' }] },
        'b',
        false,
      ),
    ).toMatchObject({ kind: 'keep', amount: { quantity: 2 }, meals: [] })
    expect(
      withoutMeal(
        {
          id: 'x',
          title: 'Ui',
          quantity: 5,
          done: false,
          meals: [{ mealId: 'a', quantity: 3 }],
        },
        'a',
        false,
      ),
    ).toMatchObject({ kind: 'keep', amount: { quantity: 5 }, meals: [] })
    expect(
      withoutMeal({ id: 'x', title: 'Ui', done: false, meals: [{ mealId: 'b' }] }, 'b')?.kind,
    ).toBe('delete')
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
