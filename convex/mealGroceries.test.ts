import { mealDish } from '@gather/core/groceries'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import {
  alice,
  carol,
  seedGroup,
  seedMember,
  testConvex,
  testConvexWithLimits,
} from '../test/convexHarness'
import { api } from './_generated/api'
import type { Id } from './_generated/dataModel'

/**
 * The grocery list remembers which planned meal asked for what (APP-1990):
 * the week menu's lines carry their meals, and a second week adds up with
 * the first instead of being covered by it.
 */

const SLUG = 'home'
const WED = '2027-01-06'
const THU = '2027-01-07'
/** The dish Wednesday's meal holds, as its shares record it (APP-2021). */
const PUTTANESCA = expect.stringMatching(/^recipe:/)

async function seed({ limits = false }: { limits?: boolean } = {}) {
  const t = limits ? testConvexWithLimits() : testConvex()
  const ids = await t.run(async (ctx) => {
    const aliceId = await ctx.db.insert('users', {
      clerkId: alice.subject,
      name: alice.name,
      email: alice.email,
    })
    const carolId = await ctx.db.insert('users', {
      clerkId: carol.subject,
      name: carol.name,
      email: carol.email,
    })
    const home = await seedGroup(ctx, { name: 'Home', slug: SLUG })
    const other = await seedGroup(ctx, { name: 'Other', slug: 'other' })
    await seedMember(ctx, home, aliceId, 'admin')
    await seedMember(ctx, other, carolId, 'admin')
    const list = await ctx.db.insert('taskLists', {
      groupId: home,
      name: 'Boodschappen',
      provider: 'local',
      order: 0,
    })
    await ctx.db.patch(home, { groceryListId: list })
    const recipe = (title: string) =>
      ctx.db.insert('recipes', {
        groupId: home,
        sharedGroupIds: [],
        createdByUserId: aliceId,
        title,
        ingredients: [],
        steps: [],
        tags: [],
        servings: 2,
        nutrition: {},
        nutritionSource: 'manual',
      })
    const puttanesca = await recipe('Pasta puttanesca')
    const curry = await recipe('Curry')
    const meal = (date: string, recipeId: Id<'recipes'>, title: string) =>
      ctx.db.insert('plannedDinners', {
        groupId: home,
        date,
        slot: 'dinner',
        recipeId,
        title,
      })
    const wed = await meal(WED, puttanesca, 'Pasta puttanesca')
    const thu = await meal(THU, curry, 'Curry')
    const mon = await meal('2027-01-04', curry, 'Curry')
    const foreign = await ctx.db.insert('plannedDinners', {
      groupId: other,
      date: WED,
      slot: 'dinner',
      title: 'Soup',
    })
    return { list, wed, thu, mon, foreign, puttanesca, curry }
  })
  return { t, as: t.withIdentity(alice), ...ids }
}

async function rows(t: Awaited<ReturnType<typeof seed>>['t'], list: Id<'taskLists'>) {
  return await t.run((ctx) =>
    ctx.db
      .query('tasks')
      .withIndex('by_list', (q) => q.eq('listId', list))
      .collect(),
  )
}

/** The week menu's sheet for Wednesday's puttanesca and two curries. */
async function addWeek(seeded: Awaited<ReturnType<typeof seed>>) {
  const { as, list, wed, thu, mon } = seeded
  return await as.mutation(api.groceryLines.add, {
    groupSlug: SLUG,
    listId: list,
    source: 'Week menu',
    lines: [
      {
        title: 'Spaghetti',
        quantity: 300,
        unit: 'g',
        topUp: true,
        source: 'Pasta puttanesca · Wed',
        meals: [{ mealId: wed, quantity: 300, unit: 'g', label: 'Pasta puttanesca · Wed' }],
      },
      {
        title: 'Kikkererwten',
        quantity: 4,
        unit: 'blik',
        topUp: true,
        source: 'Curry Mon, Curry Thu',
        meals: [
          { mealId: mon, quantity: 2, unit: 'blik', label: 'Curry · Mon' },
          { mealId: thu, quantity: 2, unit: 'blik', label: 'Curry · Thu' },
        ],
      },
    ],
  })
}

describe('groceries remember their meals (APP-1990)', () => {
  test('the list remembers which meal asked for what, with a note naming them', async () => {
    const seeded = await seed()
    expect(await addWeek(seeded)).toEqual({ added: 2, merged: 0, covered: 0 })
    const [spaghetti, chickpeas] = await rows(seeded.t, seeded.list)
    expect(spaghetti).toMatchObject({
      quantity: 300,
      notes: 'Pasta puttanesca · Wed',
      mealShares: [{ mealId: seeded.wed, quantity: 300, unit: 'g' }],
    })
    expect(chickpeas).toMatchObject({ quantity: 4, notes: 'Curry · Mon, Curry · Thu' })
    // The same week again changes nothing.
    expect(await addWeek(seeded)).toEqual({ added: 0, merged: 0, covered: 2 })
  })

  test('only shares on the chosen list cover the week across rows (APP-2039)', async () => {
    const seeded = await seed()
    const { t, list, thu } = seeded
    await addWeek(seeded)
    const [, chickpeas] = await rows(t, list)
    const [monShare, thuShare] = chickpeas.mealShares ?? []
    await t.run(async (ctx) => {
      const { _id, _creationTime, ...item } = chickpeas
      const group = await ctx.db.get(list)
      if (!group) throw new Error('Missing grocery list')
      const other = await ctx.db.insert('taskLists', {
        groupId: group.groupId, name: 'Other', provider: 'local', order: 2,
      })
      await ctx.db.insert('tasks', { ...item, listId: other })
      await ctx.db.patch(_id, { quantity: 2, mealShares: [monShare] })
      await ctx.db.insert('tasks', {
        ...item, order: 3, quantity: 1, mealShares: [{ ...thuShare, quantity: 1 }],
      })
    })
    expect((await addWeek(seeded)).merged).toBe(1)
    expect((await addWeek(seeded)).merged).toBe(0)
    const tins = (await rows(t, list)).filter((row) => row.title === chickpeas.title)
    expect(tins.reduce((sum, row) => sum + (row.quantity ?? 0), 0)).toBe(4)
    const shares = tins.flatMap((row) => row.mealShares ?? [])
    expect(shares.filter((share) => share.mealId === thu)
      .reduce((sum, share) => sum + (share.quantity ?? 0), 0)).toBe(2)
  })

  test("a second week's groceries add up with the first week's", async () => {
    const seeded = await seed()
    await addWeek(seeded)
    const { as, list, t } = seeded
    const group = await t.run(async (ctx) => (await ctx.db.get(list))?.groupId)
    const week2 = await t.run((ctx) =>
      ctx.db.insert('plannedDinners', {
        groupId: group as Id<'groups'>,
        date: '2027-01-13',
        slot: 'dinner',
        title: 'Pasta',
      }),
    )
    const result = await as.mutation(api.groceryLines.add, {
      groupSlug: SLUG,
      listId: list,
      lines: [
        {
          title: 'Spaghetti',
          quantity: 250,
          unit: 'g',
          topUp: true,
          meals: [{ mealId: week2, quantity: 250, unit: 'g', label: 'Pasta · Wed' }],
        },
      ],
    })
    expect(result).toEqual({ added: 0, merged: 1, covered: 0 })
    const spaghetti = (await rows(t, list)).find((row) => row.title === 'Spaghetti')
    expect(spaghetti).toMatchObject({
      quantity: 550,
      notes: 'Pasta puttanesca · Wed, Pasta · Wed',
    })
  })

  test('a meal of another Group is no share', async () => {
    const seeded = await seed()
    await seeded.as.mutation(api.groceryLines.add, {
      groupSlug: SLUG,
      listId: seeded.list,
      lines: [
        {
          title: 'Brood',
          topUp: true,
          meals: [{ mealId: seeded.foreign, label: 'Soup' }],
        },
      ],
    })
    const [bread] = await rows(seeded.t, seeded.list)
    expect(bread.mealShares).toBeUndefined()
  })

  test('two rows of one meal both count, and the week again adds nothing', async () => {
    const seeded = await seed()
    const { as, t, list, wed } = seeded
    await as.mutation(api.groceryLines.add, {
      groupSlug: SLUG,
      listId: list,
      lines: [{ title: 'Eieren', quantity: 1 }],
    })
    const lines = [2, 4].map((quantity) => ({
      title: 'Eieren',
      quantity,
      topUp: true,
      meals: [{ mealId: wed, quantity }],
    }))
    await as.mutation(api.groceryLines.add, { groupSlug: SLUG, listId: list, lines })
    const [eggs] = await rows(t, list)
    expect(eggs.quantity).toBe(7)
    expect(eggs.mealShares).toEqual([
      { mealId: wed, dish: PUTTANESCA, quantity: 6, labeledAt: expect.any(Number) },
    ])
    expect(
      await as.mutation(api.groceryLines.add, { groupSlug: SLUG, listId: list, lines }),
    ).toEqual({ added: 0, merged: 0, covered: 2 })
  })

  test('two rows of one meal for a new item record both', async () => {
    const seeded = await seed()
    const { as, t, list, wed } = seeded
    const lines = [2, 4].map((quantity) => ({
      title: 'Eieren',
      quantity,
      topUp: true,
      meals: [{ mealId: wed, quantity }],
    }))
    await as.mutation(api.groceryLines.add, { groupSlug: SLUG, listId: list, lines })
    const [eggs] = await rows(t, list)
    expect(eggs.quantity).toBe(6)
    expect(eggs.mealShares).toEqual([
      { mealId: wed, dish: PUTTANESCA, quantity: 6, labeledAt: expect.any(Number) },
    ])
    expect(
      await as.mutation(api.groceryLines.add, { groupSlug: SLUG, listId: list, lines }),
    ).toEqual({ added: 0, merged: 0, covered: 2 })
  })

  test('a meal in a combined row and a row of its own adds up per meal', async () => {
    const seeded = await seed()
    const { as, t, list, wed, thu } = seeded
    const lines = [
      {
        title: 'Eieren',
        quantity: 6,
        topUp: true,
        meals: [
          { mealId: wed, quantity: 4 },
          { mealId: thu, quantity: 2 },
        ],
      },
      { title: 'Eieren', quantity: 2, topUp: true, meals: [{ mealId: wed, quantity: 2 }] },
    ]
    await as.mutation(api.groceryLines.add, { groupSlug: SLUG, listId: list, lines })
    const [eggs] = await rows(t, list)
    expect(eggs.quantity).toBe(8)
    expect(eggs.mealShares).toEqual([
      { mealId: wed, quantity: 6, dish: PUTTANESCA, labeledAt: expect.any(Number) },
      { mealId: thu, quantity: 2, dish: PUTTANESCA, labeledAt: expect.any(Number) },
    ])
    expect(
      await as.mutation(api.groceryLines.add, { groupSlug: SLUG, listId: list, lines }),
    ).toEqual({ added: 0, merged: 0, covered: 2 })
    expect((await rows(t, list))[0].quantity).toBe(8)
  })

  test('a covered row asking for less leaves the meal’s share as it was', async () => {
    const seeded = await seed()
    await addWeek(seeded)
    const { as, t, list, wed } = seeded
    expect(
      await as.mutation(api.groceryLines.add, {
        groupSlug: SLUG,
        listId: list,
        lines: [
          {
            title: 'Spaghetti',
            quantity: 150,
            unit: 'g',
            topUp: true,
            meals: [{ mealId: wed, quantity: 150, unit: 'g' }],
          },
        ],
      }),
    ).toEqual({ added: 0, merged: 0, covered: 1 })
    const spaghetti = (await rows(t, list)).find((row) => row.title === 'Spaghetti')
    expect(spaghetti?.mealShares).toEqual([
      {
        mealId: wed,
        dish: PUTTANESCA,
        quantity: 300,
        unit: 'g',
        label: 'Pasta puttanesca · Wed',
        labeledAt: expect.any(Number),
      },
    ])
  })
})

describe('taking a dinner off asks which groceries go (APP-2021)', () => {
  async function dishOf(seeded: Awaited<ReturnType<typeof seed>>, id: Id<'plannedDinners'>) {
    const meal = await seeded.t.run((ctx) => ctx.db.get(id))
    return mealDish({ recipeId: meal?.recipeId, mealEntryId: meal?.mealEntryId })
  }

  /** What the prompt sends back for the items the person left ticked. */
  function confirm(
    offer: Array<{
      taskId: Id<'tasks'>
      listId: Id<'taskLists'>
      quantity?: number
      unit?: string
      change: unknown
    }>,
  ) {
    return offer.map(({ taskId, listId, quantity, unit, change }) => ({
      taskId,
      listId,
      from: { ...(quantity !== undefined ? { quantity } : {}), ...(unit !== undefined ? { unit } : {}) },
      change,
    })) as Array<{
      taskId: Id<'tasks'>
      listId: Id<'taskLists'>
      from: { quantity?: number; unit?: 'g' }
      change: { kind: 'remove' }
    }>
  }

  test("a removed dinner offers the items it alone put on the list, and they go when confirmed", async () => {
    const seeded = await seed()
    await addWeek(seeded)
    const { as, t, list, wed } = seeded
    const dish = await dishOf(seeded, wed)
    await as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: wed })
    const offer = await as.query(api.mealGroceries.offer, { groupSlug: SLUG, mealId: wed, dish })
    expect(offer).toEqual([
      expect.objectContaining({ title: 'Spaghetti', quantity: 300, unit: 'g', change: { kind: 'remove' } }),
    ])
    expect(
      await as.mutation(api.mealGroceries.takeOff, {
        groupSlug: SLUG,
        mealId: wed,
        dish,
        items: confirm(offer),
      }),
    ).toMatchObject({ removed: 1, reduced: 0, skipped: 0 })
    expect((await rows(t, list)).map((row) => row.title)).toEqual(['Kikkererwten'])
  })

  test("a shared item drops by the dinner's amount and keeps the other dinner's note", async () => {
    const seeded = await seed()
    await addWeek(seeded)
    const { as, t, list, thu } = seeded
    const dish = await dishOf(seeded, thu)
    await as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: thu })
    const [offer] = await as.query(api.mealGroceries.offer, { groupSlug: SLUG, mealId: thu, dish })
    expect(offer).toMatchObject({
      title: 'Kikkererwten',
      quantity: 4,
      change: { kind: 'less', to: { quantity: 2, unit: 'blik' } },
    })
    await as.mutation(api.mealGroceries.takeOff, { groupSlug: SLUG, mealId: thu, dish, items: confirm([offer]) })
    const chickpeas = (await rows(t, list)).find((row) => row.title === 'Kikkererwten')
    expect(chickpeas).toMatchObject({ quantity: 2, unit: 'blik', notes: 'Curry · Mon', mealMade: true })
    expect(chickpeas?.mealShares?.map((share) => share.mealId)).toEqual([seeded.mon])
  })

  test('only ticked items change; checked ones are not offered', async () => {
    const seeded = await seed()
    const { as, t, list, wed } = seeded
    await as.mutation(api.groceryLines.add, {
      groupSlug: SLUG,
      listId: list,
      lines: ['Spaghetti', 'Kappertjes', 'Olijven'].map((title) => ({
        title,
        topUp: true,
        meals: [{ mealId: wed, label: 'Pasta puttanesca · Wed' }],
      })),
    })
    const items = await rows(t, list)
    const olives = items.find((row) => row.title === 'Olijven')
    await t.run((ctx) => ctx.db.patch(olives?._id as Id<'tasks'>, { done: true }))
    const dish = await dishOf(seeded, wed)
    await as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: wed })
    const offer = await as.query(api.mealGroceries.offer, { groupSlug: SLUG, mealId: wed, dish })
    expect(offer.map((item) => item.title).sort()).toEqual(['Kappertjes', 'Spaghetti'])
    const capers = offer.find((item) => item.title === 'Kappertjes')
    await as.mutation(api.mealGroceries.takeOff, {
      groupSlug: SLUG,
      mealId: wed,
      dish,
      items: confirm(offer.filter((item) => item === capers)),
    })
    expect((await rows(t, list)).map((row) => row.title).sort()).toEqual(['Olijven', 'Spaghetti'])
  })

  test("after a swap, the old dish's groceries are offered and the new dish's are not", async () => {
    const seeded = await seed()
    await addWeek(seeded)
    const { as, t, wed, thu } = seeded
    const old = await dishOf(seeded, wed)
    const curry = await t.run(async (ctx) => (await ctx.db.get(thu))?.recipeId)
    await as.mutation(api.mealIdeas.choose, {
      groupSlug: SLUG,
      date: WED,
      slot: 'dinner',
      recipeId: curry,
      replaceId: wed,
    })
    const now = await dishOf(seeded, wed)
    expect(await as.query(api.mealGroceries.offer, { groupSlug: SLUG, mealId: wed, dish: now })).toEqual([])
    const offer = await as.query(api.mealGroceries.offer, { groupSlug: SLUG, mealId: wed, dish: old })
    expect(offer.map((item) => item.title)).toEqual(['Spaghetti'])
  })

  test('an item the person added to shrinks back to their part and stays', async () => {
    const seeded = await seed()
    await addWeek(seeded)
    const { as, t, list, wed } = seeded
    await as.mutation(api.groceryLines.add, {
      groupSlug: SLUG,
      listId: list,
      lines: [{ title: 'Spaghetti', quantity: 100, unit: 'g' }],
    })
    const dish = await dishOf(seeded, wed)
    await as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: wed })
    const [offer] = await as.query(api.mealGroceries.offer, { groupSlug: SLUG, mealId: wed, dish })
    expect(offer).toMatchObject({ quantity: 400, change: { kind: 'less', to: { quantity: 100 } } })
    await as.mutation(api.mealGroceries.takeOff, { groupSlug: SLUG, mealId: wed, dish, items: confirm([offer]) })
    const spaghetti = (await rows(t, list)).find((row) => row.title === 'Spaghetti')
    expect(spaghetti).toMatchObject({ quantity: 100, unit: 'g' })
    expect(spaghetti?.mealShares).toBeUndefined()
    expect(spaghetti?.mealMade).toBeUndefined()
  })

  test('Undo of a removal hands its groceries to the dinner it puts back', async () => {
    const seeded = await seed()
    await addWeek(seeded)
    const { as, wed } = seeded
    const dish = await dishOf(seeded, wed)
    const { recipeId, ...removed } = await as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: wed })
    const back = await as.mutation(api.mealPlan.restore, { groupSlug: SLUG, recipeId, ...removed })
    expect(await as.query(api.mealGroceries.offer, { groupSlug: SLUG, mealId: wed, dish })).toEqual([])
    const offer = await as.query(api.mealGroceries.offer, { groupSlug: SLUG, mealId: back, dish })
    expect(offer.map((item) => item.title)).toEqual(['Spaghetti'])
  })

  test('an item that changed since the offer is left alone, not deleted', async () => {
    const seeded = await seed()
    await addWeek(seeded)
    const { as, t, list, thu } = seeded
    const dish = await dishOf(seeded, thu)
    await as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: thu })
    const shown = await as.query(api.mealGroceries.offer, { groupSlug: SLUG, mealId: thu, dish })
    expect(shown).toMatchObject([{ change: { kind: 'less', to: { quantity: 2 } } }])
    // Meanwhile someone sets the tins to 5: what was shown no longer holds.
    const item = (await rows(t, list)).find((row) => row.title === 'Kikkererwten')
    await t.run((ctx) => ctx.db.patch(item!._id, { quantity: 5 }))
    expect(
      await as.mutation(api.mealGroceries.takeOff, { groupSlug: SLUG, mealId: thu, dish, items: confirm(shown) }),
    ).toMatchObject({ removed: 0, reduced: 0, skipped: 1 })
    expect((await rows(t, list)).find((row) => row.title === 'Kikkererwten')).toMatchObject({ quantity: 5 })
  })

  test('two dinners removed before either takes its groceries off: the first takes both parts (APP-2023)', async () => {
    const seeded = await seed()
    await addWeek(seeded)
    const { as, t, list, thu, mon } = seeded
    const dish = await dishOf(seeded, thu)
    await as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: thu })
    await as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: mon })
    const monday = await as.query(api.mealGroceries.offer, { groupSlug: SLUG, mealId: mon, dish })
    expect(monday).toMatchObject([{ title: 'Kikkererwten', change: { kind: 'remove' } }])
    await as.mutation(api.mealGroceries.takeOff, { groupSlug: SLUG, mealId: mon, dish, items: confirm(monday) })
    expect((await rows(t, list)).find((row) => row.title === 'Kikkererwten')).toBeUndefined()
  })

  test('an item moved to another grocery list since the offer is left alone', async () => {
    const seeded = await seed()
    await addWeek(seeded)
    const { as, t, list, wed } = seeded
    const dish = await dishOf(seeded, wed)
    await as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: wed })
    const shown = await as.query(api.mealGroceries.offer, { groupSlug: SLUG, mealId: wed, dish })
    const other = await t.run(async (ctx) => {
      const groupId = (await ctx.db.get(list))?.groupId as Id<'groups'>
      const moved = await ctx.db.insert('taskLists', {
        groupId,
        name: 'Markt',
        provider: 'local',
        kind: 'groceries',
        order: 1,
      })
      await ctx.db.patch(shown[0].taskId, { listId: moved })
      return moved
    })
    expect(
      await as.mutation(api.mealGroceries.takeOff, { groupSlug: SLUG, mealId: wed, dish, items: confirm(shown) }),
    ).toMatchObject({ removed: 0, reduced: 0, skipped: 1 })
    expect((await rows(t, other)).map((row) => row.title)).toEqual(['Spaghetti'])
  })

  test('Undo also hands checked groceries to the dinner it puts back', async () => {
    const seeded = await seed()
    await addWeek(seeded)
    const { as, t, list, wed } = seeded
    const dish = await dishOf(seeded, wed)
    const spaghetti = (await rows(t, list)).find((row) => row.title === 'Spaghetti')
    await t.run((ctx) => ctx.db.patch(spaghetti?._id as Id<'tasks'>, { done: true }))
    const { recipeId, ...removed } = await as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: wed })
    const back = await as.mutation(api.mealPlan.restore, { groupSlug: SLUG, recipeId, ...removed })
    await t.run((ctx) => ctx.db.patch(spaghetti?._id as Id<'tasks'>, { done: false }))
    const offer = await as.query(api.mealGroceries.offer, { groupSlug: SLUG, mealId: back, dish })
    expect(offer.map((item) => item.title)).toEqual(['Spaghetti'])
  })

  test("groceries for a swapped-in dish are added beside the old dish's, and only the old dish's are offered", async () => {
    const seeded = await seed()
    await addWeek(seeded)
    const { as, t, list, wed, thu } = seeded
    const old = await dishOf(seeded, wed)
    const curry = await t.run(async (ctx) => (await ctx.db.get(thu))?.recipeId)
    await as.mutation(api.mealIdeas.choose, {
      groupSlug: SLUG,
      date: WED,
      slot: 'dinner',
      recipeId: curry,
      replaceId: wed,
    })
    const now = await dishOf(seeded, wed)
    // The curry wants spaghetti too: not covered by the puttanesca's share.
    expect(
      await as.mutation(api.groceryLines.add, {
        groupSlug: SLUG,
        listId: list,
        lines: [
          {
            title: 'Spaghetti',
            quantity: 200,
            unit: 'g',
            topUp: true,
            meals: [{ mealId: wed, quantity: 200, unit: 'g' }],
          },
        ],
      }),
    ).toEqual({ added: 0, merged: 1, covered: 0 })
    const [offer] = await as.query(api.mealGroceries.offer, { groupSlug: SLUG, mealId: wed, dish: old })
    expect(offer).toMatchObject({ quantity: 500, change: { kind: 'less', to: { quantity: 200 } } })
    await as.mutation(api.mealGroceries.takeOff, { groupSlug: SLUG, mealId: wed, dish: old, items: confirm([offer]) })
    const spaghetti = (await rows(t, list)).find((row) => row.title === 'Spaghetti')
    expect(spaghetti).toMatchObject({ quantity: 200, mealShares: [expect.objectContaining({ mealId: wed, dish: now })] })
  })

  test('an item that grew since the offer is left alone, though its change reads the same', async () => {
    const seeded = await seed()
    await addWeek(seeded)
    const { as, t, list, wed } = seeded
    const dish = await dishOf(seeded, wed)
    await as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: wed })
    const shown = await as.query(api.mealGroceries.offer, { groupSlug: SLUG, mealId: wed, dish })
    expect(shown).toMatchObject([{ quantity: 300, change: { kind: 'remove' } }])
    const spaghetti = (await rows(t, list)).find((row) => row.title === 'Spaghetti')
    // Meanwhile the dish asks for more: still "remove", but 600 g, not the 300 g shown.
    await t.run((ctx) =>
      ctx.db.patch(spaghetti?._id as Id<'tasks'>, {
        quantity: 600,
        mealShares: spaghetti?.mealShares?.map((share) => ({ ...share, quantity: 600 })),
      }),
    )
    expect(
      await as.mutation(api.mealGroceries.takeOff, { groupSlug: SLUG, mealId: wed, dish, items: confirm(shown) }),
    ).toMatchObject({ removed: 0, reduced: 0, skipped: 1 })
    expect((await rows(t, list)).find((row) => row.title === 'Spaghetti')).toMatchObject({ quantity: 600 })
  })

  test('nothing comes off once the meal holds the offered dish again', async () => {
    const seeded = await seed()
    await addWeek(seeded)
    const { as, t, list, wed } = seeded
    const dish = await dishOf(seeded, wed)
    // The prompt is open for a dish the meal still (again) holds.
    const shown = await as.query(api.mealGroceries.offer, { groupSlug: SLUG, mealId: wed, dish })
    expect(
      await as.mutation(api.mealGroceries.takeOff, { groupSlug: SLUG, mealId: wed, dish, items: confirm(shown) }),
    ).toMatchObject({ removed: 0, reduced: 0, skipped: 1 })
    expect((await rows(t, list)).map((row) => row.title)).toContain('Spaghetti')
  })

  test("a meal whose Recipe was deleted still names the dish its groceries were for", async () => {
    const seeded = await seed()
    await addWeek(seeded)
    const { as, t, wed } = seeded
    const dish = await dishOf(seeded, wed)
    await t.run(async (ctx) => {
      const meal = await ctx.db.get(wed)
      await ctx.db.delete(meal?.recipeId as Id<'recipes'>)
    })
    const week = await as.query(api.mealPlan.week, { groupSlug: SLUG, from: WED, to: WED })
    expect(week.meals[0].recipeId).toBeUndefined()
    expect(week.meals[0].dish).toBe(dish)
    const removed = await as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: wed })
    expect(removed.dish).toBe(dish)
    const offer = await as.query(api.mealGroceries.offer, { groupSlug: SLUG, mealId: wed, dish })
    expect(offer.map((item) => item.title)).toEqual(['Spaghetti'])
  })

  test('taking off is refused to someone signed out or outside the Group', async () => {
    const seeded = await seed()
    await addWeek(seeded)
    const { t, wed } = seeded
    const args = { groupSlug: SLUG, mealId: wed, dish: await dishOf(seeded, wed), items: [] }
    await expect(t.mutation(api.mealGroceries.takeOff, args)).rejects.toThrow()
    await expect(t.withIdentity(carol).mutation(api.mealGroceries.takeOff, args)).rejects.toThrow()
  })

  test("a sheet still open on the old dish after a swap labels its groceries with the old dish", async () => {
    const seeded = await seed()
    const { as, t, list, wed, thu } = seeded
    const old = await dishOf(seeded, wed)
    const curry = await t.run(async (ctx) => (await ctx.db.get(thu))?.recipeId)
    await as.mutation(api.mealIdeas.choose, {
      groupSlug: SLUG,
      date: WED,
      slot: 'dinner',
      recipeId: curry,
      replaceId: wed,
    })
    const now = await dishOf(seeded, wed)
    await as.mutation(api.groceryLines.add, {
      groupSlug: SLUG,
      listId: list,
      lines: [{ title: 'Kappertjes', topUp: true, meals: [{ mealId: wed, dish: old }] }],
    })
    expect((await rows(t, list))[0].mealShares).toEqual([expect.objectContaining({ mealId: wed, dish: old })])
    expect(await as.query(api.mealGroceries.offer, { groupSlug: SLUG, mealId: wed, dish: now })).toEqual([])
  })

  test("Undo of a meal whose Recipe was deleted still offers its groceries when it goes again", async () => {
    const seeded = await seed()
    await addWeek(seeded)
    const { as, t, wed } = seeded
    await t.run(async (ctx) => {
      const meal = await ctx.db.get(wed)
      await ctx.db.delete(meal?.recipeId as Id<'recipes'>)
    })
    // Undo hands back everything remove answered, as the apps do.
    const removed = await as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: wed })
    const back = await as.mutation(api.mealPlan.restore, { groupSlug: SLUG, ...removed })
    const again = await as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: back })
    expect(again.dish).toBe('none')
    const offer = await as.query(api.mealGroceries.offer, { groupSlug: SLUG, mealId: back, dish: again.dish })
    expect(offer.map((item) => item.title)).toEqual(['Spaghetti'])
  })

  test('another Group sees nothing', async () => {
    const seeded = await seed()
    await addWeek(seeded)
    const { t, wed } = seeded
    const dish = await dishOf(seeded, wed)
    await expect(
      t.withIdentity(carol).query(api.mealGroceries.offer, { groupSlug: SLUG, mealId: wed, dish }),
    ).rejects.toThrow()
    expect(
      await t.withIdentity(carol).query(api.mealGroceries.offer, { groupSlug: 'other', mealId: wed, dish }),
    ).toEqual([])
  })
})

describe('a sheet closed with nothing to add (APP-2020)', () => {
  const oil = (mealId: Id<'plannedDinners'>, recipe: Id<'recipes'>) => ({
    title: 'Olijfolie',
    topUp: true,
    meals: [{ mealId, label: 'Curry · Thu', dish: `recipe:${recipe}` }],
  })

  test('records the meals that want an item already on the list', async () => {
    const seeded = await seed()
    const { as, t, list, wed, thu, puttanesca, curry } = seeded
    await as.mutation(api.groceryLines.add, {
      groupSlug: SLUG,
      listId: list,
      lines: [oil(wed, puttanesca)],
    })
    expect(
      await as.mutation(api.groceryLines.add, {
        groupSlug: SLUG,
        listId: list,
        sharesOnly: true,
        lines: [oil(thu, curry)],
      }),
    ).toEqual({ added: 0, merged: 0, covered: 1 })
    const [item] = await rows(t, list)
    expect(item.mealShares?.map((share) => share.mealId)).toEqual([wed, thu])
  })

  test('never puts back an item checked off meanwhile', async () => {
    const seeded = await seed()
    const { as, t, list, thu, curry } = seeded
    await as.mutation(api.groceryLines.add, {
      groupSlug: SLUG,
      listId: list,
      lines: [{ title: 'Olijfolie' }],
    })
    const [bought] = await rows(t, list)
    await t.run((ctx) => ctx.db.patch(bought._id, { done: true }))
    expect(
      await as.mutation(api.groceryLines.add, {
        groupSlug: SLUG,
        listId: list,
        sharesOnly: true,
        lines: [{ ...oil(thu, curry), quantity: 1, unit: 'fles' as const }],
      }),
    ).toEqual({ added: 0, merged: 0, covered: 0 })
    expect(await rows(t, list)).toHaveLength(1)
  })
})

describe('grocery prompt attribution edge cases (APP-2023)', () => {
  async function dishOf(seeded: Awaited<ReturnType<typeof seed>>, id: Id<'plannedDinners'>) {
    return await seeded.t.run(async (ctx) => {
      const meal = await ctx.db.get(id)
      return mealDish(meal ?? {})
    })
  }

  function confirmAll(
    offer: Array<{
      taskId: Id<'tasks'>
      listId: Id<'taskLists'>
      quantity?: number
      unit?: string
      change: unknown
    }>,
  ) {
    return offer.map(({ taskId, listId, quantity, unit, change }) => ({
      taskId,
      listId,
      from: { ...(quantity !== undefined ? { quantity } : {}), ...(unit !== undefined ? { unit } : {}) },
      change,
    })) as Array<{
      taskId: Id<'tasks'>
      listId: Id<'taskLists'>
      from: { quantity?: number; unit?: 'g' }
      change: { kind: 'remove' }
    }>
  }

  test('a swap racing another member reports the dish it really replaced', async () => {
    const seeded = await seed()
    const { as, t, list, wed, puttanesca, curry } = seeded
    // Carol's-side swap lands first: Wednesday becomes curry, with its groceries.
    await as.mutation(api.mealIdeas.choose, {
      groupSlug: SLUG,
      date: WED,
      slot: 'dinner',
      recipeId: curry,
      replaceId: wed,
    })
    await as.mutation(api.groceryLines.add, {
      groupSlug: SLUG,
      listId: list,
      lines: [{ title: 'Kokosmelk', topUp: true, meals: [{ mealId: wed, dish: `recipe:${curry}` }] }],
    })
    // Alice's Swap opened on puttanesca now chooses a quick meal.
    const entry = await t.run(async (ctx) => {
      const group = await ctx.db
        .query('groups')
        .withIndex('by_slug', (q) => q.eq('slug', SLUG))
        .unique()
      const user = await ctx.db.query('users').first()
      return await ctx.db.insert('mealEntries', {
        groupId: group!._id,
        title: 'Toast',
        createdBy: user!._id,
      })
    })
    const result = await as.mutation(api.mealIdeas.choose, {
      groupSlug: SLUG,
      date: WED,
      slot: 'dinner',
      mealEntryId: entry,
      replaceId: wed,
    })
    expect(result.previous && mealDish(result.previous)).toBe(`recipe:${curry}`)
    expect(result.previous && mealDish(result.previous)).not.toBe(`recipe:${puttanesca}`)
    const offer = await as.query(api.mealGroceries.offer, {
      groupSlug: SLUG,
      mealId: wed,
      dish: mealDish(result.previous ?? {}),
    })
    expect(offer.map((item) => item.title)).toEqual(['Kokosmelk'])
  })

  test('Save-and-plan over a meal reports the meal it replaced', async () => {
    const seeded = await seed()
    const { as, wed, puttanesca } = seeded
    const result = await as.mutation(api.mealIdeas.saveIdea, {
      groupSlug: SLUG,
      title: 'Shakshuka',
      ingredients: ['4 eieren'],
      steps: ['Bak'],
      plan: { date: WED, slot: 'dinner', replaceId: wed },
    })
    expect(result).toMatchObject({
      mealId: wed,
      previous: { title: 'Pasta puttanesca', recipeId: puttanesca },
    })
  })

  test("Undo of a swap whose old Recipe was deleted keeps that dish's groceries", async () => {
    const seeded = await seed()
    await addWeek(seeded)
    const { as, t, wed, puttanesca, curry } = seeded
    const chosen = await as.mutation(api.mealIdeas.choose, {
      groupSlug: SLUG,
      date: WED,
      slot: 'dinner',
      recipeId: curry,
      replaceId: wed,
    })
    await t.run((ctx) => ctx.db.delete(puttanesca))
    expect(
      await as.mutation(api.mealIdeas.unchoose, {
        groupSlug: SLUG,
        id: chosen.id,
        chosen: { recipeId: curry },
        previous: chosen.previous,
      }),
    ).toBe(true)
    const dish = await dishOf(seeded, wed)
    expect(dish).toBe('none')
    await as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: wed })
    const offer = await as.query(api.mealGroceries.offer, { groupSlug: SLUG, mealId: wed, dish })
    expect(offer.map((item) => item.title)).toEqual(['Spaghetti'])
  })

  test('an amountless item two dinners share is offered when the last one goes', async () => {
    const seeded = await seed()
    const { as, t, list, wed, thu } = seeded
    const wedDish = await dishOf(seeded, wed)
    const thuDish = await dishOf(seeded, thu)
    await as.mutation(api.groceryLines.add, {
      groupSlug: SLUG,
      listId: list,
      lines: [
        { title: 'Olijfolie', topUp: true, meals: [{ mealId: wed, dish: wedDish, label: 'Pasta · Wed' }] },
      ],
    })
    await as.mutation(api.groceryLines.add, {
      groupSlug: SLUG,
      listId: list,
      lines: [
        { title: 'Olijfolie', topUp: true, meals: [{ mealId: thu, dish: thuDish, label: 'Curry · Thu' }] },
      ],
    })
    await as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: wed })
    // Thursday still wants it: nothing visible to take off.
    expect(await as.query(api.mealGroceries.offer, { groupSlug: SLUG, mealId: wed, dish: wedDish })).toEqual([])
    await as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: thu })
    const offer = await as.query(api.mealGroceries.offer, { groupSlug: SLUG, mealId: thu, dish: thuDish })
    expect(offer).toEqual([expect.objectContaining({ title: 'Olijfolie', change: { kind: 'remove' } })])
    await as.mutation(api.mealGroceries.takeOff, {
      groupSlug: SLUG,
      mealId: thu,
      dish: thuDish,
      items: confirmAll(offer),
    })
    expect(await rows(t, list)).toEqual([])
  })

  test('a covered row in another unit keeps the item when the other dinner goes', async () => {
    const seeded = await seed()
    const { as, t, list, wed, thu } = seeded
    const wedDish = await dishOf(seeded, wed)
    const thuDish = await dishOf(seeded, thu)
    await as.mutation(api.groceryLines.add, {
      groupSlug: SLUG,
      listId: list,
      lines: [
        {
          title: 'Tomaten',
          quantity: 2,
          unit: 'blik',
          topUp: true,
          meals: [{ mealId: wed, dish: wedDish, quantity: 2, unit: 'blik' }],
        },
      ],
    })
    expect(
      await as.mutation(api.groceryLines.add, {
        groupSlug: SLUG,
        listId: list,
        lines: [
          {
            title: 'Tomaten',
            quantity: 400,
            unit: 'g',
            topUp: true,
            meals: [{ mealId: thu, dish: thuDish, quantity: 400, unit: 'g' }],
          },
        ],
      }),
    ).toEqual({ added: 0, merged: 0, covered: 1 })
    const [tins] = await rows(t, list)
    expect(tins.mealShares?.map((share) => share.mealId)).toEqual([wed, thu])
    await as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: wed })
    expect(await as.query(api.mealGroceries.offer, { groupSlug: SLUG, mealId: wed, dish: wedDish })).toEqual([])
  })

  test('Undo brings a removed dinner and the groceries taken off with it back together', async () => {
    const seeded = await seed()
    await addWeek(seeded)
    const { as, t, list, wed, thu } = seeded
    const before = await rows(t, list)
    const wedDish = await dishOf(seeded, wed)
    const thuDish = await dishOf(seeded, thu)
    const takeAll = async (mealId: Id<'plannedDinners'>, dish: string) =>
      await as.mutation(api.mealGroceries.takeOff, {
        groupSlug: SLUG,
        mealId,
        dish,
        items: confirmAll(await as.query(api.mealGroceries.offer, { groupSlug: SLUG, mealId, dish })),
      })
    const { recipeId: wedRecipe, ...wedRemoved } = await as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: wed })
    const spaghetti = await takeAll(wed, wedDish)
    const { recipeId: thuRecipe, ...thuRemoved } = await as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: thu })
    const chickpeas = await takeAll(thu, thuDish)
    expect(spaghetti.taken).toHaveLength(1)
    expect(chickpeas.taken).toHaveLength(1)

    const wed2 = await as.mutation(api.mealPlan.restore, {
      groupSlug: SLUG,
      recipeId: wedRecipe,
      ...wedRemoved,
      groceries: spaghetti.taken,
    })
    const thu2 = await as.mutation(api.mealPlan.restore, {
      groupSlug: SLUG,
      recipeId: thuRecipe,
      ...thuRemoved,
      groceries: chickpeas.taken,
    })
    const renamed = new Map<string, string>([
      [wed, wed2],
      [thu, thu2],
    ])
    const strip = (items: typeof before) =>
      items
        .map(({ _id, _creationTime, createdBy, mealShares, ...rest }) => ({
          ...rest,
          mealShares: mealShares?.map((share) => ({ ...share, mealId: renamed.get(share.mealId) ?? share.mealId })),
        }))
        .sort((a, b) => a.title.localeCompare(b.title))
    expect(strip(await rows(t, list))).toEqual(strip(before))
    // The restored dinner owns them again: taking it off offers them.
    expect((await as.query(api.mealGroceries.offer, { groupSlug: SLUG, mealId: wed2, dish: wedDish })).map((i) => i.title)).toEqual([
      'Spaghetti',
    ])
  })

  test('Undo puts nothing back when its dinner cannot come back, or the item changed since', async () => {
    const seeded = await seed()
    await addWeek(seeded)
    const { as, t, list, wed, thu } = seeded
    const wedDish = await dishOf(seeded, wed)
    const thuDish = await dishOf(seeded, thu)
    const takeAll = async (mealId: Id<'plannedDinners'>, dish: string) =>
      await as.mutation(api.mealGroceries.takeOff, {
        groupSlug: SLUG,
        mealId,
        dish,
        items: confirmAll(await as.query(api.mealGroceries.offer, { groupSlug: SLUG, mealId, dish })),
      })
    const { recipeId, ...removed } = await as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: wed })
    const spaghetti = await takeAll(wed, wedDish)
    // Another member plans something in the slot: neither comes back.
    const group = await t.run(async (ctx) => (await ctx.db.get(list))?.groupId as Id<'groups'>)
    await t.run((ctx) =>
      ctx.db.insert('plannedDinners', { groupId: group, date: removed.date, slot: removed.slot, title: 'Pizza' }),
    )
    await expect(
      as.mutation(api.mealPlan.restore, { groupSlug: SLUG, recipeId, ...removed, groceries: spaghetti.taken }),
    ).rejects.toThrow()
    expect((await rows(t, list)).find((row) => row.title === 'Spaghetti')).toBeUndefined()

    // Renamed since the reduction: the item is someone's own now.
    await as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: thu })
    const chickpeas = await takeAll(thu, thuDish)
    const item = (await rows(t, list)).find((row) => row.title === 'Kikkererwten')
    await t.run((ctx) => ctx.db.patch(item!._id, { title: 'Kikkererwten bio' }))
    expect(await as.mutation(api.mealGroceries.putBack, { groupSlug: SLUG, taken: chickpeas.taken })).toBe(0)

    // A made-up snapshot is held to the rules of any write.
    expect(
      await as.mutation(api.mealGroceries.putBack, {
        groupSlug: SLUG,
        taken: [{ kind: 'removed', listId: list, title: 'Fake', order: 1, quantity: -1 }],
      }),
    ).toBe(0)
    // Another Group's member cannot put anything on this list.
    await expect(
      t.withIdentity(carol).mutation(api.mealGroceries.putBack, { groupSlug: 'other', taken: spaghetti.taken }),
    ).resolves.toBe(0)
  })

  test('Undo of a swap brings the old dish and its groceries back together', async () => {
    const seeded = await seed()
    await addWeek(seeded)
    const { as, t, list, wed, thu } = seeded
    const old = await dishOf(seeded, wed)
    const curry = await t.run(async (ctx) => (await ctx.db.get(thu))?.recipeId)
    const chosen = await as.mutation(api.mealIdeas.choose, {
      groupSlug: SLUG,
      date: WED,
      slot: 'dinner',
      recipeId: curry,
      replaceId: wed,
    })
    const offer = await as.query(api.mealGroceries.offer, { groupSlug: SLUG, mealId: wed, dish: old })
    const { taken } = await as.mutation(api.mealGroceries.takeOff, {
      groupSlug: SLUG,
      mealId: wed,
      dish: old,
      items: confirmAll(offer),
    })
    expect((await rows(t, list)).find((row) => row.title === 'Spaghetti')).toBeUndefined()
    expect(
      await as.mutation(api.mealIdeas.unchoose, {
        groupSlug: SLUG,
        id: chosen.id,
        chosen: { recipeId: curry },
        previous: chosen.previous,
        groceries: taken,
      }),
    ).toBe(true)
    expect((await rows(t, list)).find((row) => row.title === 'Spaghetti')).toBeDefined()
    expect((await as.query(api.mealGroceries.offer, { groupSlug: SLUG, mealId: wed, dish: old })).length).toBe(offer.length)
  })

  test('Undo of two removals that took off one item brings back both dinners’ parts', async () => {
    const seeded = await seed()
    await addWeek(seeded)
    const { as, t, list, thu, mon } = seeded
    const dish = await dishOf(seeded, thu)
    const { recipeId: thuRecipe, ...thuRemoved } = await as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: thu })
    const { recipeId: monRecipe, ...monRemoved } = await as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: mon })
    const monday = await as.query(api.mealGroceries.offer, { groupSlug: SLUG, mealId: mon, dish })
    const { taken } = await as.mutation(api.mealGroceries.takeOff, { groupSlug: SLUG, mealId: mon, dish, items: confirmAll(monday) })
    const mon2 = await as.mutation(api.mealPlan.restore, { groupSlug: SLUG, recipeId: monRecipe, ...monRemoved, groceries: taken })
    const thu2 = await as.mutation(api.mealPlan.restore, { groupSlug: SLUG, recipeId: thuRecipe, ...thuRemoved })
    const item = (await rows(t, list)).find((row) => row.title === 'Kikkererwten')
    expect(item?.quantity).toBe(4)
    expect(item?.mealShares?.map((share) => share.mealId).sort()).toEqual([mon2, thu2].sort())
  })

  test('a snapshot cannot name another Group’s dinner, or an amount that rounds to nothing', async () => {
    const seeded = await seed()
    await addWeek(seeded)
    const { as, t, list, wed } = seeded
    const wedDish = await dishOf(seeded, wed)
    const foreign = await t.run(async (ctx) => {
      const other = (await ctx.db.query('groups').collect()).find((group) => group.slug === 'other')!._id
      return await ctx.db.insert('plannedDinners', { groupId: other, date: WED, slot: 'dinner', title: 'Theirs' })
    })
    const { recipeId, ...removed } = await as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: wed })
    const offer = await as.query(api.mealGroceries.offer, { groupSlug: SLUG, mealId: wed, dish: wedDish })
    const { taken } = await as.mutation(api.mealGroceries.takeOff, { groupSlug: SLUG, mealId: wed, dish: wedDish, items: confirmAll(offer) })
    const forged = taken.map((item) =>
      item.kind === 'removed'
        ? { ...item, mealShares: [...(item.mealShares ?? []), { mealId: foreign, quantity: 1 }] }
        : item,
    )
    await as.mutation(api.mealPlan.restore, { groupSlug: SLUG, recipeId, ...removed, previousId: foreign, groceries: forged })
    const spaghetti = (await rows(t, list)).find((row) => row.title === 'Spaghetti')
    expect(spaghetti?.mealShares?.some((share) => share.mealId === foreign)).toBe(false)
    expect(
      await as.mutation(api.mealGroceries.putBack, {
        groupSlug: SLUG,
        taken: [{ kind: 'removed', listId: list, title: 'Dust', order: 1, quantity: 0.0001 }],
      }),
    ).toBe(0)
  })
})

describe('Undo of dinners that shared a grocery item, in any order (APP-2025)', () => {
  type Seeded = Awaited<ReturnType<typeof seed>>
  type Offer = Awaited<ReturnType<Seeded['as']['query']>>

  async function dishOf(seeded: Seeded, id: Id<'plannedDinners'>) {
    return await seeded.t.run(async (ctx) => mealDish((await ctx.db.get(id)) ?? {}))
  }

  function confirmAll(offer: Offer) {
    return (
      offer as Array<{ taskId: Id<'tasks'>; listId: Id<'taskLists'>; quantity?: number; unit?: string; change: unknown }>
    ).map(({ taskId, listId, quantity, unit, change }) => ({
      taskId,
      listId,
      from: { ...(quantity !== undefined ? { quantity } : {}), ...(unit !== undefined ? { unit } : {}) },
      change,
    })) as Array<{
      taskId: Id<'tasks'>
      listId: Id<'taskLists'>
      from: { quantity?: number; unit?: 'blik' }
      change: { kind: 'remove' }
    }>
  }

  /** Takes `id` off the plan, answering what its Undo needs. */
  async function remove(seeded: Seeded, id: Id<'plannedDinners'>) {
    const { recipeId, ...removed } = await seeded.as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id })
    return { recipeId, ...removed }
  }

  /** Confirms every grocery the meal's prompt offers, answering what went. */
  async function takeAll(seeded: Seeded, mealId: Id<'plannedDinners'>, dish: string) {
    const offer = await seeded.as.query(api.mealGroceries.offer, { groupSlug: SLUG, mealId, dish })
    const { taken } = await seeded.as.mutation(api.mealGroceries.takeOff, {
      groupSlug: SLUG,
      mealId,
      dish,
      items: confirmAll(offer),
    })
    return taken
  }

  async function undo(
    seeded: Seeded,
    removed: Awaited<ReturnType<typeof remove>>,
    groceries?: Awaited<ReturnType<typeof takeAll>>,
  ) {
    return await seeded.as.mutation(api.mealPlan.restore, {
      groupSlug: SLUG,
      ...removed,
      ...(groceries ? { groceries } : {}),
    })
  }

  async function chickpeas(seeded: Seeded) {
    return (await rows(seeded.t, seeded.list)).filter((row) => row.title === 'Kikkererwten')
  }

  /** All four tins and both shares are back, and Monday alone offers its two. */
  async function expectBoth(seeded: Seeded, mon2: Id<'plannedDinners'>, thu2: Id<'plannedDinners'>) {
    const items = await chickpeas(seeded)
    expect(items).toHaveLength(1)
    expect(items[0].quantity).toBe(4)
    expect(items[0].mealShares?.map((share) => share.mealId).sort()).toEqual([mon2, thu2].sort())
    expect(items[0].mealShares?.every((share) => share.quantity === 2)).toBe(true)
    // Removing Monday again offers its 2 tins, not all 4.
    await seeded.as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: mon2 })
    const offer = await seeded.as.query(api.mealGroceries.offer, {
      groupSlug: SLUG,
      mealId: mon2,
      dish: items[0].mealShares!.find((share) => share.mealId === mon2)!.dish!,
    })
    expect(offer.find((item) => item.title === 'Kikkererwten')?.change).toEqual({
      kind: 'less',
      to: { quantity: 2, unit: 'blik' },
    })
  }

  /** Monday and Thursday both off; Monday's prompt takes all four tins. */
  async function oneTakeOff(limits = false) {
    const seeded = await seed({ limits })
    await addWeek(seeded)
    const dish = await dishOf(seeded, seeded.mon)
    const mon = await remove(seeded, seeded.mon)
    const thu = await remove(seeded, seeded.thu)
    const taken = await takeAll(seeded, seeded.mon, dish)
    expect(await chickpeas(seeded)).toHaveLength(0)
    return { seeded, mon, thu, taken }
  }

  /** Monday's prompt takes 4 → 2, then Thursday's takes the last 2. */
  async function twoTakeOffs() {
    const seeded = await seed()
    await addWeek(seeded)
    const dish = await dishOf(seeded, seeded.mon)
    const mon = await remove(seeded, seeded.mon)
    const monTaken = await takeAll(seeded, seeded.mon, dish)
    expect((await chickpeas(seeded))[0].quantity).toBe(2)
    const thu = await remove(seeded, seeded.thu)
    const thuTaken = await takeAll(seeded, seeded.thu, dish)
    expect(await chickpeas(seeded)).toHaveLength(0)
    return { seeded, mon, thu, monTaken, thuTaken }
  }

  test('one takeOff, Undo Thursday then Monday', async () => {
    const { seeded, mon, thu, taken } = await oneTakeOff()
    const thu2 = await undo(seeded, thu)
    const mon2 = await undo(seeded, mon, taken)
    await expectBoth(seeded, mon2, thu2)
  })

  test('one takeOff, Undo Monday then Thursday', async () => {
    const { seeded, mon, thu, taken } = await oneTakeOff()
    const mon2 = await undo(seeded, mon, taken)
    const thu2 = await undo(seeded, thu)
    await expectBoth(seeded, mon2, thu2)
  })

  test('two takeOffs, Undo Thursday then Monday', async () => {
    const { seeded, mon, thu, monTaken, thuTaken } = await twoTakeOffs()
    const thu2 = await undo(seeded, thu, thuTaken)
    expect((await chickpeas(seeded))[0].quantity).toBe(2)
    const mon2 = await undo(seeded, mon, monTaken)
    await expectBoth(seeded, mon2, thu2)
  })

  test('two takeOffs, Undo Monday then Thursday', async () => {
    const { seeded, mon, thu, monTaken, thuTaken } = await twoTakeOffs()
    const mon2 = await undo(seeded, mon, monTaken)
    expect((await chickpeas(seeded))[0]).toMatchObject({ quantity: 2, mealMade: true })
    const thu2 = await undo(seeded, thu, thuTaken)
    await expectBoth(seeded, mon2, thu2)
  })

  test('a dinner restored twice before the other one’s groceries are back keeps its share', async () => {
    const { seeded, mon, thu, taken } = await oneTakeOff()
    const thu2 = await undo(seeded, thu)
    const again = await remove(seeded, thu2)
    const thu3 = await undo(seeded, again)
    const mon2 = await undo(seeded, mon, taken)
    await expectBoth(seeded, mon2, thu3)
  })

  test('a dinner whose Recipe was deleted, Undo in reverse order', async () => {
    const { seeded, mon, thu, taken } = await oneTakeOff()
    await seeded.t.run((ctx) => ctx.db.delete(seeded.curry))
    const thu2 = await undo(seeded, thu)
    const mon2 = await undo(seeded, mon, taken)
    const [item] = await chickpeas(seeded)
    expect(item.mealShares?.map((share) => share.dish)).toEqual(['none', 'none'])
    await expectBoth(seeded, mon2, thu2)
  })

  test('a swap undone after its Recipe was deleted: the share put back takes the dish it holds now (APP-2027)', async () => {
    const seeded = await seed()
    await addWeek(seeded)
    const dish = await dishOf(seeded, seeded.mon)
    const chosen = await seeded.as.mutation(api.mealIdeas.choose, {
      groupSlug: SLUG,
      date: THU,
      slot: 'dinner',
      recipeId: seeded.puttanesca,
      replaceId: seeded.thu,
    })
    const mon = await remove(seeded, seeded.mon)
    // Thursday's share counts as departed: Monday's prompt takes all four tins.
    const taken = await takeAll(seeded, seeded.mon, dish)
    expect(await chickpeas(seeded)).toHaveLength(0)
    await seeded.t.run((ctx) => ctx.db.delete(seeded.curry))
    expect(
      await seeded.as.mutation(api.mealIdeas.unchoose, {
        groupSlug: SLUG,
        id: chosen.id,
        chosen: { recipeId: seeded.puttanesca },
        previous: chosen.previous,
      }),
    ).toBe(true)
    expect(await dishOf(seeded, seeded.thu)).toBe('none')
    const mon2 = await undo(seeded, mon, taken)
    const [item] = await chickpeas(seeded)
    expect(item.mealShares?.find((share) => share.mealId === seeded.thu)?.dish).toBe('none')
    await expectBoth(seeded, mon2, seeded.thu)
  })

  test('a swap undone after its Recipe was deleted, twice over, before the groceries return (APP-2027)', async () => {
    const seeded = await seed()
    await addWeek(seeded)
    const dish = await dishOf(seeded, seeded.mon)
    const swap = () =>
      seeded.as.mutation(api.mealIdeas.choose, {
        groupSlug: SLUG,
        date: THU,
        slot: 'dinner',
        recipeId: seeded.puttanesca,
        replaceId: seeded.thu,
      })
    const first = await swap()
    const mon = await remove(seeded, seeded.mon)
    const taken = await takeAll(seeded, seeded.mon, dish)
    await seeded.t.run((ctx) => ctx.db.delete(seeded.curry))
    await seeded.as.mutation(api.mealIdeas.unchoose, {
      groupSlug: SLUG,
      id: first.id,
      chosen: { recipeId: seeded.puttanesca },
      previous: first.previous,
    })
    // Swapped away from `none` and back: Thursday holds `none` again.
    const second = await swap()
    await seeded.as.mutation(api.mealIdeas.unchoose, {
      groupSlug: SLUG,
      id: second.id,
      chosen: { recipeId: seeded.puttanesca },
      previous: second.previous,
    })
    const mon2 = await undo(seeded, mon, taken)
    await expectBoth(seeded, mon2, seeded.thu)
  })

  test('a swap undone after its Recipe was deleted leaves the old share departed while another dish is planned (APP-2027)', async () => {
    const seeded = await seed()
    await addWeek(seeded)
    const dish = await dishOf(seeded, seeded.mon)
    const chosen = await seeded.as.mutation(api.mealIdeas.choose, {
      groupSlug: SLUG,
      date: THU,
      slot: 'dinner',
      recipeId: seeded.puttanesca,
      replaceId: seeded.thu,
    })
    const mon = await remove(seeded, seeded.mon)
    const taken = await takeAll(seeded, seeded.mon, dish)
    await seeded.t.run((ctx) => ctx.db.delete(seeded.curry))
    await seeded.as.mutation(api.mealIdeas.unchoose, {
      groupSlug: SLUG,
      id: chosen.id,
      chosen: { recipeId: seeded.puttanesca },
      previous: chosen.previous,
    })
    // Thursday is swapped again before Monday's groceries return.
    await seeded.as.mutation(api.mealIdeas.choose, {
      groupSlug: SLUG,
      date: THU,
      slot: 'dinner',
      recipeId: seeded.puttanesca,
      replaceId: seeded.thu,
    })
    const mon2 = await undo(seeded, mon, taken)
    await seeded.as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: mon2 })
    const [item] = await chickpeas(seeded)
    const offer = await seeded.as.query(api.mealGroceries.offer, {
      groupSlug: SLUG,
      mealId: mon2,
      dish: item.mealShares!.find((share) => share.mealId === mon2)!.dish!,
    })
    // Thursday's share is of a dish it no longer holds: Monday takes all four.
    expect(offer.find((row) => row.title === 'Kikkererwten')?.change).toEqual({ kind: 'remove' })
  })

  test('Monday’s Undo between two swaps of Thursday undone to none still offers 4 → 2 (APP-2027)', async () => {
    const seeded = await seed()
    await addWeek(seeded)
    const dish = await dishOf(seeded, seeded.mon)
    const swap = () =>
      seeded.as.mutation(api.mealIdeas.choose, {
        groupSlug: SLUG,
        date: THU,
        slot: 'dinner',
        recipeId: seeded.puttanesca,
        replaceId: seeded.thu,
      })
    const unswap = (chosen: Awaited<ReturnType<typeof swap>>) =>
      seeded.as.mutation(api.mealIdeas.unchoose, {
        groupSlug: SLUG,
        id: chosen.id,
        chosen: { recipeId: seeded.puttanesca },
        previous: chosen.previous,
      })
    const first = await swap()
    const mon = await remove(seeded, seeded.mon)
    const taken = await takeAll(seeded, seeded.mon, dish)
    await seeded.t.run((ctx) => ctx.db.delete(seeded.curry))
    await unswap(first)
    const second = await swap()
    const mon2 = await undo(seeded, mon, taken)
    await unswap(second)
    await expectBoth(seeded, mon2, seeded.thu)
  })

  /** Curry out of the Group's reach (another Group's, unshared), or shared with it again. */
  async function curryShared(seeded: Seeded, shared: boolean) {
    await seeded.t.run(async (ctx) => {
      const home = (await ctx.db.get(seeded.list))!.groupId
      const other = (await ctx.db.get(seeded.foreign))!.groupId
      await ctx.db.patch(seeded.curry, { groupId: other, sharedGroupIds: shared ? [home] : [] })
    })
  }

  /** Thursday's own sheet for curry again: two more tins on the item. */
  async function addThursday(seeded: Seeded) {
    await seeded.as.mutation(api.groceryLines.add, {
      groupSlug: SLUG,
      listId: seeded.list,
      source: 'Week menu',
      lines: [
        {
          title: 'Kikkererwten',
          quantity: 2,
          unit: 'blik',
          topUp: true,
          source: 'Curry · Thu',
          meals: [{ mealId: seeded.thu, quantity: 2, unit: 'blik', label: 'Curry · Thu' }],
        },
      ],
    })
  }

  /** Thursday swapped to pasta and back after curry went out of reach, then curry shared again and chosen. */
  async function curryBackOnThursday() {
    const seeded = await seed()
    await addWeek(seeded)
    const chosen = await seeded.as.mutation(api.mealIdeas.choose, {
      groupSlug: SLUG,
      date: THU,
      slot: 'dinner',
      recipeId: seeded.puttanesca,
      replaceId: seeded.thu,
    })
    await curryShared(seeded, false)
    await seeded.as.mutation(api.mealIdeas.unchoose, {
      groupSlug: SLUG,
      id: chosen.id,
      chosen: { recipeId: seeded.puttanesca },
      previous: chosen.previous,
    })
    expect(await dishOf(seeded, seeded.thu)).toBe('none')
    await curryShared(seeded, true)
    const again = await seeded.as.mutation(api.mealIdeas.choose, {
      groupSlug: SLUG,
      date: THU,
      slot: 'dinner',
      recipeId: seeded.curry,
      replaceId: seeded.thu,
    })
    await addThursday(seeded)
    return { seeded, again }
  }

  /** What removing Monday offers for the chickpeas. */
  async function mondayOffer(seeded: Seeded, mon: Id<'plannedDinners'>) {
    await seeded.as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: mon })
    const [item] = await chickpeas(seeded)
    const offer = await seeded.as.query(api.mealGroceries.offer, {
      groupSlug: SLUG,
      mealId: mon,
      dish: item.mealShares!.find((share) => share.mealId === mon)!.dish!,
    })
    return offer.find((row) => row.title === 'Kikkererwten')?.change
  }

  test('a dinner restored after its Recipe went out of reach again moves its fresh share, not an old dish’s (APP-2027)', async () => {
    const { seeded } = await curryBackOnThursday()
    const thu = await remove(seeded, seeded.thu)
    await curryShared(seeded, false)
    const thu2 = await undo(seeded, thu)
    expect(await dishOf(seeded, thu2)).toBe('none')
    const [item] = await chickpeas(seeded)
    expect(item.mealShares?.find((share) => share.mealId === thu2 && share.quantity === 2)?.dish).toBe('none')
    expect(await mondayOffer(seeded, seeded.mon)).toEqual({ kind: 'less', to: { quantity: 4, unit: 'blik' } })
  })

  test('a share written after its Recipe came back is not moved by the old dish change (APP-2027)', async () => {
    const { seeded, again } = await curryBackOnThursday()
    const [item] = await chickpeas(seeded)
    const other = await seeded.t.run(async (ctx) =>
      ctx.db.insert('taskLists', {
        groupId: (await ctx.db.get(seeded.list))!.groupId,
        name: 'Klusjes',
        provider: 'local',
        order: 2,
      }),
    )
    await seeded.as.mutation(api.tasks.moveToList, { groupSlug: SLUG, taskId: item._id, listId: other })
    await seeded.as.mutation(api.mealIdeas.unchoose, {
      groupSlug: SLUG,
      id: again.id,
      chosen: { recipeId: seeded.curry },
      previous: again.previous,
    })
    // Out of reach again as it comes back: the old dish change still is not its.
    await curryShared(seeded, false)
    await seeded.as.mutation(api.tasks.moveToList, { groupSlug: SLUG, taskId: item._id, listId: seeded.list })
    const [back] = await chickpeas(seeded)
    // Thursday holds none: its old share is wanted, its fresh curry one stays curry, departed.
    expect(back.mealShares?.filter((share) => share.mealId === seeded.thu).map((share) => share.dish).sort()).toEqual(
      ['none', `recipe:${seeded.curry}`].sort(),
    )
    // Monday's 2 and Thursday's departed 2 go; Thursday's wanted 2 stay.
    expect(await mondayOffer(seeded, seeded.mon)).toEqual({ kind: 'less', to: { quantity: 2, unit: 'blik' } })
  })

  test('a fresh share of the dish its dinner still holds keeps it when its Recipe goes out of reach again (APP-2027)', async () => {
    const { seeded } = await curryBackOnThursday()
    const [item] = await chickpeas(seeded)
    const other = await seeded.t.run(async (ctx) =>
      ctx.db.insert('taskLists', {
        groupId: (await ctx.db.get(seeded.list))!.groupId,
        name: 'Klusjes',
        provider: 'local',
        order: 2,
      }),
    )
    await seeded.as.mutation(api.tasks.moveToList, { groupSlug: SLUG, taskId: item._id, listId: other })
    await curryShared(seeded, false)
    await seeded.as.mutation(api.tasks.moveToList, { groupSlug: SLUG, taskId: item._id, listId: seeded.list })
    // Thursday still holds curry: its fresh share stays curry, wanted.
    expect(await dishOf(seeded, seeded.thu)).toBe(`recipe:${seeded.curry}`)
    const [back] = await chickpeas(seeded)
    expect(back.mealShares?.filter((share) => share.mealId === seeded.thu).map((share) => share.dish).sort()).toEqual(
      ['none', `recipe:${seeded.curry}`].sort(),
    )
    // Monday's 2 and Thursday's departed `none` 2 go; the fresh curry 2 stay.
    expect(await mondayOffer(seeded, seeded.mon)).toEqual({ kind: 'less', to: { quantity: 2, unit: 'blik' } })
  })

  /** A list of chores, no grocery list: an item moved there is off the lists. */
  async function choresList(seeded: Seeded) {
    return await seeded.t.run(async (ctx) =>
      ctx.db.insert('taskLists', {
        groupId: (await ctx.db.get(seeded.list))!.groupId,
        name: 'Klusjes',
        provider: 'local',
        order: 2,
      }),
    )
  }

  /** The chickpeas leave the grocery lists, by a move or the list deselected. */
  async function offTheLists(seeded: Seeded, way: 'moveToList' | 'setGroceryList') {
    if (way === 'setGroceryList') {
      await seeded.as.mutation(api.kitchen.setGroceryList, { groupSlug: SLUG, listId: null })
      return async () => {
        await seeded.as.mutation(api.kitchen.setGroceryList, { groupSlug: SLUG, listId: seeded.list })
      }
    }
    const [item] = await chickpeas(seeded)
    const other = await choresList(seeded)
    await seeded.as.mutation(api.tasks.moveToList, { groupSlug: SLUG, taskId: item._id, listId: other })
    return async () => {
      await seeded.as.mutation(api.tasks.moveToList, { groupSlug: SLUG, taskId: item._id, listId: seeded.list })
    }
  }

  for (const way of ['moveToList', 'setGroceryList'] as const) {
    test(`an item off the lists while a swap is undone after its Recipe went comes back with the dish it holds now (${way}, APP-2045)`, async () => {
      const seeded = await seed()
      await addWeek(seeded)
      const chosen = await seeded.as.mutation(api.mealIdeas.choose, {
        groupSlug: SLUG,
        date: THU,
        slot: 'dinner',
        recipeId: seeded.puttanesca,
        replaceId: seeded.thu,
      })
      const back = await offTheLists(seeded, way)
      await seeded.t.run((ctx) => ctx.db.delete(seeded.curry))
      await seeded.as.mutation(api.mealIdeas.unchoose, {
        groupSlug: SLUG,
        id: chosen.id,
        chosen: { recipeId: seeded.puttanesca },
        previous: chosen.previous,
      })
      expect(await dishOf(seeded, seeded.thu)).toBe('none')
      await back()
      const [item] = await chickpeas(seeded)
      expect(item.mealShares?.find((share) => share.mealId === seeded.thu)?.dish).toBe('none')
      expect(item.leftGroceries).toBeUndefined()
      // Monday's 2 go; Thursday's 2 are for the dish it holds.
      expect(await mondayOffer(seeded, seeded.mon)).toEqual({ kind: 'less', to: { quantity: 2, unit: 'blik' } })
    })

    test(`an item off the lists while a Recipe is unshared, a swap undone, reshared, chosen again and unshared again (${way}, APP-2045)`, async () => {
      const seeded = await seed()
      await addWeek(seeded)
      const chosen = await seeded.as.mutation(api.mealIdeas.choose, {
        groupSlug: SLUG,
        date: THU,
        slot: 'dinner',
        recipeId: seeded.puttanesca,
        replaceId: seeded.thu,
      })
      const back = await offTheLists(seeded, way)
      await curryShared(seeded, false)
      await seeded.as.mutation(api.mealIdeas.unchoose, {
        groupSlug: SLUG,
        id: chosen.id,
        chosen: { recipeId: seeded.puttanesca },
        previous: chosen.previous,
      })
      await curryShared(seeded, true)
      await seeded.as.mutation(api.mealIdeas.choose, {
        groupSlug: SLUG,
        date: THU,
        slot: 'dinner',
        recipeId: seeded.curry,
        replaceId: seeded.thu,
      })
      await curryShared(seeded, false)
      await back()
      // Thursday's tins were for the curry it swapped away from, then for
      // none: chosen again is a new curry, as it would be on the list.
      const [item] = await chickpeas(seeded)
      expect(
        [...(item.mealShares ?? []), ...(item.retiredShares ?? [])].find((share) => share.mealId === seeded.thu)?.dish,
      ).toBe('none')
      expect(await mondayOffer(seeded, seeded.mon)).toEqual({ kind: 'remove' })
    })
  }

  test('an installed phone’s new grocery list takes the old one off the lists in one write (APP-2045)', async () => {
    const seeded = await seed()
    await addWeek(seeded)
    await seeded.as.mutation(api.taskLists.create, { groupSlug: SLUG, name: 'Jumbo', provider: 'local', kind: 'groceries' })
    const list = await seeded.t.run((ctx) => ctx.db.get(seeded.list))
    expect(list?.leftGroceriesAt).toEqual(expect.any(Number))
    expect((await rows(seeded.t, seeded.list)).every((row) => row.leftGroceries === undefined)).toBe(true)
  })

  test('an item moved on from a deselected list keeps when the list left the lists (APP-2045)', async () => {
    const seeded = await seed()
    await addWeek(seeded)
    const chosen = await seeded.as.mutation(api.mealIdeas.choose, {
      groupSlug: SLUG, date: THU, slot: 'dinner', recipeId: seeded.puttanesca, replaceId: seeded.thu,
    })
    await seeded.as.mutation(api.kitchen.setGroceryList, { groupSlug: SLUG, listId: null })
    await seeded.t.run((ctx) => ctx.db.delete(seeded.curry))
    await seeded.as.mutation(api.mealIdeas.unchoose, {
      groupSlug: SLUG, id: chosen.id, chosen: { recipeId: seeded.puttanesca }, previous: chosen.previous,
    })
    const [item] = await chickpeas(seeded)
    const chores = await choresList(seeded)
    await seeded.as.mutation(api.tasks.moveToList, { groupSlug: SLUG, taskId: item._id, listId: chores })
    const list = await seeded.t.run((ctx) => ctx.db.get(seeded.list))
    expect((await rows(seeded.t, chores))[0].leftGroceries?.at).toBe(list?.leftGroceriesAt)
    // Another grocery list, and the item onto it.
    const jumbo = await seeded.as.mutation(api.taskLists.create, {
      groupSlug: SLUG, name: 'Jumbo', provider: 'local', kind: 'groceries',
    })
    await seeded.as.mutation(api.tasks.moveToList, { groupSlug: SLUG, taskId: item._id, listId: jumbo })
    const [back] = await rows(seeded.t, jumbo)
    expect(back.mealShares?.find((share) => share.mealId === seeded.thu)?.dish).toBe('none')
    expect(back.leftGroceries).toBeUndefined()
  })

  test('a subtask moved off the lists with its parent comes back with the dish its dinner holds now (APP-2045)', async () => {
    const seeded = await seed()
    await addWeek(seeded)
    const chosen = await seeded.as.mutation(api.mealIdeas.choose, {
      groupSlug: SLUG, date: THU, slot: 'dinner', recipeId: seeded.puttanesca, replaceId: seeded.thu,
    })
    const [spaghetti] = (await rows(seeded.t, seeded.list)).filter((row) => row.title === 'Spaghetti')
    const [item] = await chickpeas(seeded)
    // A grocery list has no subtasks; one from before, say.
    await seeded.t.run((ctx) => ctx.db.patch(item._id, { parentTaskId: spaghetti._id }))
    const chores = await choresList(seeded)
    await seeded.as.mutation(api.tasks.moveToList, { groupSlug: SLUG, taskId: spaghetti._id, listId: chores })
    expect((await rows(seeded.t, chores)).find((row) => row._id === item._id)?.leftGroceries?.at).toEqual(
      expect.any(Number),
    )
    await seeded.t.run((ctx) => ctx.db.delete(seeded.curry))
    await seeded.as.mutation(api.mealIdeas.unchoose, {
      groupSlug: SLUG, id: chosen.id, chosen: { recipeId: seeded.puttanesca }, previous: chosen.previous,
    })
    await seeded.as.mutation(api.tasks.moveToList, { groupSlug: SLUG, taskId: item._id, listId: seeded.list })
    expect(await mondayOffer(seeded, seeded.mon)).toEqual({ kind: 'less', to: { quantity: 2, unit: 'blik' } })
  })

  test('a fresh share keeps its dish when the item leaves in the millisecond of an old dish change (APP-2045)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const { seeded } = await curryBackOnThursday()
      const [item] = await chickpeas(seeded)
      const chores = await choresList(seeded)
      await seeded.as.mutation(api.tasks.moveToList, { groupSlug: SLUG, taskId: item._id, listId: chores })
      await seeded.as.mutation(api.tasks.moveToList, { groupSlug: SLUG, taskId: item._id, listId: seeded.list })
      const [back] = await chickpeas(seeded)
      expect(back.mealShares?.filter((share) => share.mealId === seeded.thu).map((share) => share.dish).sort()).toEqual(
        ['none', `recipe:${seeded.curry}`].sort(),
      )
      expect(await mondayOffer(seeded, seeded.mon)).toEqual({ kind: 'less', to: { quantity: 2, unit: 'blik' } })
    } finally {
      vi.useRealTimers()
    }
  })

  test('an item that left the lists before they were kept never takes a list’s later time (APP-2045)', async () => {
    const seeded = await seed()
    await addWeek(seeded)
    const [item] = await chickpeas(seeded)
    const chores = await choresList(seeded)
    // Off the lists before this deploy: no record of when.
    await seeded.t.run((ctx) => ctx.db.patch(item._id, { listId: chores }))
    const thu2 = await undo(seeded, await remove(seeded, seeded.thu))
    await seeded.as.mutation(api.kitchen.setGroceryList, { groupSlug: SLUG, listId: null })
    await seeded.as.mutation(api.tasks.moveToList, { groupSlug: SLUG, taskId: item._id, listId: seeded.list })
    expect((await rows(seeded.t, seeded.list)).find((row) => row._id === item._id)?.leftGroceries).toMatchObject({
      at: null,
      listId: seeded.list,
    })
    const jumbo = await seeded.as.mutation(api.taskLists.create, {
      groupSlug: SLUG, name: 'Jumbo', provider: 'local', kind: 'groceries',
    })
    await seeded.as.mutation(api.tasks.moveToList, { groupSlug: SLUG, taskId: item._id, listId: jumbo })
    const [back] = await rows(seeded.t, jumbo)
    expect(back.mealShares?.map((share) => share.mealId).sort()).toEqual([seeded.mon, thu2].sort())
    await seeded.as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: seeded.mon })
    const offer = await seeded.as.query(api.mealGroceries.offer, {
      groupSlug: SLUG,
      mealId: seeded.mon,
      dish: back.mealShares!.find((share) => share.mealId === seeded.mon)!.dish!,
    })
    expect(offer.find((row) => row.title === 'Kikkererwten')?.change).toEqual({
      kind: 'less',
      to: { quantity: 2, unit: 'blik' },
    })
  })

  test('reselecting a list leaves its items’ records alone, and a later leave of it counts (APP-2045)', async () => {
    const seeded = await seed()
    await addWeek(seeded)
    const chosen = await seeded.as.mutation(api.mealIdeas.choose, {
      groupSlug: SLUG, date: THU, slot: 'dinner', recipeId: seeded.puttanesca, replaceId: seeded.thu,
    })
    const [item] = await chickpeas(seeded)
    const chores = await choresList(seeded)
    // A record from an earlier trip off the lists, kept as it came back.
    await seeded.as.mutation(api.tasks.moveToList, { groupSlug: SLUG, taskId: item._id, listId: chores })
    await seeded.as.mutation(api.kitchen.setGroceryList, { groupSlug: SLUG, listId: chores })
    const kept = (await rows(seeded.t, chores))[0].leftGroceries
    expect(kept).toBeDefined()
    // The list leaves again: its own time holds, not the stale record.
    await seeded.t.run((ctx) => ctx.db.patch(chores, { kind: undefined }))
    await seeded.as.mutation(api.kitchen.setGroceryList, { groupSlug: SLUG, listId: seeded.list })
    await seeded.t.run((ctx) => ctx.db.delete(seeded.curry))
    await seeded.as.mutation(api.mealIdeas.unchoose, {
      groupSlug: SLUG, id: chosen.id, chosen: { recipeId: seeded.puttanesca }, previous: chosen.previous,
    })
    await seeded.as.mutation(api.tasks.moveToList, { groupSlug: SLUG, taskId: item._id, listId: seeded.list })
    expect(await mondayOffer(seeded, seeded.mon)).toEqual({ kind: 'less', to: { quantity: 2, unit: 'blik' } })
  })

  test('an item moved between two lists off the grocery lists keeps when it left them (APP-2045)', async () => {
    const seeded = await seed()
    await addWeek(seeded)
    const [item] = await chickpeas(seeded)
    const chores = await choresList(seeded)
    await seeded.as.mutation(api.tasks.moveToList, { groupSlug: SLUG, taskId: item._id, listId: chores })
    const left = (await rows(seeded.t, chores))[0].leftGroceries?.at
    expect(left).toEqual(expect.any(Number))
    const other = await choresList(seeded)
    await seeded.as.mutation(api.tasks.moveToList, { groupSlug: SLUG, taskId: item._id, listId: other })
    expect((await rows(seeded.t, other))[0].leftGroceries?.at).toBe(left)
  })

  test('an old restore replayed after the row it led to changed its dish in place and went moves that dish’s share (APP-2027)', async () => {
    const seeded = await seed()
    await addWeek(seeded)
    const dish = await dishOf(seeded, seeded.mon)
    const mon = await remove(seeded, seeded.mon)
    const taken = await takeAll(seeded, seeded.mon, dish)
    const thu = await remove(seeded, seeded.thu)
    const thu2 = await undo(seeded, thu)
    const chosen = await seeded.as.mutation(api.mealIdeas.choose, {
      groupSlug: SLUG,
      date: THU,
      slot: 'dinner',
      recipeId: seeded.puttanesca,
      replaceId: thu2,
    })
    await curryShared(seeded, false)
    await seeded.as.mutation(api.mealIdeas.unchoose, {
      groupSlug: SLUG,
      id: chosen.id,
      chosen: { recipeId: seeded.puttanesca },
      previous: chosen.previous,
    })
    expect(await dishOf(seeded, thu2)).toBe('none')
    await remove(seeded, thu2)
    await curryShared(seeded, true)
    // Thursday's first Undo, replayed: it comes back on curry again.
    const thu3 = await undo(seeded, thu)
    const mon2 = await undo(seeded, mon, taken)
    await expectBoth(seeded, mon2, thu3)
  })

  for (const order of ['Monday back first', 'Thursday restored first'] as const)
    test(`a Recipe chosen again after a swap undone to none: Monday's prompt is the same in either order (${order}, APP-2027)`, async () => {
      const seeded = await seed()
      await addWeek(seeded)
      const dish = await dishOf(seeded, seeded.mon)
      const chosen = await seeded.as.mutation(api.mealIdeas.choose, {
        groupSlug: SLUG,
        date: THU,
        slot: 'dinner',
        recipeId: seeded.puttanesca,
        replaceId: seeded.thu,
      })
      const mon = await remove(seeded, seeded.mon)
      const taken = await takeAll(seeded, seeded.mon, dish)
      await curryShared(seeded, false)
      await seeded.as.mutation(api.mealIdeas.unchoose, {
        groupSlug: SLUG,
        id: chosen.id,
        chosen: { recipeId: seeded.puttanesca },
        previous: chosen.previous,
      })
      await curryShared(seeded, true)
      await seeded.as.mutation(api.mealIdeas.choose, {
        groupSlug: SLUG,
        date: THU,
        slot: 'dinner',
        recipeId: seeded.curry,
        replaceId: seeded.thu,
      })
      let mon2: Id<'plannedDinners'>
      if (order === 'Monday back first') {
        mon2 = await undo(seeded, mon, taken)
        await undo(seeded, await remove(seeded, seeded.thu))
      } else {
        await undo(seeded, await remove(seeded, seeded.thu))
        mon2 = await undo(seeded, mon, taken)
      }
      // Thursday's tins were for the curry it swapped away from, then for
      // none: chosen again is a new curry, as it would be on the list.
      expect(await mondayOffer(seeded, mon2)).toEqual({ kind: 'remove' })
    })

  test('an old restore replayed after the row it led to was chosen again moves that choice’s fresh share (APP-2027)', async () => {
    const seeded = await seed()
    await addWeek(seeded)
    const thu = await remove(seeded, seeded.thu)
    const thu2 = await undo(seeded, thu)
    const chosen = await seeded.as.mutation(api.mealIdeas.choose, {
      groupSlug: SLUG,
      date: THU,
      slot: 'dinner',
      recipeId: seeded.puttanesca,
      replaceId: thu2,
    })
    await curryShared(seeded, false)
    await seeded.as.mutation(api.mealIdeas.unchoose, {
      groupSlug: SLUG,
      id: chosen.id,
      chosen: { recipeId: seeded.puttanesca },
      previous: chosen.previous,
    })
    await curryShared(seeded, true)
    await seeded.as.mutation(api.mealIdeas.choose, {
      groupSlug: SLUG,
      date: THU,
      slot: 'dinner',
      recipeId: seeded.curry,
      replaceId: thu2,
    })
    // Coconut milk for the curry chosen again: a fresh share of its dish.
    await seeded.as.mutation(api.groceryLines.add, {
      groupSlug: SLUG,
      listId: seeded.list,
      source: 'Week menu',
      lines: [
        {
          title: 'Kokosmelk',
          quantity: 1,
          unit: 'blik',
          topUp: true,
          source: 'Curry · Thu',
          meals: [{ mealId: thu2, quantity: 1, unit: 'blik', label: 'Curry · Thu' }],
        },
      ],
    })
    await remove(seeded, thu2)
    await curryShared(seeded, false)
    // Thursday's first Undo, replayed: it comes back on none.
    const thu3 = await undo(seeded, thu)
    expect(await dishOf(seeded, thu3)).toBe('none')
    // The fresh curry share went with the row: it takes the dish thu3 holds,
    // so taking thu3 off offers the coconut milk.
    const [milk] = (await rows(seeded.t, seeded.list)).filter((row) => row.title === 'Kokosmelk')
    expect(milk.mealShares?.map((share) => [share.mealId, share.dish])).toEqual([[thu3, 'none']])
    await seeded.as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: thu3 })
    const offer = await seeded.as.query(api.mealGroceries.offer, { groupSlug: SLUG, mealId: thu3, dish: 'none' })
    expect(offer.map((row) => row.title).sort()).toEqual(['Kikkererwten', 'Kokosmelk'])
  })

  for (const order of ['groceries back last', 'groceries back before the row goes'] as const)
    test(`a replayed restore's shortcut keeps the dish change of the row in between (${order}, APP-2027)`, async () => {
      const seeded = await seed()
      await addWeek(seeded)
      const dish = await dishOf(seeded, seeded.mon)
      const thu = await remove(seeded, seeded.thu)
      const mon = await remove(seeded, seeded.mon)
      const taken = await takeAll(seeded, seeded.mon, dish)
      const thu2 = await undo(seeded, thu)
      const chosen = await seeded.as.mutation(api.mealIdeas.choose, {
        groupSlug: SLUG,
        date: THU,
        slot: 'dinner',
        recipeId: seeded.puttanesca,
        replaceId: thu2,
      })
      await curryShared(seeded, false)
      await seeded.as.mutation(api.mealIdeas.unchoose, {
        groupSlug: SLUG,
        id: chosen.id,
        chosen: { recipeId: seeded.puttanesca },
        previous: chosen.previous,
      })
      await curryShared(seeded, true)
      await seeded.as.mutation(api.mealIdeas.choose, {
        groupSlug: SLUG,
        date: THU,
        slot: 'dinner',
        recipeId: seeded.curry,
        replaceId: thu2,
      })
      let mon2: Id<'plannedDinners'>
      if (order === 'groceries back last') {
        await remove(seeded, thu2)
        await undo(seeded, thu)
        mon2 = await undo(seeded, mon, taken)
      } else {
        mon2 = await undo(seeded, mon, taken)
        await remove(seeded, thu2)
        await undo(seeded, thu)
      }
      // Thursday's tins became none's on the row in between, then curry was
      // chosen anew: they are departed, in either order.
      expect(await mondayOffer(seeded, mon2)).toEqual({ kind: 'remove' })
    })

  for (const order of ['Monday back last', 'Monday back before the replay'] as const)
    test(`a replay of a pasta restore past a row undone to none offers 4 → 2 in either order (${order}, APP-2027)`, async () => {
      const seeded = await seed()
      await addWeek(seeded)
      const dish = await dishOf(seeded, seeded.mon)
      const pasta = (replaceId: Id<'plannedDinners'>) =>
        seeded.as.mutation(api.mealIdeas.choose, {
          groupSlug: SLUG,
          date: THU,
          slot: 'dinner',
          recipeId: seeded.puttanesca,
          replaceId,
        })
      await pasta(seeded.thu)
      const mon = await remove(seeded, seeded.mon)
      const taken = await takeAll(seeded, seeded.mon, dish)
      const thu = await remove(seeded, seeded.thu)
      const thu2 = await undo(seeded, thu)
      await seeded.as.mutation(api.mealIdeas.choose, {
        groupSlug: SLUG,
        date: THU,
        slot: 'dinner',
        recipeId: seeded.curry,
        replaceId: thu2,
      })
      const back = await pasta(thu2)
      await seeded.t.run((ctx) => ctx.db.delete(seeded.curry))
      await seeded.as.mutation(api.mealIdeas.unchoose, {
        groupSlug: SLUG,
        id: back.id,
        chosen: { recipeId: seeded.puttanesca },
        previous: back.previous,
      })
      expect(await dishOf(seeded, thu2)).toBe('none')
      let mon2: Id<'plannedDinners'>
      if (order === 'Monday back last') {
        await remove(seeded, thu2)
        await undo(seeded, thu)
        mon2 = await undo(seeded, mon, taken)
      } else {
        mon2 = await undo(seeded, mon, taken)
        await remove(seeded, thu2)
        await undo(seeded, thu)
      }
      expect(await mondayOffer(seeded, mon2)).toEqual({ kind: 'less', to: { quantity: 2, unit: 'blik' } })
    })

  test('three dinners on one item, Undo of the second removal before the first', async () => {
    const seeded = await seed()
    const { as, t, list, wed, thu, mon } = seeded
    const dishes = { wed: await dishOf(seeded, wed), thu: await dishOf(seeded, thu), mon: await dishOf(seeded, mon) }
    await as.mutation(api.groceryLines.add, {
      groupSlug: SLUG,
      listId: list,
      lines: [
        {
          title: 'Bonen',
          quantity: 6,
          unit: 'blik',
          topUp: true,
          meals: [wed, thu, mon].map((mealId) => ({ mealId, quantity: 2, unit: 'blik' as const })),
        },
      ],
    })
    const a = await remove(seeded, mon)
    const aTaken = await takeAll(seeded, mon, dishes.mon)
    const b = await remove(seeded, thu)
    const bTaken = await takeAll(seeded, thu, dishes.thu)
    const beans = async () => (await rows(t, list)).find((row) => row.title === 'Bonen')!
    expect((await beans()).quantity).toBe(2)
    const thu2 = await undo(seeded, b, bTaken)
    const mon2 = await undo(seeded, a, aTaken)
    const item = await beans()
    expect(item.quantity).toBe(6)
    expect(item.mealShares?.map((share) => share.mealId).sort()).toEqual([wed, thu2, mon2].sort())
  })

  test('a second put-back of the same snapshot adds nothing', async () => {
    const { seeded, monTaken, thuTaken } = await twoTakeOffs()
    expect(await seeded.as.mutation(api.mealGroceries.putBack, { groupSlug: SLUG, taken: thuTaken })).toBe(1)
    expect(await seeded.as.mutation(api.mealGroceries.putBack, { groupSlug: SLUG, taken: monTaken })).toBe(1)
    expect(await seeded.as.mutation(api.mealGroceries.putBack, { groupSlug: SLUG, taken: thuTaken })).toBe(0)
    expect(await seeded.as.mutation(api.mealGroceries.putBack, { groupSlug: SLUG, taken: monTaken })).toBe(0)
    const items = await chickpeas(seeded)
    expect(items).toHaveLength(1)
    expect(items[0].quantity).toBe(4)
  })

  test('a note the person wrote comes back in either order', async () => {
    for (const order of ['mon-first', 'thu-first'] as const) {
      const seeded = await seed()
      await addWeek(seeded)
      const [item] = await chickpeas(seeded)
      await seeded.t.run((ctx) => ctx.db.patch(item._id, { notes: 'De biologische' }))
      const dish = await dishOf(seeded, seeded.mon)
      const mon = await remove(seeded, seeded.mon)
      const monTaken = await takeAll(seeded, seeded.mon, dish)
      const thu = await remove(seeded, seeded.thu)
      const thuTaken = await takeAll(seeded, seeded.thu, dish)
      if (order === 'mon-first') {
        await undo(seeded, mon, monTaken)
        await undo(seeded, thu, thuTaken)
      } else {
        await undo(seeded, thu, thuTaken)
        await undo(seeded, mon, monTaken)
      }
      const [back] = await chickpeas(seeded)
      expect(back).toMatchObject({ quantity: 4, notes: 'De biologische' })
    }
  })

  test('an item whose unit was changed since is left as the person made it', async () => {
    const seeded = await seed()
    await addWeek(seeded)
    const dish = await dishOf(seeded, seeded.mon)
    await remove(seeded, seeded.mon)
    const monTaken = await takeAll(seeded, seeded.mon, dish)
    const [item] = await chickpeas(seeded)
    await seeded.t.run((ctx) =>
      ctx.db.patch(item._id, { quantity: 400, unit: 'g', mealShares: undefined, mealMade: undefined }),
    )
    expect(await seeded.as.mutation(api.mealGroceries.putBack, { groupSlug: SLUG, taken: monTaken })).toBe(0)
    const [after] = await chickpeas(seeded)
    expect(after).toMatchObject({ quantity: 400, unit: 'g' })
    expect(after.mealShares).toBeUndefined()
  })

  test('a dinner restored, removed again, and restored after the other one’s Undo keeps its share', async () => {
    const { seeded, mon, thu, taken } = await oneTakeOff()
    const thu2 = await undo(seeded, thu)
    const again = await remove(seeded, thu2)
    const mon2 = await undo(seeded, mon, taken)
    const thu3 = await undo(seeded, again)
    await expectBoth(seeded, mon2, thu3)
  })

  test('an item put back, taken off again, and put back after the other Undo stays one item', async () => {
    const { seeded, mon, thu, monTaken, thuTaken } = await twoTakeOffs()
    const mon2 = await undo(seeded, mon, monTaken)
    const again = await remove(seeded, mon2)
    const retaken = await takeAll(seeded, mon2, again.dish)
    const thu2 = await undo(seeded, thu, thuTaken)
    const mon3 = await undo(seeded, again, retaken)
    await expectBoth(seeded, mon3, thu2)
  })

  test('an item moved to another grocery list since is left alone', async () => {
    const seeded = await seed()
    await addWeek(seeded)
    const [{ _id: taskId }] = await chickpeas(seeded)
    const mon = await remove(seeded, seeded.mon)
    const monTaken = await takeAll(seeded, seeded.mon, mon.dish)
    const listId = await seeded.t.run(async (ctx) =>
      ctx.db.insert('taskLists', {
        groupId: (await ctx.db.get(seeded.list))!.groupId,
        name: 'Markt',
        provider: 'local',
        order: 1,
        kind: 'groceries',
      }),
    )
    await seeded.as.mutation(api.tasks.moveToList, { groupSlug: SLUG, taskId, listId })
    const before = await rows(seeded.t, listId)
    await undo(seeded, mon, monTaken)
    expect(await rows(seeded.t, listId)).toEqual(before)
  })

  test('a share already back in another unit of the same measure is not counted twice', async () => {
    const seeded = await seed()
    const { as, mon, thu, wed, list, t } = seeded
    const add = (quantity: number, meals: Array<{ mealId: Id<'plannedDinners'>; quantity: number; unit: 'kg' | 'g' }>) =>
      as.mutation(api.groceryLines.add, {
        groupSlug: SLUG,
        listId: list,
        lines: [{ title: 'Bloem', quantity, unit: 'kg', topUp: true, meals }],
      })
    await add(3, [
      { mealId: mon, quantity: 1, unit: 'kg' },
      { mealId: thu, quantity: 1000, unit: 'g' },
      { mealId: wed, quantity: 1, unit: 'kg' },
    ])
    const a = await remove(seeded, mon)
    const b = await remove(seeded, thu)
    const taken = await takeAll(seeded, mon, a.dish)
    expect((await rows(t, list))[0].quantity).toBe(1)
    const thu2 = await undo(seeded, b)
    await add(1, [{ mealId: thu2, quantity: 1000, unit: 'g' }])
    expect((await rows(t, list))[0].quantity).toBe(2)
    await undo(seeded, a, taken)
    expect((await rows(t, list))[0].quantity).toBe(3)
  })

  /** Monday's prompt takes 4 → 2, then the person moves the item to another list. */
  async function movedAfterReduction(groceries: boolean) {
    const seeded = await seed()
    await addWeek(seeded)
    const [item] = await chickpeas(seeded)
    const mon = await remove(seeded, seeded.mon)
    const monTaken = await takeAll(seeded, seeded.mon, mon.dish)
    const other = await seeded.t.run(async (ctx) =>
      ctx.db.insert('taskLists', {
        groupId: (await ctx.db.get(seeded.list))!.groupId,
        name: groceries ? 'Markt' : 'Klusjes',
        provider: 'local',
        order: 2,
        ...(groceries ? { kind: 'groceries' as const } : {}),
      }),
    )
    await seeded.as.mutation(api.tasks.moveToList, { groupSlug: SLUG, taskId: item._id, listId: other })
    return { seeded, mon, monTaken, other }
  }

  for (const order of ['Monday first', 'Thursday first'] as const)
    test(`an item moved between the two prompts: each dinner's tins come back on its own list (${order})`, async () => {
      const { seeded, mon, monTaken, other } = await movedAfterReduction(true)
      const thu = await remove(seeded, seeded.thu)
      const thuTaken = await takeAll(seeded, seeded.thu, thu.dish)
      let mon2: Id<'plannedDinners'>
      let thu2: Id<'plannedDinners'>
      if (order === 'Monday first') {
        mon2 = await undo(seeded, mon, monTaken)
        thu2 = await undo(seeded, thu, thuTaken)
      } else {
        thu2 = await undo(seeded, thu, thuTaken)
        mon2 = await undo(seeded, mon, monTaken)
      }
      expect(await chickpeas(seeded)).toMatchObject([{ quantity: 2, mealShares: [{ mealId: mon2 }] }])
      expect(await rows(seeded.t, other)).toMatchObject([{ quantity: 2, mealShares: [{ mealId: thu2 }] }])
    })

  test('an item moved off the grocery lists: its tins come back once, however often Undo runs', async () => {
    const { seeded, monTaken, other } = await movedAfterReduction(false)
    const before = await rows(seeded.t, other)
    const put = () => seeded.as.mutation(api.mealGroceries.putBack, { groupSlug: SLUG, taken: monTaken })
    expect(await put()).toBe(1)
    expect(await put()).toBe(0)
    expect(await rows(seeded.t, other)).toEqual(before)
    expect(await chickpeas(seeded)).toMatchObject([{ quantity: 2 }])
  })

  test('a reduced snapshot from before lists were recorded puts nothing back', async () => {
    const { seeded, mon, monTaken, other } = await movedAfterReduction(true)
    const legacy = monTaken.map((item) => {
      if (item.kind !== 'reduced') return item
      const { listId, order, category, ...rest } = item
      return rest
    })
    const before = await rows(seeded.t, other)
    await undo(seeded, mon, legacy)
    expect(await rows(seeded.t, other)).toEqual(before)
  })

  test('a restored item moved off the grocery lists does not split the later Undos', async () => {
    const seeded = await seed()
    const { as, t, list, mon, thu, wed } = seeded
    await as.mutation(api.groceryLines.add, {
      groupSlug: SLUG,
      listId: list,
      lines: [
        {
          title: 'Kikkererwten',
          quantity: 6,
          unit: 'blik',
          topUp: true,
          meals: [mon, thu, wed].map((mealId) => ({ mealId, quantity: 2, unit: 'blik' as const })),
        },
      ],
    })
    const snapshots: Array<{
      meal: Awaited<ReturnType<typeof remove>>
      taken: Awaited<ReturnType<typeof takeAll>>
    }> = []
    for (const id of [mon, thu, wed]) {
      const meal = await remove(seeded, id)
      snapshots.push({ meal, taken: await takeAll(seeded, id, meal.dish) })
    }
    const restore = (i: number) => undo(seeded, snapshots[i].meal, snapshots[i].taken)
    await restore(0)
    const [item] = await chickpeas(seeded)
    const chores = await t.run(async (ctx) =>
      ctx.db.insert('taskLists', { groupId: (await ctx.db.get(list))!.groupId, name: 'Klusjes', provider: 'local', order: 2 }),
    )
    await as.mutation(api.tasks.moveToList, { groupSlug: SLUG, taskId: item._id, listId: chores })
    const before = await rows(t, chores)
    const thu2 = await restore(1)
    const wed2 = await restore(2)
    expect(await rows(t, chores)).toEqual(before)
    expect((await chickpeas(seeded)).map((row) => ({ quantity: row.quantity, meals: row.mealShares?.map((share) => share.mealId) }))).toEqual([
      { quantity: 4, meals: [thu2, wed2] },
    ])
  })

  test('an older Undo of a dinner restored and removed since takes over its share', async () => {
    const { seeded, mon, thu, taken } = await oneTakeOff()
    const thu2 = await undo(seeded, thu)
    await remove(seeded, thu2)
    const mon2 = await undo(seeded, mon, taken)
    // Thursday's first Undo, again: its slot is free.
    const thu3 = await undo(seeded, thu)
    await expectBoth(seeded, mon2, thu3)
  })

  test('a chain of 32 restores before the other Undo still holds, for dinners and items', async () => {
    const one = await oneTakeOff()
    let thu = await undo(one.seeded, one.thu)
    for (let i = 1; i < 32; i++) thu = await undo(one.seeded, await remove(one.seeded, thu))
    await expectBoth(one.seeded, await undo(one.seeded, one.mon, one.taken), thu)

    const two = await twoTakeOffs()
    let mon = await undo(two.seeded, two.mon, two.monTaken)
    for (let i = 1; i < 32; i++) {
      const removed = await remove(two.seeded, mon)
      mon = await undo(two.seeded, removed, await takeAll(two.seeded, mon, removed.dish))
    }
    await expectBoth(two.seeded, mon, await undo(two.seeded, two.thu, two.thuTaken))
  })

  test('a put-back never changes an item of the same name on another list', async () => {
    const { seeded, monTaken, thuTaken } = await twoTakeOffs()
    const { t, as } = seeded
    const other = await t.run(async (ctx) => {
      const home = (await ctx.db.query('groups').collect()).find((group) => group.slug === SLUG)!
      const listId = await ctx.db.insert('taskLists', {
        groupId: home._id,
        name: 'Markt',
        provider: 'local',
        order: 1,
        kind: 'groceries',
      })
      const users = await ctx.db.query('users').collect()
      const taskId = await ctx.db.insert('tasks', {
        listId,
        title: 'Kikkererwten',
        order: 0,
        done: false,
        createdBy: users[0]._id,
        quantity: 1,
        unit: 'blik',
      })
      return { listId, taskId }
    })
    // Monday's Undo first: Thursday's took the item, so Monday's two come back
    // on its own list, never on the market's row.
    await as.mutation(api.mealGroceries.putBack, { groupSlug: SLUG, taken: monTaken })
    await as.mutation(api.mealGroceries.putBack, { groupSlug: SLUG, taken: thuTaken })
    const theirs = await t.run((ctx) => ctx.db.get(other.taskId))
    expect(theirs).toMatchObject({ quantity: 1, unit: 'blik' })
    expect(theirs?.mealShares).toBeUndefined()
    const [ours] = await chickpeas(seeded)
    expect(ours).toMatchObject({ listId: seeded.list, quantity: 4 })
  })
  test('replaying an Undo after its dinner was restored and removed again adds nothing twice', async () => {
    for (const kind of ['one', 'two'] as const) {
      const source = kind === 'one' ? await oneTakeOff() : await twoTakeOffs()
      const { seeded, mon, thu } = source
      const monTaken = 'taken' in source ? source.taken : source.monTaken
      const thu2 = await undo(seeded, thu, 'thuTaken' in source ? source.thuTaken : undefined)
      const mon2 = await undo(seeded, mon, monTaken)
      // Off again without taking its groceries, then its first Undo again.
      await remove(seeded, mon2)
      await expectBoth(seeded, await undo(seeded, mon, monTaken), thu2)
    }
  })

  test('a share of a dinner restored while its item was off the grocery lists follows it back', async () => {
    const { seeded, mon, monTaken, other } = await movedAfterReduction(false)
    const thu2 = await undo(seeded, await remove(seeded, seeded.thu))
    const [item] = await rows(seeded.t, other)
    await seeded.as.mutation(api.tasks.moveToList, {
      groupSlug: SLUG,
      taskId: item._id,
      listId: seeded.list,
    })
    await expectBoth(seeded, await undo(seeded, mon, monTaken), thu2)
  })

  test('a repeat put-back after the item came back to its list adds nothing', async () => {
    const { seeded, mon, monTaken, other } = await movedAfterReduction(true)
    await undo(seeded, mon, monTaken)
    const [item] = await rows(seeded.t, other)
    await seeded.as.mutation(api.tasks.moveToList, {
      groupSlug: SLUG,
      taskId: item._id,
      listId: seeded.list,
    })
    expect(
      await seeded.as.mutation(api.mealGroceries.putBack, { groupSlug: SLUG, taken: monTaken }),
    ).toBe(0)
    const items = await chickpeas(seeded)
    expect(items.reduce((sum, row) => sum + (row.quantity ?? 0), 0)).toBe(4)
  })

  test('an old Undo of a dinner restored 32 times stays within limits on a long list', async () => {
    const { seeded, mon, thu, taken } = await oneTakeOff(true)
    let snapshot = thu
    for (let i = 0; i < 32; i++) snapshot = await remove(seeded, await undo(seeded, snapshot))
    await seeded.t.run(async (ctx) => {
      const user = (await ctx.db.query('users').first())!._id
      for (let i = 0; i < 1000; i++)
        await ctx.db.insert('tasks', {
          createdBy: user,
          listId: seeded.list,
          title: `Bought ${i}`,
          done: true,
          order: i,
        })
    })
    const thu2 = await undo(seeded, thu)
    await expectBoth(seeded, await undo(seeded, mon, taken), thu2)
  })

  test('putting back 100 items for a dinner restored 32 times stays within limits', async () => {
    const seeded = await seed({ limits: true })
    const { t, list, mon, thu, curry } = seeded
    await t.run(async (ctx) => {
      const user = (await ctx.db.query('users').first())!._id
      for (let i = 0; i < 100; i++)
        await ctx.db.insert('tasks', {
          createdBy: user,
          listId: list,
          title: `Item ${i}`,
          done: false,
          order: i,
          quantity: 2,
          unit: 'blik',
          mealMade: true,
          mealShares: [mon, thu].map((mealId) => ({
            mealId,
            dish: mealDish({ recipeId: curry }),
            quantity: 1,
            unit: 'blik' as const,
          })),
        })
    })
    const removed = await remove(seeded, mon)
    let other = await remove(seeded, thu)
    const taken = await takeAll(seeded, mon, removed.dish)
    expect(taken).toHaveLength(100)
    let thuNow = await undo(seeded, other)
    for (let i = 1; i < 32; i++) {
      other = await remove(seeded, thuNow)
      thuNow = await undo(seeded, other)
    }
    const mon2 = await undo(seeded, removed, taken)
    const items = (await rows(t, list)).filter((row) => row.title.startsWith('Item '))
    expect(items).toHaveLength(100)
    expect(
      items.every(
        (row) =>
          row.quantity === 2 &&
          row.mealShares?.map((share) => share.mealId).sort().join() === [mon2, thuNow].sort().join(),
      ),
    ).toBe(true)
  })

  test('Undo leaves an item whose amount the person corrected by hand as they made it', async () => {
    const s = await seed()
    await addWeek(s)
    const mon = await remove(s, s.mon)
    const taken = await takeAll(s, s.mon, mon.dish)
    const [item] = await chickpeas(s)
    await s.as.mutation(api.tasks.update, {
      groupSlug: SLUG, taskId: item._id, quantity: 4,
    })
    const [personal] = await chickpeas(s)
    expect(personal.mealShares).toBeUndefined()
    await undo(s, mon, taken)
    expect(await chickpeas(s)).toEqual([personal])
  })

  test('Undo leaves the person’s own amount as they corrected it after the last share went', async () => {
    const s = await seed()
    await s.as.mutation(api.groceryLines.add, {
      groupSlug: SLUG,
      listId: s.list,
      lines: [{ title: 'Kikkererwten', quantity: 3, unit: 'blik', topUp: true }],
    })
    await s.as.mutation(api.groceryLines.add, {
      groupSlug: SLUG,
      listId: s.list,
      lines: [
        {
          title: 'Kikkererwten',
          quantity: 2,
          unit: 'blik',
          topUp: true,
          meals: [{ mealId: s.mon, quantity: 2, unit: 'blik' }],
        },
      ],
    })
    const mon = await remove(s, s.mon)
    const taken = await takeAll(s, s.mon, mon.dish)
    const [item] = await chickpeas(s)
    expect(item).toMatchObject({ quantity: 3 })
    expect(item.mealShares).toBeUndefined()
    await s.as.mutation(api.tasks.update, { groupSlug: SLUG, taskId: item._id, quantity: 4 })
    const [personal] = await chickpeas(s)
    await undo(s, mon, taken)
    expect(await chickpeas(s)).toEqual([personal])
  })

  test('a hand edit uses up only its own Group’s Undos', async () => {
    const s = await seed()
    await addWeek(s)
    const [item] = await chickpeas(s)
    const theirs = await s.t.run(async (ctx) => {
      const other = (await ctx.db.query('groups').collect()).find((group) => group.slug === 'other')!
      return await ctx.db.insert('groceryUndos', { groupId: other._id, taskId: item._id, listId: item.listId })
    })
    await s.as.mutation(api.tasks.update, { groupSlug: SLUG, taskId: item._id, quantity: 5 })
    expect(await s.t.run((ctx) => ctx.db.get(theirs))).not.toBeNull()
  })

  test('a put-back naming another Group’s item never links to it', async () => {
    const s = await seed()
    await addWeek(s)
    const mon = await remove(s, s.mon)
    const [taken] = (await takeAll(s, s.mon, mon.dish)) as Array<{ kind: 'reduced' } & Record<string, unknown>>
    const foreign = await s.t.run(async (ctx) => {
      const other = (await ctx.db.query('groups').collect()).find((group) => group.slug === 'other')!
      const listId = await ctx.db.insert('taskLists', { groupId: other._id, name: 'Lijst', provider: 'local', order: 0 })
      const user = (await ctx.db.query('users').first())!._id
      return await ctx.db.insert('tasks', { listId, title: 'Kikkererwten', order: 0, done: false, createdBy: user })
    })
    const [item] = await chickpeas(s)
    await s.t.run((ctx) => ctx.db.delete(item._id))
    const { undoId, ...legacy } = taken
    await s.as.mutation(api.mealGroceries.putBack, {
      groupSlug: SLUG,
      taken: [{ ...legacy, taskId: foreign } as never],
    })
    const links = await s.t.run((ctx) => ctx.db.query('groceryRestores').collect())
    expect(links.some((link) => link.from === foreign)).toBe(false)
  })

  test('a hand edit on one list leaves the Undo of the line’s row on another list', async () => {
    const { seeded: s, mon, monTaken, other } = await movedAfterReduction(true)
    const thu = await remove(s, s.thu)
    const taken = await takeAll(s, s.thu, thu.dish)
    await undo(s, mon, monTaken)
    const [m] = await chickpeas(s)
    await s.as.mutation(api.tasks.update, {
      groupSlug: SLUG,
      taskId: m._id,
      quantity: 3,
    })
    const id = await undo(s, thu, taken)
    expect(await rows(s.t, other)).toMatchObject([
      { quantity: 2, mealShares: [{ mealId: id }] },
    ])
  })

  test('what a dinner took comes back as its own, taken off again with it, when the rest moved away', async () => {
    const s = await seed()
    const add = (
      quantity: number,
      meals?: {
        mealId: Id<'plannedDinners'>
        quantity: number
        unit: 'blik'
      }[],
    ) =>
      s.as.mutation(api.groceryLines.add, {
        groupSlug: SLUG,
        listId: s.list,
        lines: [
          { title: 'Kikkererwten', quantity, unit: 'blik', topUp: true, meals },
        ],
      })
    await add(3)
    await add(2, [{ mealId: s.mon, quantity: 2, unit: 'blik' }])
    const m = await remove(s, s.mon)
    const taken = await takeAll(s, s.mon, m.dish)
    const [own] = await chickpeas(s)
    const listId = await s.t.run(async (ctx) =>
      ctx.db.insert('taskLists', {
        groupId: (await ctx.db.get(s.list))!.groupId,
        name: 'Other',
        kind: 'groceries',
        provider: 'local',
        order: 2,
      }),
    )
    await s.as.mutation(api.tasks.moveToList, {
      groupSlug: SLUG,
      taskId: own._id,
      listId,
    })
    const id = await undo(s, m, taken)
    expect(await chickpeas(s)).toMatchObject([
      { quantity: 2, mealShares: [{ mealId: id }] },
    ])
    const again = await remove(s, id)
    expect(await takeAll(s, id, again.dish)).toMatchObject([
      { kind: 'removed', quantity: 2 },
    ])
  })

  test('putting back 100 items with 34 set-aside dinners each stays within limits', async () => {
    const s = await seed({ limits: true })
    const ids = await s.t.run(async (ctx) => {
      const groupId = (await ctx.db.get(s.list))!.groupId
      const meals = []
      for (let i = 0; i < 34; i++)
        meals.push(
          await ctx.db.insert('plannedDinners', {
            groupId,
            date: new Date(Date.UTC(2027, 1, 1 + i)).toISOString().slice(0, 10),
            title: 'Soup',
            slot: 'dinner',
          }),
        )
      return meals
    })
    for (const batch of [ids.slice(0, 17), [...ids.slice(17), s.mon]])
      await s.as.mutation(api.groceryLines.add, {
        groupSlug: SLUG,
        listId: s.list,
        lines: Array.from({ length: 100 }, (_, i) => ({
          title: 'Item ' + i,
          topUp: true,
          meals: batch.map((mealId) => ({ mealId })),
        })),
      })
    for (const id of ids) await remove(s, id)
    const mon = await remove(s, s.mon)
    const taken = await takeAll(s, s.mon, mon.dish)
    expect(taken).toHaveLength(100)
    expect(taken[0].kind === 'removed' && taken[0].retiredShares).toHaveLength(
      34,
    )
    await undo(s, mon, taken)
    expect(await rows(s.t, s.list)).toHaveLength(100)
  }, 60000)

  test('putting back 100 items with 34 set-aside dinners after a thousand restore links stays within limits (APP-2027)', async () => {
    const s = await seed({ limits: true })
    const ids = await s.t.run(async (ctx) => {
      const groupId = (await ctx.db.get(s.list))!.groupId
      const meals = []
      for (let i = 0; i < 34; i++)
        meals.push(
          await ctx.db.insert('plannedDinners', {
            groupId,
            date: new Date(Date.UTC(2027, 1, 1 + i)).toISOString().slice(0, 10),
            title: 'Soup',
            slot: 'dinner',
          }),
        )
      return meals
    })
    for (const batch of [ids.slice(0, 17), [...ids.slice(17), s.mon]])
      await s.as.mutation(api.groceryLines.add, {
        groupSlug: SLUG,
        listId: s.list,
        lines: Array.from({ length: 100 }, (_, i) => ({
          title: 'Item ' + i,
          topUp: true,
          meals: batch.map((mealId) => ({ mealId })),
        })),
      })
    for (const id of ids) await remove(s, id)
    const mon = await remove(s, s.mon)
    const taken = await takeAll(s, s.mon, mon.dish)
    // An unrelated dinner's first Undo replayed and its row removed, 45 times:
    // over a thousand restore links since the snapshot.
    const wed = await remove(s, s.wed)
    for (let i = 0; i < 45; i++) await remove(s, await undo(s, wed))
    const links = await s.t.run(async (ctx) => (await ctx.db.query('plannedDinnerRestores').collect()).length)
    expect(links).toBeGreaterThan(1000)
    await undo(s, mon, taken)
    expect(await rows(s.t, s.list)).toHaveLength(100)
  }, 120000)

  test('an item back on its list after eight days still names the dinner Undo put back', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(new Date('2026-12-01T00:00:00Z'))
      const s = await seed()
      await addWeek(s)
      const [item] = await chickpeas(s)
      const chores = await s.t.run(async (ctx) =>
        ctx.db.insert('taskLists', {
          groupId: (await ctx.db.get(s.list))!.groupId,
          name: 'Chores',
          provider: 'local',
          order: 2,
        }),
      )
      const move = (listId: Id<'taskLists'>) =>
        s.as.mutation(api.tasks.moveToList, {
          groupSlug: SLUG,
          taskId: item._id,
          listId,
        })
      await move(chores)
      const thu = await undo(s, await remove(s, s.thu))
      vi.setSystemTime(new Date('2026-12-09T00:00:00Z'))
      await undo(s, await remove(s, s.wed))
      await move(s.list)
      const m = await remove(s, s.mon)
      const offer = await s.as.query(api.mealGroceries.offer, {
        groupSlug: SLUG,
        mealId: s.mon,
        dish: m.dish,
      })
      expect(offer[0]?.change).toEqual({
        kind: 'less',
        to: { quantity: 2, unit: 'blik' },
      })
      expect(
        (await chickpeas(s))[0].mealShares?.map((x) => x.mealId),
      ).toContain(thu)
    } finally {
      vi.useRealTimers()
    }
  })

  test('Undo leaves a personal note the person cleared after the reduction', async () => {
    const s = await seed()
    await addWeek(s)
    const [item] = await chickpeas(s)
    await s.as.mutation(api.tasks.update, { groupSlug: SLUG, taskId: item._id, notes: 'Biologisch' })
    const mon = await remove(s, s.mon)
    const taken = await takeAll(s, s.mon, mon.dish)
    await s.as.mutation(api.tasks.update, { groupSlug: SLUG, taskId: item._id, notes: null })
    await undo(s, mon, taken)
    const [after] = await chickpeas(s)
    expect(after.quantity).toBe(4)
    expect(after.notes).not.toBe('Biologisch')
  })

  test('Undo leaves an item the person deleted after the reduction gone', async () => {
    const s = await seed()
    await addWeek(s)
    const mon = await remove(s, s.mon)
    const taken = await takeAll(s, s.mon, mon.dish)
    const [item] = await chickpeas(s)
    await s.as.mutation(api.tasks.remove, { groupSlug: SLUG, taskId: item._id })
    await undo(s, mon, taken)
    expect(await chickpeas(s)).toEqual([])
  })

  test('a hand edit leaves the Undo of a row still there that its line came from', async () => {
    const s = await seed()
    const groupSlug = SLUG
    await s.as.mutation(api.groceryLines.add, {
      groupSlug, listId: s.list,
      lines: [{ title: 'Kikkererwten', quantity: 6, unit: 'blik', topUp: true,
        meals: [s.mon, s.thu, s.wed].map(mealId => ({ mealId, quantity: 2, unit: 'blik' as const })) }],
    })
    const [original] = await chickpeas(s)
    const other = await s.t.run(async ctx => ctx.db.insert('taskLists', {
      groupId: (await ctx.db.get(s.list))!.groupId, name: 'Market',
      kind: 'groceries', provider: 'local', order: 2,
    }))
    const move = (taskId: Id<'tasks'>) => s.as.mutation(api.tasks.moveToList,
      { groupSlug, taskId, listId: other })
    const mon = await remove(s, s.mon)
    const monTaken = await takeAll(s, s.mon, mon.dish)
    await move(original._id)
    await undo(s, mon, monTaken)
    const [m] = await chickpeas(s)
    const thu = await remove(s, s.thu)
    const taken = await takeAll(s, s.thu, thu.dish)
    expect(taken).toMatchObject([{ kind: 'reduced', taskId: original._id }])
    await move(m._id)
    await s.as.mutation(api.tasks.update, { groupSlug, taskId: m._id, quantity: 3 })
    const thu2 = await undo(s, thu, taken)
    const restored = await s.t.run(ctx => ctx.db.get(original._id))
    expect(restored?.quantity).toBe(4)
    expect(restored?.mealShares?.map(x => x.mealId)).toContain(thu2)
  })

  test('an item back on its list after a swap was undone sets aside the swapped-in dish’s share', async () => {
    const s = await seed()
    const groupSlug = SLUG
    const addOil = (meals: { mealId: Id<'plannedDinners'>; label: string }[]) =>
      s.as.mutation(api.groceryLines.add, {
        groupSlug, listId: s.list, lines: [{ title: 'Oil', topUp: true, meals }],
      })
    await addOil([{ mealId: s.wed, label: 'Pasta' }, { mealId: s.thu, label: 'Thu' }])
    const chosen = { recipeId: s.curry }
    const { id, previous } = await s.as.mutation(api.mealIdeas.choose, {
      groupSlug, date: WED, slot: 'dinner', replaceId: s.wed, ...chosen,
    })
    await addOil([{ mealId: id, label: 'Curry' }])
    const [item] = await rows(s.t, s.list)
    expect(item.notes).toBe('Thu, Curry')
    const chores = await s.t.run(async ctx => ctx.db.insert('taskLists', {
      groupId: (await ctx.db.get(s.list))!.groupId, name: 'Chores', provider: 'local', order: 2,
    }))
    const move = (listId: Id<'taskLists'>) => s.as.mutation(api.tasks.moveToList,
      { groupSlug, taskId: item._id, listId })
    await move(chores)
    expect(await s.as.mutation(api.mealIdeas.unchoose, { groupSlug, id, chosen, previous })).toBe(true)
    await move(s.list)
    const [oil] = await rows(s.t, s.list)
    expect(oil.mealShares?.map(x => x.label)).toEqual(['Thu', 'Pasta'])
    expect(oil.retiredShares?.map(x => x.label)).toEqual(['Curry'])
    expect(oil.notes).toBe('Thu, Pasta')
  })

  test('putting back 100 items with 12 distinct set-aside dinners each stays within limits', async () => {
    const s = await seed({ limits: true })
    await s.t.run(async ctx => {
      const groupId = (await ctx.db.get(s.list))!.groupId
      const createdBy = (await ctx.db.query('users').first())!._id
      for (let i = 0; i < 100; i++) {
        const retiredShares = []
        for (let j = 0; j < 12; j++) {
          const mealId = await ctx.db.insert('plannedDinners', {
            groupId, title: 'Soup', slot: 'dinner',
            date: new Date(Date.UTC(2023, 0, 1 + i * 12 + j)).toISOString().slice(0, 10),
          })
          await ctx.db.delete(mealId)
          retiredShares.push({ mealId, dish: 'none' })
        }
        await ctx.db.insert('tasks', {
          listId: s.list, createdBy, title: 'Item ' + i, order: i, done: false,
          mealMade: true, retiredShares,
          mealShares: [{ mealId: s.mon, dish: mealDish({ recipeId: s.curry }) }],
        })
      }
    })
    const m = await remove(s, s.mon)
    const taken = await takeAll(s, s.mon, m.dish)
    expect(taken).toHaveLength(100)
    await undo(s, m, taken)
    expect(await rows(s.t, s.list)).toHaveLength(100)
  }, 60000)

  test('Undo leaves a note the person cleared empty', async () => {
    const s = await seed()
    await addWeek(s)
    const [item] = await chickpeas(s)
    const args = { groupSlug: SLUG, taskId: item._id }
    await s.as.mutation(api.tasks.update, { ...args, notes: 'Biologisch' })
    const mon = await remove(s, s.mon)
    const taken = await takeAll(s, s.mon, mon.dish)
    await s.as.mutation(api.tasks.update, { ...args, notes: null })
    expect((await chickpeas(s))[0].notes).toBeUndefined()
    await undo(s, mon, taken)
    expect((await chickpeas(s))[0].notes).toBeUndefined()
  })

  for (const first of ['Mon', 'Thu']) {
    test('checking Monday’s tins on the second list leaves Thursday’s Undo intact, ' + first + ' first', async () => {
      const { seeded: s, mon, monTaken, other } = await movedAfterReduction(true)
      const thu = await remove(s, s.thu)
      const thuTaken = await takeAll(s, s.thu, thu.dish)
      expect(thuTaken).toMatchObject([{ kind: 'removed', listId: other, quantity: 2 }])
      const restoreThu = () => undo(s, thu, thuTaken)
      const early = first === 'Thu' ? await restoreThu() : undefined
      await undo(s, mon, monTaken)
      const [m] = await chickpeas(s)
      const args = { groupSlug: SLUG, taskId: m._id }
      await s.as.mutation(api.tasks.moveToList, { ...args, listId: other })
      await s.as.mutation(api.tasks.update, { ...args, done: true })
      const thu2 = early ?? await restoreThu()
      const items = await rows(s.t, other)
      expect(items.filter(x => x.done)).toMatchObject([{ _id: m._id, quantity: 2 }])
      expect(items.filter(x => !x.done)).toMatchObject([{ quantity: 2, mealShares: [{ mealId: thu2 }] }])
    })
  }

  for (const first of ['Mon', 'Thu']) {
    test('an aisle correction between take-offs survives Undo, ' + first + ' first', async () => {
      const s = await seed({ limits: true })
      await addWeek(s)
      const [item] = await chickpeas(s)
      const args = { groupSlug: SLUG, taskId: item._id }
      await s.as.mutation(api.tasks.update, { ...args, category: 'other', notes: 'Organic' })
      const a = await remove(s, s.mon)
      const aTaken = await takeAll(s, s.mon, a.dish)
      await s.as.mutation(api.tasks.update, { ...args, category: 'tins_sauces', notes: 'No salt' })
      const b = await remove(s, s.thu)
      const bTaken = await takeAll(s, s.thu, b.dish)
      const mon = () => undo(s, a, aTaken)
      const thu = () => undo(s, b, bTaken)
      for (const restore of first === 'Mon' ? [mon, thu] : [thu, mon]) await restore()
      expect(await chickpeas(s)).toMatchObject([
        { quantity: 4, category: 'tins_sauces', notes: 'No salt' },
      ])
    })
  }

  test('clearing the note between take-offs sticks when Monday comes back first', async () => {
    const s = await seed({ limits: true })
    await addWeek(s)
    const [item] = await chickpeas(s)
    const args = { groupSlug: SLUG, taskId: item._id }
    await s.as.mutation(api.tasks.update, { ...args, notes: 'Organic' })
    const a = await remove(s, s.mon)
    const aTaken = await takeAll(s, s.mon, a.dish)
    await s.as.mutation(api.tasks.update, { ...args, notes: null })
    const b = await remove(s, s.thu)
    const bTaken = await takeAll(s, s.thu, b.dish)
    await undo(s, a, aTaken)
    await undo(s, b, bTaken)
    const [back] = await chickpeas(s)
    expect(back.quantity).toBe(4)
    expect(back.notes).toBeUndefined()
  })

  test('a new personal note on the recreated row survives Thursday’s Undo', async () => {
    const { seeded: s, mon, monTaken, thu, thuTaken } = await twoTakeOffs()
    await undo(s, mon, monTaken)
    const [item] = await chickpeas(s)
    await s.as.mutation(api.tasks.update, { groupSlug: SLUG, taskId: item._id, notes: 'No salt' })
    await undo(s, thu, thuTaken)
    const [back] = await chickpeas(s)
    expect(back.quantity).toBe(4)
    expect(back.notes).toBe('No salt')
  })

  test('a later Undo of Monday finds its own row, not the Thursday row put back beside it checked', async () => {
    const { seeded: s, mon, monTaken, thu, thuTaken } = await twoTakeOffs()
    const mon2 = await undo(s, mon, monTaken)
    const [m] = await chickpeas(s)
    const args = { groupSlug: SLUG, taskId: m._id }
    await s.as.mutation(api.tasks.update, { ...args, done: true })
    await undo(s, thu, thuTaken)
    const th = (await chickpeas(s)).find(row => !row.done)!
    await s.as.mutation(api.tasks.update, { groupSlug: SLUG, taskId: th._id, title: 'Beans' })
    await s.as.mutation(api.tasks.update, { ...args, done: false })
    const again = await remove(s, mon2)
    const taken = await takeAll(s, mon2, again.dish)
    expect(taken).toMatchObject([{ kind: 'removed', taskId: m._id, quantity: 2 }])
    const mon3 = await undo(s, again, taken)
    expect(await chickpeas(s)).toMatchObject([{ quantity: 2, mealShares: [{ mealId: mon3 }] }])
  })

  test('an automatic note update during Undo does not undo a later clear', async () => {
    const s = await seed({ limits: true })
    await addWeek(s)
    await s.as.mutation(api.groceryLines.add, {
      groupSlug: SLUG, listId: s.list,
      lines: [{ title: 'Kikkererwten', quantity: 2, unit: 'blik', topUp: true,
        meals: [{ mealId: s.wed, quantity: 2, unit: 'blik', label: 'Pasta · Wed' }] }],
    })
    const a = await remove(s, s.mon)
    const at = await takeAll(s, s.mon, a.dish)
    const b = await remove(s, s.thu)
    const bt = await takeAll(s, s.thu, b.dish)
    const [item] = await chickpeas(s)
    await s.as.mutation(api.tasks.update, { groupSlug: SLUG, taskId: item._id, notes: null })
    const c = await remove(s, s.wed)
    const ct = await takeAll(s, s.wed, c.dish)
    await undo(s, a, at)
    await undo(s, b, bt)
    await undo(s, c, ct)
    const [back] = await chickpeas(s)
    expect(back.quantity).toBe(6)
    expect(back.notes).toBeUndefined()
  })

  test('taking Monday off again keeps the correction made before Thursday went', async () => {
    const s = await seed({ limits: true })
    await addWeek(s)
    const [item] = await chickpeas(s)
    const args = { groupSlug: SLUG, taskId: item._id }
    await s.as.mutation(api.tasks.update, { ...args, category: 'other', notes: 'Organic' })
    const mon = await remove(s, s.mon)
    const mt = await takeAll(s, s.mon, mon.dish)
    await s.as.mutation(api.tasks.update, { ...args, category: 'tins_sauces', notes: 'No salt' })
    const thu = await remove(s, s.thu)
    const tt = await takeAll(s, s.thu, thu.dish)
    const mon2 = await undo(s, mon, mt)
    const again = await remove(s, mon2)
    const taken = await takeAll(s, mon2, again.dish)
    await undo(s, thu, tt)
    await undo(s, again, taken)
    expect(await chickpeas(s)).toMatchObject([
      { quantity: 4, category: 'tins_sauces', notes: 'No salt' },
    ])
  })

  test('a moved row still gets its own Undo after returning beside a renamed put-back', async () => {
    const { seeded: s, mon, monTaken, other } = await movedAfterReduction(true)
    await undo(s, mon, monTaken)
    const [m] = await chickpeas(s)
    await s.as.mutation(api.tasks.update, { groupSlug: SLUG, taskId: m._id, title: 'Beans' })
    const [th] = await rows(s.t, other)
    await s.as.mutation(api.tasks.moveToList, { groupSlug: SLUG, taskId: th._id, listId: s.list })
    const thu = await remove(s, s.thu)
    const taken = await takeAll(s, s.thu, thu.dish)
    expect(taken).toMatchObject([{ kind: 'removed', taskId: th._id, quantity: 2 }])
    const thu2 = await undo(s, thu, taken)
    expect(await chickpeas(s)).toMatchObject([{ quantity: 2, mealShares: [{ mealId: thu2 }] }])
  })

  for (const order of ['ABC', 'CBA']) {
    test('three dinners’ notes end as the last one written, undone ' + order, async () => {
      const s = await seed({ limits: true })
      await addWeek(s)
      await s.as.mutation(api.groceryLines.add, {
        groupSlug: SLUG,
        listId: s.list,
        lines: [
          {
            title: 'Kikkererwten',
            quantity: 2,
            unit: 'blik',
            topUp: true,
            meals: [{ mealId: s.wed, quantity: 2, unit: 'blik', label: 'Pasta · Wed' }],
          },
        ],
      })
      const [item] = await chickpeas(s)
      const args = { groupSlug: SLUG, taskId: item._id }
      const a = await remove(s, s.mon)
      const at = await takeAll(s, s.mon, a.dish)
      await s.as.mutation(api.tasks.update, { ...args, notes: 'Organic' })
      const b = await remove(s, s.thu)
      const bt = await takeAll(s, s.thu, b.dish)
      await s.as.mutation(api.tasks.update, { ...args, notes: 'No salt' })
      const c = await remove(s, s.wed)
      const ct = await takeAll(s, s.wed, c.dish)
      const undos = { A: () => undo(s, a, at), B: () => undo(s, b, bt), C: () => undo(s, c, ct) }
      for (const key of order) await undos[key as keyof typeof undos]()
      expect(await chickpeas(s)).toMatchObject([{ quantity: 6, notes: 'No salt' }])
    })
  }

  for (const field of ['notes', 'category'] as const) {
    test('a ' + field + ' change on the recreated row outlasts two later Undos', async () => {
      const s = await seed({ limits: true })
      await addWeek(s)
      await s.as.mutation(api.groceryLines.add, {
        groupSlug: SLUG,
        listId: s.list,
        lines: [
          {
            title: 'Kikkererwten',
            quantity: 2,
            unit: 'blik',
            topUp: true,
            meals: [{ mealId: s.wed, quantity: 2, unit: 'blik', label: 'Pasta · Wed' }],
          },
        ],
      })
      const a = await remove(s, s.mon)
      const at = await takeAll(s, s.mon, a.dish)
      const b = await remove(s, s.thu)
      const bt = await takeAll(s, s.thu, b.dish)
      const c = await remove(s, s.wed)
      const ct = await takeAll(s, s.wed, c.dish)
      await undo(s, a, at)
      const [item] = await chickpeas(s)
      const change = field === 'notes' ? { notes: 'Mine' } : { category: 'other' as const }
      await s.as.mutation(api.tasks.update, { groupSlug: SLUG, taskId: item._id, ...change })
      await undo(s, b, bt)
      await undo(s, c, ct)
      expect(await chickpeas(s)).toMatchObject([{ quantity: 6, ...change }])
    })
  }

  test('an edit after the first Undo survives both remaining Undos', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const s = await seed()
      await addWeek(s)
      await s.as.mutation(api.groceryLines.add, {
        groupSlug: SLUG, listId: s.list,
        lines: [{ title: 'Kikkererwten', quantity: 2, unit: 'blik', topUp: true,
          meals: [{ mealId: s.wed, quantity: 2, unit: 'blik', label: 'Pasta · Wed' }] }],
      })
      const snapshots: Array<{
        meal: Awaited<ReturnType<typeof remove>>
        taken: Awaited<ReturnType<typeof takeAll>>
      }> = []
      for (const id of [s.mon, s.thu, s.wed]) {
        vi.setSystemTime(Date.now() + 1000)
        const meal = await remove(s, id)
        snapshots.push({ meal, taken: await takeAll(s, id, meal.dish) })
      }
      const restore = (i: number) => undo(s, snapshots[i].meal, snapshots[i].taken)
      await restore(0)
      const [item] = await chickpeas(s)
      const edit = { notes: 'No salt', category: 'other' as const }
      await s.as.mutation(api.tasks.update, { groupSlug: SLUG, taskId: item._id, ...edit })
      await restore(1)
      expect(await chickpeas(s)).toMatchObject([{ quantity: 4, ...edit }])
      await restore(2)
      expect(await chickpeas(s)).toMatchObject([{ quantity: 6, ...edit }])
    } finally {
      vi.useRealTimers()
    }
  })

  test('editing only the aisle after Undo does not roll back a newer note', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const s = await seed()
      await addWeek(s)
      const update = async (notes: string) => s.as.mutation(api.tasks.update, {
        groupSlug: SLUG, taskId: (await chickpeas(s))[0]._id, notes, category: 'other',
      })
      await update('Organic')
      const mon = await remove(s, s.mon)
      const mt = await takeAll(s, s.mon, mon.dish)
      vi.setSystemTime(Date.now() + 1000)
      await update('No salt')
      const thu = await remove(s, s.thu)
      const tt = await takeAll(s, s.thu, thu.dish)
      const mon2 = await undo(s, mon, mt)
      await s.as.mutation(api.tasks.update, {
        groupSlug: SLUG, taskId: (await chickpeas(s))[0]._id, category: 'tins_sauces',
      })
      vi.setSystemTime(Date.now() + 1000)
      const again = await remove(s, mon2)
      const taken = await takeAll(s, mon2, again.dish)
      await undo(s, thu, tt)
      await undo(s, again, taken)
      expect(await chickpeas(s)).toMatchObject([
        { quantity: 4, category: 'tins_sauces', notes: 'No salt' },
      ])
    } finally {
      vi.useRealTimers()
    }
  })

  test('an older Undo cannot restore a cleared note on shares without labels', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const s = await seed()
      await s.as.mutation(api.groceryLines.add, {
        groupSlug: SLUG, listId: s.list,
        lines: [{ title: 'Kikkererwten', quantity: 4, unit: 'blik', topUp: true,
          meals: [s.mon, s.thu].map(mealId => ({ mealId, quantity: 2, unit: 'blik' as const })) }],
      })
      const args = { groupSlug: SLUG, taskId: (await chickpeas(s))[0]._id }
      await s.as.mutation(api.tasks.update, { ...args, notes: 'Organic' })
      const mon = await remove(s, s.mon)
      const mt = await takeAll(s, s.mon, mon.dish)
      await s.as.mutation(api.tasks.update, { ...args, notes: null })
      vi.setSystemTime(Date.now() + 1000)
      const thu = await remove(s, s.thu)
      const tt = await takeAll(s, s.thu, thu.dish)
      await undo(s, thu, tt)
      expect((await chickpeas(s))[0].notes).toBeUndefined()
      await undo(s, mon, mt)
      expect((await chickpeas(s))[0].notes).toBeUndefined()
    } finally {
      vi.useRealTimers()
    }
  })
  describe('a note with mixed labeled and unlabeled shares (APP-2034)', () => {
    /** Four tins for Monday and Thursday; only one share has a label, Monday's unless said. */
    const mixed = async (labeled: 'mon' | 'thu' | 'both' = 'mon') => {
      const s = await seed()
      await s.as.mutation(api.groceryLines.add, {
        groupSlug: SLUG, listId: s.list,
        lines: [{ title: 'Kikkererwten', quantity: 4, unit: 'blik', topUp: true,
          meals: [{ mealId: s.mon, quantity: 2, unit: 'blik', ...(labeled !== 'thu' ? { label: 'Curry · Mon' } : {}) },
            { mealId: s.thu, quantity: 2, unit: 'blik', ...(labeled !== 'mon' ? { label: 'Curry · Thu' } : {}) }] }],
      })
      const note = async (notes: string | null) => s.as.mutation(api.tasks.update, {
        groupSlug: SLUG, taskId: (await chickpeas(s))[0]._id, notes,
      })
      return { s, note }
    }
    /** Monday then Thursday taken off, with `between` done after Monday's. */
    const takeBoth = async (
      s: Awaited<ReturnType<typeof mixed>>['s'],
      between: () => Promise<unknown> = async () => {},
    ) => {
      const mon = await remove(s, s.mon)
      const mt = await takeAll(s, s.mon, mon.dish)
      await between()
      vi.setSystemTime(Date.now() + 1000)
      const thu = await remove(s, s.thu)
      const tt = await takeAll(s, s.thu, thu.dish)
      return { mon, mt, thu, tt }
    }
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] })
    })
    afterEach(() => {
      vi.useRealTimers()
    })

    test('a cleared note returns with mixed labeled and unlabeled shares', async () => {
      const { s, note } = await mixed()
      await note('Organic')
      const { mon, mt, thu, tt } = await takeBoth(s, () => note(null))
      await undo(s, mon, mt)
      await undo(s, thu, tt)
      const [back] = await chickpeas(s)
      expect(back.quantity).toBe(4)
      expect(back.notes).toBeUndefined()
    })

    test('a cleared note stays empty when Thursday is undone first', async () => {
      const { s, note } = await mixed()
      await note('Organic')
      const { mon, mt, thu, tt } = await takeBoth(s, () => note(null))
      await undo(s, thu, tt)
      expect((await chickpeas(s))[0].notes).toBeUndefined()
      await undo(s, mon, mt)
      const [back] = await chickpeas(s)
      expect(back.quantity).toBe(4)
      expect(back.notes).toBeUndefined()
    })

    test('a note the meals wrote and nobody touched gets Monday’s label back', async () => {
      const { s } = await mixed()
      expect((await chickpeas(s))[0].notes).toBe('Curry · Mon')
      const { mon, mt, thu, tt } = await takeBoth(s)
      await undo(s, mon, mt)
      await undo(s, thu, tt)
      expect(await chickpeas(s)).toMatchObject([{ quantity: 4, notes: 'Curry · Mon' }])
    })

    test('a meal label the person cleared stays cleared', async () => {
      const { s, note } = await mixed()
      await note(null)
      const { mon, mt, thu, tt } = await takeBoth(s)
      await undo(s, mon, mt)
      await undo(s, thu, tt)
      const [back] = await chickpeas(s)
      expect(back.quantity).toBe(4)
      expect(back.notes).toBeUndefined()
    })

    test('a note typed between Undos as Monday’s own label stays', async () => {
      const { s, note } = await mixed()
      await note('Organic')
      const { mon, mt, thu, tt } = await takeBoth(s, () => note(null))
      await undo(s, mon, mt)
      expect((await chickpeas(s))[0].notes).toBe('Organic')
      await note('Curry · Mon')
      await undo(s, thu, tt)
      expect(await chickpeas(s)).toMatchObject([{ quantity: 4, notes: 'Curry · Mon' }])
    })

    test('a note written and cleared between Undos stays empty', async () => {
      const { s, note } = await mixed('thu')
      const { mon, mt, thu, tt } = await takeBoth(s)
      await undo(s, mon, mt)
      expect((await chickpeas(s))[0].notes).toBeUndefined()
      await note('Organic')
      await note(null)
      await undo(s, thu, tt)
      const [back] = await chickpeas(s)
      expect(back.quantity).toBe(4)
      expect(back.notes).toBeUndefined()
    })

    test('a note written and cleared on the remaining tin stays empty', async () => {
      const { s, note } = await mixed()
      await s.as.mutation(api.groceryLines.add, {
        groupSlug: SLUG, listId: s.list, lines: [{ title: 'Kikkererwten', quantity: 1, unit: 'blik' }],
      })
      const { mon, mt, thu, tt } = await takeBoth(s)
      expect((await chickpeas(s))[0].quantity).toBe(1)
      await note('Organic')
      await note(null)
      await undo(s, mon, mt)
      await undo(s, thu, tt)
      const [back] = await chickpeas(s)
      expect(back.quantity).toBe(5)
      expect(back.notes).toBeUndefined()
    })

    test('a hand-typed note reading as one dinner’s label stays when both have labels', async () => {
      const s = await seed()
      await s.as.mutation(api.groceryLines.add, {
        groupSlug: SLUG, listId: s.list,
        lines: [{ title: 'Kikkererwten', quantity: 4, unit: 'blik', topUp: true,
          meals: [{ mealId: s.mon, quantity: 2, unit: 'blik', label: 'Mon' },
            { mealId: s.thu, quantity: 2, unit: 'blik', label: 'Thu' }] }],
      })
      const note = async (notes: string | null) => s.as.mutation(api.tasks.update, {
        groupSlug: SLUG, taskId: (await chickpeas(s))[0]._id, notes,
      })
      await note('Organic')
      const { mon, mt, thu, tt } = await takeBoth(s, () => note(null))
      await undo(s, mon, mt)
      expect((await chickpeas(s))[0].notes).toBe('Organic')
      vi.setSystemTime(Date.now() + 1000)
      await note('Mon')
      await undo(s, thu, tt)
      expect(await chickpeas(s)).toMatchObject([{ quantity: 4, notes: 'Mon' }])
    })

    for (const first of ['mon', 'thu'] as const)
      test(`a note cleared while the item was off the grocery lists stays empty (${first} first)`, async () => {
        const { s, note } = await mixed()
        await note('Organic')
        const mon = await remove(s, s.mon)
        const mt = await takeAll(s, s.mon, mon.dish)
        const taskId = (await chickpeas(s))[0]._id
        const chores = await s.t.run(async ctx => ctx.db.insert('taskLists', {
          groupId: (await ctx.db.get(s.list))!.groupId, name: 'Chores', provider: 'local', order: 2,
        }))
        await s.as.mutation(api.tasks.moveToList, { groupSlug: SLUG, taskId, listId: chores })
        await s.as.mutation(api.tasks.update, { groupSlug: SLUG, taskId, notes: null })
        await s.as.mutation(api.tasks.moveToList, { groupSlug: SLUG, taskId, listId: s.list })
        vi.setSystemTime(Date.now() + 1000)
        const thu = await remove(s, s.thu)
        const tt = await takeAll(s, s.thu, thu.dish)
        const undos = { mon: () => undo(s, mon, mt), thu: () => undo(s, thu, tt) }
        await undos[first]()
        await undos[first === 'mon' ? 'thu' : 'mon']()
        const [back] = await chickpeas(s)
        expect(back.quantity).toBe(4)
        expect(back.notes).toBeUndefined()
      })

    for (const first of ['mon', 'thu'] as const)
      test(`a note cleared on the remaining tin while it was on Chores stays empty (${first} first)`, async () => {
        const { s } = await mixed()
        await s.as.mutation(api.groceryLines.add, {
          groupSlug: SLUG, listId: s.list, lines: [{ title: 'Kikkererwten', quantity: 1, unit: 'blik' }],
        })
        const { mon, mt, thu, tt } = await takeBoth(s)
        const taskId = (await chickpeas(s))[0]._id
        const chores = await s.t.run(async ctx => ctx.db.insert('taskLists', {
          groupId: (await ctx.db.get(s.list))!.groupId, name: 'Chores', provider: 'local', order: 2,
        }))
        await s.as.mutation(api.tasks.moveToList, { groupSlug: SLUG, taskId, listId: chores })
        await s.as.mutation(api.tasks.update, { groupSlug: SLUG, taskId, notes: 'Organic' })
        await s.as.mutation(api.tasks.update, { groupSlug: SLUG, taskId, notes: null })
        await s.as.mutation(api.tasks.moveToList, { groupSlug: SLUG, taskId, listId: s.list })
        const undos = { mon: () => undo(s, mon, mt), thu: () => undo(s, thu, tt) }
        await undos[first]()
        await undos[first === 'mon' ? 'thu' : 'mon']()
        const [back] = await chickpeas(s)
        expect(back.quantity).toBe(5)
        expect(back.notes).toBeUndefined()
      })

    test('an untouched label comes back after Monday is taken off a second time', async () => {
      const { s } = await mixed()
      const { mon, mt, thu, tt } = await takeBoth(s)
      const restored = await undo(s, mon, mt)
      await undo(s, thu, tt)
      expect((await chickpeas(s))[0].notes).toBe('Curry · Mon')
      vi.setSystemTime(Date.now() + 1000)
      const again = await remove(s, restored)
      const taken = await takeAll(s, restored, again.dish)
      expect((await chickpeas(s))[0].notes).toBeUndefined()
      vi.setSystemTime(Date.now() + 1000)
      await undo(s, again, taken)
      expect(await chickpeas(s)).toMatchObject([{ quantity: 4, notes: 'Curry · Mon' }])
    })

    test('a new dinner leaves a hand-typed note that reads as a label alone', async () => {
      const { s, note } = await mixed()
      await note('Draft')
      await note('Curry · Mon')
      await s.as.mutation(api.groceryLines.add, {
        groupSlug: SLUG, listId: s.list,
        lines: [{ title: 'Kikkererwten', quantity: 2, unit: 'blik', topUp: true,
          meals: [{ mealId: s.wed, quantity: 2, unit: 'blik', label: 'Curry · Wed' }] }],
      })
      expect(await chickpeas(s)).toMatchObject([{ quantity: 6, notes: 'Curry · Mon' }])
    })

    test('a note cleared on a put-back while on Chores stays empty through an Undo that reaches it', async () => {
      const { s } = await mixed('both')
      const { mon, mt, thu, tt } = await takeBoth(s)
      const restored = await undo(s, mon, mt)
      const taskId = (await chickpeas(s))[0]._id
      await s.as.mutation(api.groceryLines.add, {
        groupSlug: SLUG, listId: s.list, lines: [{ title: 'Kikkererwten', quantity: 1, unit: 'blik' }],
      })
      vi.setSystemTime(Date.now() + 1000)
      const again = await remove(s, restored)
      const taken = await takeAll(s, restored, again.dish)
      const chores = await s.t.run(async ctx => ctx.db.insert('taskLists', {
        groupId: (await ctx.db.get(s.list))!.groupId, name: 'Chores', provider: 'local', order: 2,
      }))
      await s.as.mutation(api.tasks.moveToList, { groupSlug: SLUG, taskId, listId: chores })
      vi.setSystemTime(Date.now() + 1000)
      await undo(s, again, taken)
      await s.as.mutation(api.tasks.update, { groupSlug: SLUG, taskId, notes: 'Organic' })
      await s.as.mutation(api.tasks.update, { groupSlug: SLUG, taskId, notes: null })
      await s.as.mutation(api.tasks.moveToList, { groupSlug: SLUG, taskId, listId: s.list })
      vi.setSystemTime(Date.now() + 1000)
      await undo(s, thu, tt)
      const back = await s.t.run(ctx => ctx.db.get(taskId))
      expect(back?.quantity).toBe(3)
      expect(back?.notes).toBeUndefined()
    })

    for (const first of ['mon', 'thu'] as const)
      test(`a dinner added between Undos keeps its label (${first} first)`, async () => {
        const { s, note } = await mixed()
        await note(null)
        const { mon, mt, thu, tt } = await takeBoth(s)
        const undos = { mon: () => undo(s, mon, mt), thu: () => undo(s, thu, tt) }
        vi.setSystemTime(Date.now() + 1000)
        await undos[first]()
        vi.setSystemTime(Date.now() + 1000)
        await s.as.mutation(api.groceryLines.add, {
          groupSlug: SLUG, listId: s.list,
          lines: [{ title: 'Kikkererwten', quantity: 2, unit: 'blik', topUp: true,
            meals: [{ mealId: s.wed, quantity: 2, unit: 'blik', label: 'Curry · Wed' }] }],
        })
        expect((await chickpeas(s))[0].notes).toContain('Curry · Wed')
        vi.setSystemTime(Date.now() + 1000)
        await undos[first === 'mon' ? 'thu' : 'mon']()
        const [back] = await chickpeas(s)
        expect(back.quantity).toBe(6)
        expect(back.notes).toContain('Curry · Wed')
      })

    /** Wednesday's two tins, with its label. */
    const addWed = (s: Awaited<ReturnType<typeof mixed>>['s']) => s.as.mutation(api.groceryLines.add, {
      groupSlug: SLUG, listId: s.list,
      lines: [{ title: 'Kikkererwten', quantity: 2, unit: 'blik', topUp: true,
        meals: [{ mealId: s.wed, quantity: 2, unit: 'blik', label: 'Curry · Wed' }] }],
    })

    test('a cleared note stays empty after Wednesday comes and goes between Undos', async () => {
      const { s, note } = await mixed('thu')
      const { mon, mt, thu, tt } = await takeBoth(s, () => note(null))
      vi.setSystemTime(Date.now() + 1000)
      await undo(s, mon, mt)
      vi.setSystemTime(Date.now() + 1000)
      await addWed(s)
      vi.setSystemTime(Date.now() + 1000)
      const wed = await remove(s, s.wed)
      await takeAll(s, s.wed, wed.dish)
      vi.setSystemTime(Date.now() + 1000)
      await undo(s, thu, tt)
      const [back] = await chickpeas(s)
      expect(back.quantity).toBe(4)
      expect(back.notes).toBeUndefined()
    })

    test('a note typed before Thursday went outlasts Wednesday’s label added between Undos', async () => {
      const { s, note } = await mixed('thu')
      const { mon, mt, thu, tt } = await takeBoth(s, () => note('No salt'))
      vi.setSystemTime(Date.now() + 1000)
      await undo(s, mon, mt)
      vi.setSystemTime(Date.now() + 1000)
      await addWed(s)
      vi.setSystemTime(Date.now() + 1000)
      await undo(s, thu, tt)
      expect(await chickpeas(s)).toMatchObject([{ quantity: 6, notes: 'No salt' }])
    })

    test('a personal line’s note reading as a label stays through Undo', async () => {
      const { s, note } = await mixed('both')
      await note(null)
      const { mon, mt, thu, tt } = await takeBoth(s)
      vi.setSystemTime(Date.now() + 1000)
      await undo(s, mon, mt)
      vi.setSystemTime(Date.now() + 1000)
      await s.as.mutation(api.groceryLines.add, {
        groupSlug: SLUG, listId: s.list,
        lines: [{ title: 'Kikkererwten', quantity: 1, unit: 'blik', source: 'Curry · Mon' }],
      })
      expect((await chickpeas(s))[0].notes).toBe('Curry · Mon')
      vi.setSystemTime(Date.now() + 1000)
      await undo(s, thu, tt)
      expect((await chickpeas(s))[0].notes).toBe('Curry · Mon')
    })

    /** A note cleared after Monday went, Monday undone, then Wednesday's label on the item. */
    const clearedThenWed = async () => {
      const { s, note } = await mixed('thu')
      const { mon, mt, thu, tt } = await takeBoth(s, () => note(null))
      vi.setSystemTime(Date.now() + 1000)
      const monBack = await undo(s, mon, mt)
      vi.setSystemTime(Date.now() + 1000)
      await addWed(s)
      expect((await chickpeas(s))[0].notes).toBe('Curry · Wed')
      vi.setSystemTime(Date.now() + 1000)
      return { s, monBack, thu, tt }
    }
    /** Takes `id` off with its groceries; answers its Undo, which gives the restored dinner. */
    const takeOne = async (s: Awaited<ReturnType<typeof mixed>>['s'], id: Id<'plannedDinners'>) => {
      const meal = await remove(s, id)
      const groceries = await takeAll(s, id, meal.dish)
      vi.setSystemTime(Date.now() + 1000)
      return async () => {
        const back = await undo(s, meal, groceries)
        vi.setSystemTime(Date.now() + 1000)
        return back
      }
    }

    test('Wednesday taken off after Thursday’s Undo takes its label along', async () => {
      const { s, thu, tt } = await clearedThenWed()
      await undo(s, thu, tt)
      vi.setSystemTime(Date.now() + 1000)
      expect((await chickpeas(s))[0].notes).toBe('Curry · Wed')
      await takeOne(s, s.wed)
      const [back] = await chickpeas(s)
      expect(back.quantity).toBe(4)
      expect(back.notes).toBeUndefined()
    })

    test('Wednesday undone before Thursday’s Undo keeps its label', async () => {
      const { s, thu, tt } = await clearedThenWed()
      await (await takeOne(s, s.wed))()
      expect((await chickpeas(s))[0].notes).toBe('Curry · Wed')
      await undo(s, thu, tt)
      expect(await chickpeas(s)).toMatchObject([{ quantity: 6, notes: 'Curry · Wed' }])
    })

    test('Wednesday undone after Thursday’s Undo keeps its label', async () => {
      const { s, thu, tt } = await clearedThenWed()
      const wedBack = await takeOne(s, s.wed)
      await undo(s, thu, tt)
      vi.setSystemTime(Date.now() + 1000)
      expect((await chickpeas(s))[0].notes).toBeUndefined()
      await wedBack()
      expect(await chickpeas(s)).toMatchObject([{ quantity: 6, notes: 'Curry · Wed' }])
    })

    test('an item gone and made again keeps Wednesday’s label through Thursday’s Undo', async () => {
      const { s, monBack, thu, tt } = await clearedThenWed()
      const mon = await takeOne(s, monBack as Id<'plannedDinners'>)
      const wed = await takeOne(s, s.wed)
      expect(await chickpeas(s)).toHaveLength(0)
      await wed()
      await mon()
      expect((await chickpeas(s))[0].notes).toBe('Curry · Wed')
      await undo(s, thu, tt)
      expect(await chickpeas(s)).toMatchObject([{ quantity: 6, notes: 'Curry · Wed' }])
    })

    test('a line of the person’s added with a dinner in one go keeps its note', async () => {
      const { s, note } = await mixed('both')
      await note(null)
      const { mon, mt, thu, tt } = await takeBoth(s)
      vi.setSystemTime(Date.now() + 1000)
      await undo(s, mon, mt)
      vi.setSystemTime(Date.now() + 1000)
      await s.as.mutation(api.groceryLines.add, {
        groupSlug: SLUG, listId: s.list,
        lines: [
          { title: 'Kikkererwten', quantity: 1, unit: 'blik', source: 'Organic' },
          { title: 'Kikkererwten', quantity: 2, unit: 'blik', topUp: true,
            meals: [{ mealId: s.wed, quantity: 2, unit: 'blik', label: 'Curry · Wed' }] },
        ],
      })
      expect(await chickpeas(s)).toMatchObject([{ quantity: 5, notes: 'Organic' }])
      vi.setSystemTime(Date.now() + 1000)
      await undo(s, thu, tt)
      expect((await chickpeas(s))[0].notes).toBe('Organic')
    })

    // From the sixth review (APP-2034).
    const tick = () => vi.setSystemTime(Date.now()+1000)
    test('a cleared personal note must not return when a newer meal label comes and goes', async () => {
      const s = await seed()
      await s.as.mutation(api.groceryLines.add, {
        groupSlug: SLUG, listId: s.list,
        lines: [{ title: 'Kikkererwten', quantity: 4, unit: 'blik', topUp: true,
          meals: [s.mon,s.thu].map(mealId => ({mealId,quantity:2,unit:'blik' as const})) }],
      })
      const note = async (notes: string|null) => s.as.mutation(api.tasks.update, {
        groupSlug:SLUG,taskId:(await chickpeas(s))[0]._id,notes,
      })
      await note('Organic')
      const {mon,mt,thu,tt} = await takeBoth(s,()=>note(null))
      tick()
      await undo(s,thu,tt)
      expect((await chickpeas(s))[0].notes).toBeUndefined()
      tick()
      await addWed(s)
      expect((await chickpeas(s))[0].notes).toBe('Curry · Wed')
      tick()
      await takeOne(s,s.wed)
      expect((await chickpeas(s))[0].notes).toBeUndefined()
      tick()
      await undo(s,mon,mt)
      const [back] = await chickpeas(s)
      expect(back.quantity).toBe(4)
      expect(back.notes).toBeUndefined()
    })
    for (const first of ['thu','mon'] as const) {
      test('personal note cleared between removals, add Wed between undos, '+first+' first', async () => {
        const {s,note} = await mixed()
        await note('Organic')
        const {mon,mt,thu,tt} = await takeBoth(s,()=>note(null))
        const undos = {mon:()=>undo(s,mon,mt),thu:()=>undo(s,thu,tt)}
        tick()
        await undos[first]()
        tick()
        await addWed(s)
        expect((await chickpeas(s))[0].notes).toBe(first==='thu'?'Curry · Wed':'Organic')
        tick()
        await undos[first==='thu'?'mon':'thu']()
        expect((await chickpeas(s))[0].notes).toBe('Curry · Wed')
        tick()
        await takeOne(s,s.wed)
        expect((await chickpeas(s))[0].notes).toBeUndefined()
      })
    }
    test('clear a personal note on the restored row, add and take Wed, undo Thu', async () => {
      const {s,note} = await mixed()
      await note('Organic')
      const {mon,mt,thu,tt} = await takeBoth(s)
      tick()
      await undo(s,mon,mt)
      tick()
      await note(null)
      tick()
      await addWed(s)
      expect((await chickpeas(s))[0].notes).toBe('Curry · Wed')
      tick()
      await takeOne(s,s.wed)
      expect((await chickpeas(s))[0].notes).toBeUndefined()
      tick()
      await undo(s,thu,tt)
      expect((await chickpeas(s))[0].notes).toBeUndefined()
    })
    test('a live share whose label was cleared stays muted after one reduction and Undo', async () => {
      const {s,note} = await mixed('both')
      await note(null)
      const mon = await takeOne(s,s.mon)
      await mon()
      expect((await chickpeas(s))[0].notes).toBeUndefined()
      await addWed(s)
      expect((await chickpeas(s))[0].notes).toBe('Curry · Wed')
      await takeOne(s,s.wed)
      expect((await chickpeas(s))[0].notes).toBeUndefined()
    })
    for (const withWed of [false,true]) {
      test('Organic cleared between removals, Thursday restored, '+(withWed?'Wednesday added and removed, ':'')+'Monday restored', async () => {
        const {s,note} = await mixed()
        await note('Organic')
        const {mon,mt,thu,tt} = await takeBoth(s,()=>note(null))
        tick()
        await undo(s,thu,tt)
        expect((await chickpeas(s))[0].notes).toBeUndefined()
        if (withWed) {
          tick()
          await addWed(s)
          expect((await chickpeas(s))[0].notes).toBe('Curry · Wed')
          tick()
          await takeOne(s,s.wed)
          expect((await chickpeas(s))[0].notes).toBeUndefined()
        }
        tick()
        await undo(s,mon,mt)
        const [back] = await chickpeas(s)
        expect(back.quantity).toBe(4)
        expect(back.notes).toBeUndefined()
      })
    }
    test('clear Organic on original row after Monday goes, add Wednesday, undo Monday', async () => {
      const {s,note} = await mixed()
      await note('Organic')
      const mon = await takeOne(s,s.mon)
      await note(null)
      tick()
      await addWed(s)
      expect((await chickpeas(s))[0].notes).toBe('Curry · Wed')
      tick()
      await mon()
      expect((await chickpeas(s))[0].notes).toBe('Curry · Wed')
    })
    for (const first of ['thu','mon'] as const) {
      test('clear while Thursday is left on the row, '+first+' first, add and remove Wednesday after both undos', async () => {
        const {s,note} = await mixed('both')
        const {mon,mt,thu,tt} = await takeBoth(s,()=>note(null))
        const undos = {mon:()=>undo(s,mon,mt),thu:()=>undo(s,thu,tt)}
        tick()
        await undos[first]()
        tick()
        await undos[first==='thu'?'mon':'thu']()
        expect((await chickpeas(s))[0].notes).toBeUndefined()
        tick()
        await addWed(s)
        expect((await chickpeas(s))[0].notes).toBe('Curry · Wed')
        tick()
        await takeOne(s,s.wed)
        expect((await chickpeas(s))[0].notes).toBeUndefined()
      })
    }
    for (const style of ['untouched','cleared'] as const) {
      for (const order of ['monFirst','thuFirst','viaChores'] as const) {
        test(style+' retired through '+order, async () => {
          const s = await seed()
          const add = async (meals: {mealId:Id<'plannedDinners'>, label:string}[]) => s.as.mutation(api.groceryLines.add,{
            groupSlug:SLUG,listId:s.list, lines:[{title:'Kikkererwten',topUp:true,meals}]
          })
          await add([{mealId:s.mon,label:'Mon'},{mealId:s.thu,label:'Thu'}])
          if(style==='cleared') await s.as.mutation(api.tasks.update,{groupSlug:SLUG,taskId:(await chickpeas(s))[0]._id,notes:null})
          const mon = await remove(s,s.mon)
          expect((await chickpeas(s))[0].retiredShares).toHaveLength(1)
          tick()
          const thu = await takeOne(s,s.thu)
          expect(await chickpeas(s)).toHaveLength(0)
          if(order==='monFirst') await undo(s,mon)
          await thu()
          if(order==='thuFirst') await undo(s,mon)
          if(order==='viaChores') {
            const chores = await s.t.run(async ctx => ctx.db.insert('taskLists', {
              groupId: (await ctx.db.get(s.list))!.groupId, name: 'Chores', provider: 'local', order: 2,
            }))
            const taskId = (await chickpeas(s))[0]._id
            const move = (listId:Id<'taskLists'>) => s.as.mutation(api.tasks.moveToList,{groupSlug:SLUG,taskId,listId})
            await move(chores)
            tick()
            await undo(s,mon)
            tick()
            await move(s.list)
          }
          const [row] = await chickpeas(s)
          expect(row.retiredShares).toBeUndefined()
          expect(row.mealShares).toHaveLength(2)
          expect(row.notes).toBe(style==='cleared'?undefined:'Thu, Mon')
          tick()
          await add([{mealId:s.wed,label:'Wed'}])
          expect((await chickpeas(s))[0].notes).toBe(style==='cleared'?'Wed':'Thu, Mon, Wed')
          await remove(s,s.wed)
          expect((await chickpeas(s))[0].notes).toBe(style==='cleared'?undefined:'Thu, Mon')
        })
      }
    }

    // From the seventh review (APP-2034).

    test('clear on original row, add Wednesday, undo Monday, remove Wednesday',async()=>{
      const {s,note} = await mixed('both')
      tick()
      const mon = await takeOne(s,s.mon)
      await note(null)
      tick()
      await addWed(s)
      expect((await chickpeas(s))[0].notes).toBe('Curry · Wed')
      tick()
      await mon()
      expect((await chickpeas(s))[0].notes).toBe('Curry · Wed')
      await takeOne(s,s.wed)
      expect((await chickpeas(s))[0].notes).toBeUndefined()
    })
    for (const original of ['Organic', 'Curry · Mon, Curry · Thu']) {
      test('clear '+original+', add Wed on original row before taking Thu and Wed, undo Wed Thu Mon',async()=>{
        const {s,note} = await mixed('both')
        if(original==='Organic') await note(original)
        tick()
        const mon = await takeOne(s,s.mon)
        await note(null)
        tick()
        await addWed(s)
        expect((await chickpeas(s))[0].notes).toBe('Curry · Wed')
        tick()
        const thu = await takeOne(s,s.thu)
        const wed = await takeOne(s,s.wed)
        expect(await chickpeas(s)).toHaveLength(0)
        await wed()
        await thu()
        expect((await chickpeas(s))[0].notes).toBe('Curry · Wed')
        await mon()
        expect((await chickpeas(s))[0].notes).toBe('Curry · Wed')
      })
    }


    for (const first of ['mon','thu'] as const) {
      test('Organic cleared between removals, Wed comes and goes BEFORE Thursday removal, '+first+' first', async()=>{
        const {s,note} = await mixed()
        await note('Organic')
        tick()
        const mon = await takeOne(s,s.mon)
        await note(null)
        tick()
        await addWed(s)
        tick()
        await takeOne(s,s.wed)
        expect((await chickpeas(s))[0].notes).toBeUndefined()
        const thu = await takeOne(s,s.thu)
        expect(await chickpeas(s)).toHaveLength(0)
        if(first==='mon') { await mon(); await thu() } else { await thu(); await mon() }
        const [back] = await chickpeas(s)
        expect(back.quantity).toBe(4)
        expect(back.notes).toBeUndefined()
      })
    }
    for (const qty of [2,3]) {
      test('Wed top-up to '+qty+' between Monday and Thursday Undo must keep its label',async()=>{
        const {s,note}=await mixed()
        await note('Organic')
        tick()
        const {mon,mt,thu,tt}=await takeBoth(s,()=>note(null))
        tick()
        await undo(s,mon,mt)
        tick()
        await addWed(s)
        const stamp=(await chickpeas(s))[0].mealShares?.find(x=>x.mealId===s.wed)?.labeledAt
        expect(stamp).toEqual(expect.any(Number))
        tick()
        await s.as.mutation(api.groceryLines.add,{groupSlug:SLUG,listId:s.list, lines:[{title:'Kikkererwten',quantity:qty,unit:'blik',topUp:true,meals:[{mealId:s.wed,quantity:qty,unit:'blik',label:'Curry · Wed'}]}]})
        expect((await chickpeas(s))[0].mealShares?.find(x=>x.mealId===s.wed)?.labeledAt).toBe(stamp)
        tick()
        await undo(s,thu,tt)
        const [back] = await chickpeas(s)
        expect(back.quantity).toBe(4+qty)
        expect(back.notes).toBe('Curry · Wed')
      })
    }



    for(const qty of [2,3]) {
      test('top-up Monday to '+qty+' after clearing note, then take both off and undo',async()=>{
        const {s,note} = await mixed()
        tick()
        await note(null)
        tick()
        await s.as.mutation(api.groceryLines.add,{groupSlug:SLUG,listId:s.list, lines:[{title:'Kikkererwten',quantity:qty,unit:'blik',topUp:true,meals:[{mealId:s.mon,quantity:qty,unit:'blik',label:'Curry · Mon'}]}]})
        expect((await chickpeas(s))[0].notes).toBeUndefined()
        tick()
        const mon = await takeOne(s,s.mon)
        const thu = await takeOne(s,s.thu)
        await thu()
        await mon()
        const [back] = await chickpeas(s)
        expect(back.quantity).toBe(2+qty)
        expect(back.notes).toBeUndefined()
      })
    }
    test('unmeasured Wednesday between Undos gets a stamp and survives',async()=>{
      const {s,note} = await mixed()
      await note('Organic')
      tick()
      const {mon,mt,thu,tt}=await takeBoth(s,()=>note(null))
      tick()
      await undo(s,mon,mt)
      tick()
      await s.as.mutation(api.groceryLines.add,{groupSlug:SLUG,listId:s.list, sharesOnly:true,lines:[{title:'Kikkererwten',topUp:true,meals:[{mealId:s.wed,label:'Curry · Wed'}]}]})
      expect((await chickpeas(s))[0].mealShares?.find(x=>x.mealId===s.wed)?.labeledAt).toEqual(expect.any(Number))
      tick()
      await undo(s,thu,tt)
      expect((await chickpeas(s))[0].notes).toBe('Curry · Wed')
    })


    // From the eighth review (APP-2034).
    for (const timing of ['before Thursday goes','between Undos','between Undos and kept'] as const) {
      for (const first of ['mon','thu'] as const) {
        test('clear a note after Monday goes, add Wed '+timing+', undo '+first+' first', async()=>{
          const {s,note} = await mixed()
          tick()
          const mon = await takeOne(s,s.mon)
          expect((await chickpeas(s))[0].notes).toBeUndefined()
          await note('Organic')
          tick()
          await note(null)
          tick()
          if(timing==='before Thursday goes') {
            await addWed(s)
            tick()
            await takeOne(s,s.wed)
            expect((await chickpeas(s))[0].notes).toBeUndefined()
          }
          const thu = await takeOne(s,s.thu)
          expect(await chickpeas(s)).toHaveLength(0)
          await (first==='mon'?mon:thu)()
          const withWed=timing==='between Undos and kept'
          if(timing!=='before Thursday goes') {
            await addWed(s)
            tick()
            if(!withWed) await takeOne(s,s.wed)
          }
          await (first==='mon'?thu:mon)()
          const [back] = await chickpeas(s)
          expect(back.quantity).toBe(withWed?6:4)
          expect(back.notes).toBe(withWed?'Curry · Wed':undefined)
        })
      }
    }
    test('existing personal note with pre-upgrade mixed shares, Wed comes and goes before Thursday',async()=>{
      const {s,note} = await mixed()
      const [row] = await chickpeas(s)
      await s.t.run(ctx => ctx.db.patch(row._id, {
        notes:'Organic',mealShares:row.mealShares!.map(({labeledAt,...share})=>share),
      }))
      tick()
      const mon = await takeOne(s,s.mon)
      expect((await chickpeas(s))[0].notes).toBe('Organic')
      await note(null)
      tick()
      await addWed(s)
      tick()
      await takeOne(s,s.wed)
      expect((await chickpeas(s))[0].notes).toBeUndefined()
      const thu = await takeOne(s,s.thu)
      await mon()
      await thu()
      expect((await chickpeas(s))[0].notes).toBeUndefined()
    })

    for (const withDish of [false,true]) {
      test('top-up a cleared share, previous dish recorded '+withDish,async()=>{
        const {s,note} = await mixed()
        const [item] = await chickpeas(s)
        await s.t.run(ctx=>ctx.db.patch(item._id,{
          mealShares:item.mealShares!.map(({dish,labeledAt,...rest})=>withDish?{...rest,dish}:rest),
        }))
        tick()
        await note(null)
        tick()
        const result=await s.as.mutation(api.groceryLines.add,{groupSlug:SLUG,listId:s.list,source:'Week menu',lines:[
          {title:'Kikkererwten',quantity:3,unit:'blik',topUp:true,source:'Curry · Mon',
            meals:[{mealId:s.mon,quantity:3,unit:'blik',label:'Curry · Mon'}]},
        ]})
        expect(result.merged).toBe(1)
        const [back]=await chickpeas(s)
        expect(back.quantity).toBe(5)
        expect(back.mealShares).toHaveLength(2)
        expect(back.notes).toBeUndefined()
      })
    }

    for(const cleared of [false,true]) test('Wednesday only joins after Monday note '+(cleared?'cleared':'untouched')+', then gets its first label',async()=>{
      const {s,note} = await mixed()
      tick()
      if(cleared) await note(null)
      tick()
      const add=(quantity:number,label?:string)=>s.as.mutation(api.groceryLines.add,{groupSlug:SLUG,listId:s.list,lines:[
        {title:'Kikkererwten',quantity,unit:'blik',topUp:true,
          meals:[{mealId:s.wed,quantity,unit:'blik',...(label?{label}:{})}]},
      ]})
      await add(2)
      tick()
      await add(3,'Curry · Wed')
      const [back]=await chickpeas(s)
      expect(back.quantity).toBe(7)
      expect(back.mealShares).toHaveLength(3)
      expect(back.notes).toBe(cleared?'Curry · Wed':'Curry · Mon, Curry · Wed')
    })

    // From the ninth review (APP-2034).
    for (const first of ['mon', 'thu'] as const) {
      for (const unlabeled of [true,false]) {
        test('Wed joins between Undos, '+first+' first, initially unlabeled '+unlabeled, async()=>{
          const {s,note} = await mixed('thu')
          tick()
          const mon = await takeOne(s,s.mon)
          expect((await chickpeas(s))[0].notes).toBe('Curry · Thu')
          await note(null)
          tick()
          const thu = await takeOne(s,s.thu)
          expect(await chickpeas(s)).toHaveLength(0)
          await (first==='mon'?mon:thu)()
          const add=(quantity:number,label?:string)=>s.as.mutation(api.groceryLines.add,{groupSlug:SLUG,listId:s.list,lines:[
            {title:'Kikkererwten',quantity,unit:'blik',topUp:true,
              meals:[{mealId:s.wed,quantity,unit:'blik',...(label?{label}:{})}]},
          ]})
          await add(2,unlabeled?undefined:'Curry · Wed')
          tick()
          await (first==='mon'?thu:mon)()
          await add(3,'Curry · Wed')
          const [back]=await chickpeas(s)
          expect(back.quantity).toBe(7)
          expect(back.mealShares).toHaveLength(3)
          expect(back.notes).toBe('Curry · Wed')
        })
      }
    }

    for(const style of ['legacy','current','no prior personal'] as const) for (const first of ['mon', 'thu'] as const) {
      for (const unlabeled of [true,false]) {
        test(style+' Wed joins between Undos, '+first+' first, initially unlabeled '+unlabeled, async()=>{
          const {s,note} = await mixed()
          tick()
          if(style==='legacy') {
            const [item]=await chickpeas(s)
            await s.t.run(ctx=>ctx.db.patch(item._id, {notes:'Organic',mealShares:item.mealShares!.map(({labeledAt,...rest})=>rest)}))
          } else if(style==='current') await note('Organic')
          tick()
          const mon = await takeOne(s,s.mon)
          if(style==='no prior personal') {await note('Organic');tick()}
          expect((await chickpeas(s))[0].notes).toBe('Organic')
          await note(null)
          tick()
          const thu = await takeOne(s,s.thu)
          expect(await chickpeas(s)).toHaveLength(0)
          await (first==='mon'?mon:thu)()
          const add=(quantity:number,label?:string)=>s.as.mutation(api.groceryLines.add,{groupSlug:SLUG,listId:s.list,lines:[
            {title:'Kikkererwten',quantity,unit:'blik',topUp:true,
              meals:[{mealId:s.wed,quantity,unit:'blik',...(label?{label}:{})}]},
          ]})
          await add(2,unlabeled?undefined:'Curry · Wed')
          tick()
          await (first==='mon'?thu:mon)()
          await add(3,'Curry · Wed')
          const [back]=await chickpeas(s)
          expect(back.quantity).toBe(7)
          expect(back.mealShares).toHaveLength(3)
          expect(back.notes).toBe('Curry · Wed')
        })
      }
    }

    test('changing the amount by hand drops the cleared mark', async () => {
      const { s, note } = await mixed()
      await note(null)
      expect((await chickpeas(s))[0].noteByHand).toBe(true)
      await s.as.mutation(api.tasks.update, {
        groupSlug: SLUG, taskId: (await chickpeas(s))[0]._id, quantity: 10,
      })
      expect((await chickpeas(s))[0].noteByHand).toBeUndefined()
    })

    test('a note the person changed to other text keeps that text', async () => {
      const { s, note } = await mixed()
      await note('Organic')
      const { mon, mt, thu, tt } = await takeBoth(s, () => note('No salt'))
      await undo(s, mon, mt)
      await undo(s, thu, tt)
      expect(await chickpeas(s)).toMatchObject([{ quantity: 4, notes: 'No salt' }])
    })
  })

  test('two reductions stay together when the remaining tins move away', async () => {
    const s = await seed()
    await s.as.mutation(api.groceryLines.add, {
      groupSlug: SLUG, listId: s.list,
      lines: [{ title: 'Kikkererwten', quantity: 6, unit: 'blik', topUp: true,
        meals: [s.mon, s.thu, s.wed].map(mealId => ({ mealId, quantity: 2, unit: 'blik' as const })) }],
    })
    const mon = await remove(s, s.mon)
    const mt = await takeAll(s, s.mon, mon.dish)
    const thu = await remove(s, s.thu)
    const tt = await takeAll(s, s.thu, thu.dish)
    const other = await s.t.run(async ctx => ctx.db.insert('taskLists', {
      groupId: (await ctx.db.get(s.list))!.groupId, name: 'Market',
      kind: 'groceries', provider: 'local', order: 2,
    }))
    await s.as.mutation(api.tasks.moveToList, {
      groupSlug: SLUG, taskId: (await chickpeas(s))[0]._id, listId: other,
    })
    const before = await rows(s.t, other)
    await undo(s, mon, mt)
    await undo(s, thu, tt)
    expect(await rows(s.t, other)).toEqual(before)
    expect((await chickpeas(s)).map(row => row.quantity)).toEqual([4])
  })

  test('a later clear survives when both take-offs have the same timestamp', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const s = await seed()
      await addWeek(s)
      const args = { groupSlug: SLUG, taskId: (await chickpeas(s))[0]._id }
      await s.as.mutation(api.tasks.update, { ...args, notes: 'Organic' })
      const mon = await remove(s, s.mon)
      const mt = await takeAll(s, s.mon, mon.dish)
      await s.as.mutation(api.tasks.update, { ...args, notes: null })
      const thu = await remove(s, s.thu)
      const tt = await takeAll(s, s.thu, thu.dish)
      await undo(s, mon, mt)
      await undo(s, thu, tt)
      expect((await chickpeas(s))[0].notes).toBeUndefined()
    } finally {
      vi.useRealTimers()
    }
  })

  test('renaming Monday after Thursday was taken off leaves Thursday’s later Undo intact', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const { seeded: s, mon, monTaken, other } = await movedAfterReduction(true)
      await undo(s, mon, monTaken)
      const [m] = await chickpeas(s)
      const [th] = await rows(s.t, other)
      await s.as.mutation(api.tasks.moveToList, { groupSlug: SLUG, taskId: th._id, listId: s.list })
      vi.setSystemTime(Date.now() + 1000)
      const thu = await remove(s, s.thu)
      const taken = await takeAll(s, s.thu, thu.dish)
      expect(taken).toMatchObject([{ kind: 'removed', taskId: th._id, quantity: 2 }])
      await s.as.mutation(api.tasks.update, { groupSlug: SLUG, taskId: m._id, title: 'Beans' })
      const thu2 = await undo(s, thu, taken)
      expect(await chickpeas(s)).toMatchObject([{ quantity: 2, mealShares: [{ mealId: thu2 }] }])
    } finally {
      vi.useRealTimers()
    }
  })

  test('clearing a restored personal note between Undos sticks on unlabeled shares', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const s = await seed()
      await s.as.mutation(api.groceryLines.add, {
        groupSlug: SLUG, listId: s.list,
        lines: [{ title: 'Kikkererwten', quantity: 4, unit: 'blik', topUp: true,
          meals: [s.mon, s.thu].map(mealId => ({ mealId, quantity: 2, unit: 'blik' as const })) }],
      })
      const note = async (notes: string | null) => s.as.mutation(api.tasks.update, {
        groupSlug: SLUG, taskId: (await chickpeas(s))[0]._id, notes,
      })
      await note('Organic')
      const mon = await remove(s, s.mon)
      const mt = await takeAll(s, s.mon, mon.dish)
      vi.setSystemTime(Date.now() + 1000)
      const thu = await remove(s, s.thu)
      const tt = await takeAll(s, s.thu, thu.dish)
      await undo(s, mon, mt)
      expect((await chickpeas(s))[0].notes).toBe('Organic')
      await note(null)
      expect((await chickpeas(s))[0].notes).toBeUndefined()
      await undo(s, thu, tt)
      const [back] = await chickpeas(s)
      expect(back.quantity).toBe(4)
      expect(back.notes).toBeUndefined()
    } finally {
      vi.useRealTimers()
    }
  })

  test('editing bought tins leaves the pending Undo for the open row intact', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const s = await seed()
      await s.as.mutation(api.groceryLines.add, {
        groupSlug: SLUG, listId: s.list,
        lines: [{ title: 'Kikkererwten', quantity: 6, unit: 'blik', topUp: true,
          meals: [s.mon, s.thu, s.wed].map(mealId => ({ mealId, quantity: 2, unit: 'blik' as const })) }],
      })
      const take = async (id: Id<'plannedDinners'>) => {
        vi.setSystemTime(Date.now() + 1000)
        const meal = await remove(s, id)
        const taken = await takeAll(s, id, meal.dish)
        return () => undo(s, meal, taken)
      }
      const monday = await take(s.mon)
      const thursday = await take(s.thu)
      const wednesday = await take(s.wed)
      await monday()
      const [bought] = await chickpeas(s)
      const args = { groupSlug: SLUG, taskId: bought._id }
      await s.as.mutation(api.tasks.update, { ...args, done: true })
      const thu = await thursday()
      const open = (await chickpeas(s)).find(row => !row.done)!
      expect(open.quantity).toBe(2)
      await s.as.mutation(api.tasks.update, { ...args, quantity: 3 })
      const wed = await wednesday()
      const back = (await chickpeas(s)).find(row => !row.done)!
      expect(back.quantity).toBe(4)
      expect(back.mealShares?.map(x => x.mealId).sort()).toEqual([thu, wed].sort())
    } finally {
      vi.useRealTimers()
    }
  })

  test('a personal note cleared on the remaining tin stays empty through both Undos', async () => {
    const s = await seed()
    await addWeek(s)
    await s.as.mutation(api.groceryLines.add, {
      groupSlug: SLUG, listId: s.list,
      lines: [{ title: 'Kikkererwten', quantity: 1, unit: 'blik' }],
    })
    const args = { groupSlug: SLUG, taskId: (await chickpeas(s))[0]._id }
    await s.as.mutation(api.tasks.update, { ...args, notes: 'Organic' })
    const mon = await remove(s, s.mon)
    const mt = await takeAll(s, s.mon, mon.dish)
    const thu = await remove(s, s.thu)
    const tt = await takeAll(s, s.thu, thu.dish)
    expect(await chickpeas(s)).toMatchObject([{ quantity: 1, notes: 'Organic' }])
    await s.as.mutation(api.tasks.update, { ...args, notes: null })
    expect((await chickpeas(s))[0].notes).toBeUndefined()
    await undo(s, mon, mt)
    await undo(s, thu, tt)
    const [back] = await chickpeas(s)
    expect(back.quantity).toBe(5)
    expect(back.notes).toBeUndefined()
  })

  test('editing a put-back protects it when the remaining tins are still on another list', async () => {
    const s = await seed()
    const groupSlug = SLUG
    await s.as.mutation(api.groceryLines.add, {
      groupSlug, listId: s.list,
      lines: [{ title: 'Kikkererwten', quantity: 6, unit: 'blik', topUp: true,
        meals: [s.mon, s.thu, s.wed].map(mealId => ({ mealId, quantity: 2, unit: 'blik' as const })) }],
    })
    const mon = await remove(s, s.mon)
    const mt = await takeAll(s, s.mon, mon.dish)
    const thu = await remove(s, s.thu)
    const tt = await takeAll(s, s.thu, thu.dish)
    const listId = await s.t.run(async ctx => ctx.db.insert('taskLists', {
      groupId: (await ctx.db.get(s.list))!.groupId, name: 'Market',
      kind: 'groceries', provider: 'local', order: 2,
    }))
    await s.as.mutation(api.tasks.moveToList, {
      groupSlug, taskId: (await chickpeas(s))[0]._id, listId,
    })
    await undo(s, mon, mt)
    const [item] = await chickpeas(s)
    expect(item.quantity).toBe(2)
    await s.as.mutation(api.tasks.update, { groupSlug, taskId: item._id, quantity: 3 })
    await undo(s, thu, tt)
    expect((await chickpeas(s))[0].quantity).toBe(3)
  })

  test('bringing oil back revives Monday and sets aside Thursday removed while away', async () => {
    const { s, m, t, taken } = await oilSnapshot()
    const thu = await undo(s, t, taken)
    const [item] = await rows(s.t, s.list)
    const chores = await s.t.run(async ctx => ctx.db.insert('taskLists', {
      groupId: (await ctx.db.get(s.list))!.groupId, name: 'Chores', provider: 'local', order: 2,
    }))
    const move = (listId: Id<'taskLists'>) => s.as.mutation(api.tasks.moveToList,
      { groupSlug: SLUG, taskId: item._id, listId })
    await move(chores)
    const mon = await undo(s, m)
    const removed = await remove(s, thu)
    await move(s.list)
    const [oil] = await rows(s.t, s.list)
    expect.soft(oil.mealShares?.map(x => x.mealId)).toEqual([mon])
    expect.soft(oil.retiredShares?.map(x => x.mealId)).toEqual([thu])
    await remove(s, mon)
    expect(await takeAll(s, thu, removed.dish)).toEqual([])
  })

  test('putting back 100 items with 18 distinct set-aside dinners each stays within limits', async () => {
    const s = await seed({ limits: true })
    await s.t.run(async ctx => {
      const groupId = (await ctx.db.get(s.list))!.groupId
      const createdBy = (await ctx.db.query('users').first())!._id
      for (let i = 0; i < 100; i++) {
        const retiredShares = []
        for (let j = 0; j < 18; j++) {
          const mealId = await ctx.db.insert('plannedDinners', {
            groupId, title: 'Soup', slot: 'dinner',
            date: new Date(Date.UTC(2023, 0, 1 + i * 18 + j)).toISOString().slice(0, 10),
          })
          await ctx.db.delete(mealId)
          retiredShares.push({ mealId, dish: 'none' })
        }
        await ctx.db.insert('tasks', {
          listId: s.list, createdBy, title: 'Item ' + i, order: i, done: false,
          mealMade: true, retiredShares,
          mealShares: [{ mealId: s.mon, dish: mealDish({ recipeId: s.curry }) }],
        })
      }
    })
    const m = await remove(s, s.mon)
    const taken = await takeAll(s, s.mon, m.dish)
    expect(taken).toHaveLength(100)
    await undo(s, m, taken)
    expect(await rows(s.t, s.list)).toHaveLength(100)
  }, 60000)

  test('Undo on a reselected grocery list follows a restore from before take-off', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const s = await seed()
      await addWeek(s)
      const mon = await remove(s, s.mon)
      const select = (listId: Id<'taskLists'> | null) =>
        s.as.mutation(api.kitchen.setGroceryList, { groupSlug: SLUG, listId })
      await select(null)
      const mon2 = await undo(s, mon)
      await select(s.list)
      vi.setSystemTime(Date.now() + 1000)
      const thu = await remove(s, s.thu)
      const taken = await takeAll(s, s.thu, thu.dish)
      // Monday is planned again: Thursday's tins come off, Monday's stay.
      expect(taken).toMatchObject([{ kind: 'reduced', after: { quantity: 2 } }])
      const thu2 = await undo(s, thu, taken)
      await expectBoth(s, mon2, thu2)
    } finally {
      vi.useRealTimers()
    }
  })

  test('converting a task list to groceries keeps a dinner restored before take-off', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const { s, m, t, taken } = await oilSnapshot()
      const thu = await undo(s, t, taken)
      const [oil] = await rows(s.t, s.list)
      const listId = await s.t.run(async ctx => ctx.db.insert('taskLists', {
        groupId: (await ctx.db.get(s.list))!.groupId, name: 'Chores', provider: 'local', order: 2,
      }))
      await s.as.mutation(api.tasks.moveToList, { groupSlug: SLUG, taskId: oil._id, listId })
      const mon = await undo(s, m)
      await s.as.mutation(api.kitchen.setGroceryList, { groupSlug: SLUG, listId })
      vi.setSystemTime(Date.now() + 1000)
      const removed = await remove(s, thu)
      const batch = await takeAll(s, thu, removed.dish)
      // Monday still wants the oil: Thursday's share is set aside, not offered.
      expect(batch).toHaveLength(0)
      const thu2 = await undo(s, removed, batch)
      const [back] = await rows(s.t, listId)
      expect(back.mealShares?.map(x => x.mealId).sort()).toEqual([mon, thu2].sort())
      expect(back.retiredShares).toBeUndefined()
    } finally {
      vi.useRealTimers()
    }
  })

  test('converting a task list to groceries reads its amounts back, so a removed dinner offers its share (APP-2035)', async () => {
    const s = await seed()
    await addWeek(s)
    const listId = await s.t.run(async ctx => ctx.db.insert('taskLists', {
      groupId: (await ctx.db.get(s.list))!.groupId, name: 'Chores', provider: 'local', order: 2,
    }))
    for (const item of await rows(s.t, s.list))
      await s.as.mutation(api.tasks.moveToList, { groupSlug: SLUG, taskId: item._id, listId })
    // Off a grocery list the amount sits in the title.
    expect((await rows(s.t, listId)).every(item => item.quantity === undefined)).toBe(true)
    // Monday comes off and back while the tins are on the task list (recheck 14).
    const mon2 = await undo(s, await remove(s, s.mon))
    // A subtask of the spaghetti, and a task of the list's own that no meal asked for.
    const { sauce, formula } = await s.t.run(async ctx => {
      const createdBy = (await ctx.db.query('users').first())!._id
      const [spaghetti] = (await ctx.db.query('tasks').withIndex('by_list', q => q.eq('listId', listId)).collect())
        .filter(item => item.title.endsWith('Spaghetti'))
      return {
        sauce: await ctx.db.insert('tasks', {
          listId, createdBy, title: 'Buy sauce', order: 10, done: false, parentTaskId: spaghetti._id,
        }),
        formula: await ctx.db.insert('tasks', { listId, createdBy, title: 'Formula 1', order: 11, done: false }),
      }
    })
    const tickets = await s.t.run(async ctx => ctx.db.insert('tasks', {
      listId, createdBy: (await ctx.db.query('users').first())!._id, title: 'Tickets', order: 12, done: false,
      parentTaskId: formula,
    }))

    await s.as.mutation(api.kitchen.setGroceryList, { groupSlug: SLUG, listId })
    const items = await rows(s.t, listId)
    expect(items.find(item => item.title === 'Kikkererwten')).toMatchObject({ quantity: 4, unit: 'blik' })
    expect(items.find(item => item.title === 'Spaghetti')).toMatchObject({ quantity: 300, unit: 'g' })
    // Only what a meal asked for is read again; the list's own task keeps its title.
    const own = items.find(item => item._id === formula)
    expect([own?.title, own?.quantity]).toEqual(['Formula 1', undefined])
    // A grocery list has no subtasks: one of a meal's item stands on its own.
    expect(items.find(item => item._id === sauce)?.parentTaskId).toBeUndefined()
    // A task no meal asked for is not touched, nor are its subtasks.
    expect(items.find(item => item._id === tickets)?.parentTaskId).toBe(formula)

    const dish = await dishOf(s, s.thu)
    const thu = await remove(s, s.thu)
    const offer = await s.as.query(api.mealGroceries.offer, { groupSlug: SLUG, mealId: s.thu, dish })
    expect(offer.find(item => item.title === 'Kikkererwten')?.change).toEqual({
      kind: 'less',
      to: { quantity: 2, unit: 'blik' },
    })
    const taken = await takeAll(s, s.thu, dish)
    const [left] = (await rows(s.t, listId)).filter(item => item.title === 'Kikkererwten')
    expect(left.quantity).toBe(2)
    expect(left.mealShares?.map(share => share.mealId)).toEqual([mon2])

    const thu2 = await undo(s, thu, taken)
    const [back] = (await rows(s.t, listId)).filter(item => item.title === 'Kikkererwten')
    expect(back.quantity).toBe(4)
    expect(back.mealShares?.map(share => share.mealId).sort()).toEqual([mon2, thu2].sort())
    expect(back.mealShares?.every(share => share.quantity === 2)).toBe(true)

    // The only dinner on an item: its prompt offers the item itself, and
    // taking it off leaves what was its subtask.
    const wedDish = await dishOf(s, s.wed)
    await remove(s, s.wed)
    const wedOffer = await s.as.query(api.mealGroceries.offer, { groupSlug: SLUG, mealId: s.wed, dish: wedDish })
    expect(wedOffer.find(item => item.title === 'Spaghetti')?.change).toEqual({ kind: 'remove' })
    await takeAll(s, s.wed, wedDish)
    const after = await rows(s.t, listId)
    expect(after.some(item => item.title === 'Spaghetti')).toBe(false)
    expect(after.some(item => item._id === sauce)).toBe(true)
  })

  test('unchecking a hand-corrected put-back does not let another Undo overwrite it', async () => {
    const { seeded: s, mon, monTaken, thu, thuTaken } = await twoTakeOffs()
    await undo(s, mon, monTaken)
    const [item] = await chickpeas(s)
    const args = { groupSlug: SLUG, taskId: item._id }
    await s.as.mutation(api.tasks.update, { ...args, done: true })
    await s.as.mutation(api.tasks.update, { ...args, quantity: 3 })
    await s.as.mutation(api.tasks.update, { ...args, done: false })
    expect((await chickpeas(s))[0].quantity).toBe(3)
    await undo(s, thu, thuTaken)
    expect((await s.t.run(ctx => ctx.db.get(item._id)))?.quantity).toBe(3)
  })

  test('moving oil back after 20 dinners went stays within limits', async () => {
    const s = await seed({ limits: true })
    const taskId = await s.t.run(async ctx => {
      const groupId = (await ctx.db.get(s.list))!.groupId
      const createdBy = (await ctx.db.query('users').first())!._id
      const listId = await ctx.db.insert('taskLists', {
        groupId, name: 'Chores', provider: 'local', order: 2,
      })
      const mealShares = [{ mealId: s.mon, dish: mealDish({ recipeId: s.curry }) }]
      for (let i = 0; i < 20; i++) {
        const mealId = await ctx.db.insert('plannedDinners', {
          groupId, date: new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10),
          title: 'Soup', slot: 'dinner',
        })
        await ctx.db.delete(mealId)
        mealShares.push({ mealId, dish: 'none' })
      }
      for (let i = 0; i < 1600; i++)
        await ctx.db.insert('tasks', { listId: s.list, createdBy, title: 'Item ' + i, done: false, order: i })
      return ctx.db.insert('tasks', {
        listId, title: 'Oil', done: false, order: 0, createdBy, mealMade: true, mealShares,
      })
    })
    await s.as.mutation(api.tasks.moveToList, { groupSlug: SLUG, taskId, listId: s.list })
    expect((await s.t.run(ctx => ctx.db.get(taskId)))?.retiredShares).toHaveLength(20)
  }, 60000)

  test('reopening a corrected row leaves the pending Undo on the other open row', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const s = await seed()
      await s.as.mutation(api.groceryLines.add, {
        groupSlug: SLUG, listId: s.list,
        lines: [{ title: 'Kikkererwten', quantity: 6, unit: 'blik', topUp: true,
          meals: [s.mon, s.thu, s.wed].map(mealId => ({ mealId, quantity: 2, unit: 'blik' as const })) }],
      })
      const take = async (id: Id<'plannedDinners'>) => {
        vi.setSystemTime(Date.now() + 1000)
        const meal = await remove(s, id)
        const taken = await takeAll(s, id, meal.dish)
        return () => undo(s, meal, taken)
      }
      const monday = await take(s.mon)
      const thursday = await take(s.thu)
      const wednesday = await take(s.wed)
      await monday()
      const [bought] = await chickpeas(s)
      const args = { groupSlug: SLUG, taskId: bought._id }
      await s.as.mutation(api.tasks.update, { ...args, done: true })
      vi.setSystemTime(Date.now() + 1000)
      const thu = await thursday()
      const open = (await chickpeas(s)).find(row => !row.done)!
      await s.as.mutation(api.tasks.update, { ...args, quantity: 3 })
      await s.as.mutation(api.tasks.update, { ...args, done: false })
      const wed = await wednesday()
      const back = await chickpeas(s)
      expect([bought, open].map(x => back.find(y => y._id === x._id)?.quantity)).toEqual([3, 4])
      expect(back.find(x => x._id === open._id)?.mealShares?.map(x => x.mealId).sort()).toEqual([thu, wed].sort())
    } finally {
      vi.useRealTimers()
    }
  })

  test('reselecting 100 groceries with 14 shared set-aside dinners stays within limits', async () => {
    const s = await seed({ limits: true })
    const ids = await s.t.run(async ctx => {
      const groupId = (await ctx.db.get(s.list))!.groupId
      const meals = []
      for (let i = 0; i < 14; i++)
        meals.push(await ctx.db.insert('plannedDinners', {
          groupId, date: new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10),
          title: 'Soup', slot: 'dinner',
        }))
      return meals
    })
    await s.as.mutation(api.groceryLines.add, {
      groupSlug: SLUG, listId: s.list,
      lines: Array.from({ length: 100 }, (_, i) => ({
        title: 'Item ' + i, topUp: true,
        meals: [...ids, s.mon].map(mealId => ({ mealId })),
      })),
    })
    for (const id of ids) await remove(s, id)
    expect((await rows(s.t, s.list))[0].retiredShares).toHaveLength(14)
    await s.as.mutation(api.kitchen.setGroceryList, { groupSlug: SLUG, listId: null })
    await s.as.mutation(api.kitchen.setGroceryList, { groupSlug: SLUG, listId: s.list })
    expect(await rows(s.t, s.list)).toHaveLength(100)
  }, 60000)

  test('deleting a put-back on a temporarily deselected list keeps it gone', async () => {
    const { seeded: s, mon, monTaken, thu, thuTaken } = await twoTakeOffs()
    await undo(s, mon, monTaken)
    const [item] = await chickpeas(s)
    await s.as.mutation(api.kitchen.setGroceryList, { groupSlug: SLUG, listId: null })
    await s.as.mutation(api.tasks.remove, { groupSlug: SLUG, taskId: item._id })
    await s.as.mutation(api.kitchen.setGroceryList, { groupSlug: SLUG, listId: s.list })
    await undo(s, thu, thuTaken)
    expect((await chickpeas(s)).map(x => x.quantity)).toEqual([])
  })

  for (const deleted of ['passed-over', 'target'] as const) {
    test('deleting the ' + deleted + ' row after reopening a correction', async () => {
      vi.useFakeTimers({ toFake: ['Date'] })
      try {
        const s = await seed()
        await s.as.mutation(api.groceryLines.add, {
          groupSlug: SLUG, listId: s.list,
          lines: [{ title: 'Kikkererwten', quantity: 6, unit: 'blik', topUp: true,
            meals: [s.mon, s.thu, s.wed].map(mealId => ({ mealId, quantity: 2, unit: 'blik' as const })) }],
        })
        const take = async (id: Id<'plannedDinners'>) => {
          vi.setSystemTime(Date.now() + 1000)
          const meal = await remove(s, id)
          const taken = await takeAll(s, id, meal.dish)
          return () => undo(s, meal, taken)
        }
        const monday = await take(s.mon)
        const thursday = await take(s.thu)
        const wednesday = await take(s.wed)
        await monday()
        const [first] = await chickpeas(s)
        const args = { groupSlug: SLUG, taskId: first._id }
        await s.as.mutation(api.tasks.update, { ...args, done: true })
        vi.setSystemTime(Date.now() + 1000)
        const thu = await thursday()
        const second = (await chickpeas(s)).find(row => !row.done)!
        await s.as.mutation(api.tasks.update, { ...args, quantity: 3 })
        await s.as.mutation(api.tasks.update, { ...args, done: false })
        await s.as.mutation(api.tasks.remove, {
          groupSlug: SLUG, taskId: deleted === 'target' ? second._id : first._id,
        })
        const wed = await wednesday()
        const back = await chickpeas(s)
        expect(back.map(row => row.quantity).sort()).toEqual(deleted === 'target' ? [3] : [4])
        if (deleted === 'passed-over')
          expect(back[0].mealShares?.map(x => x.mealId).sort()).toEqual([thu, wed].sort())
      } finally {
        vi.useRealTimers()
      }
    })
  }
  test('reselecting 100 groceries after 11 distinct dinners per item went while away', async () => {
    const s = await seed({ limits: true })
    const ids = await s.t.run(async ctx => {
      const groupId = (await ctx.db.get(s.list))!.groupId
      const meals = []
      for (let i = 0; i < 1100; i++)
        meals.push(await ctx.db.insert('plannedDinners', {
          groupId, title: 'Soup', slot: 'dinner',
          date: new Date(Date.UTC(2023, 0, 1 + i)).toISOString().slice(0, 10),
        }))
      return meals
    })
    await s.as.mutation(api.groceryLines.add, {
      groupSlug: SLUG, listId: s.list,
      lines: Array.from({ length: 100 }, (_, i) => ({
        title: 'Item ' + i, topUp: true,
        meals: [s.mon, ...ids.slice(i * 11, i * 11 + 11)].map(mealId => ({ mealId })),
      })),
    })
    await s.as.mutation(api.kitchen.setGroceryList, { groupSlug: SLUG, listId: null })
    for (const id of ids) await remove(s, id)
    await s.as.mutation(api.kitchen.setGroceryList, { groupSlug: SLUG, listId: s.list })
    expect((await rows(s.t, s.list))[0].retiredShares).toHaveLength(11)
  }, 60000)

  test('a correction on another list leaves the pending Undo on the unedited row', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const s = await seed()
      await s.as.mutation(api.groceryLines.add, {
        groupSlug: SLUG, listId: s.list,
        lines: [{ title: 'Kikkererwten', quantity: 6, unit: 'blik', topUp: true,
          meals: [s.mon, s.thu, s.wed].map(mealId => ({ mealId, quantity: 2, unit: 'blik' as const })) }],
      })
      const take = async (id: Id<'plannedDinners'>) => {
        vi.setSystemTime(Date.now() + 1000)
        const meal = await remove(s, id)
        const taken = await takeAll(s, id, meal.dish)
        return () => undo(s, meal, taken)
      }
      const monday = await take(s.mon)
      const thursday = await take(s.thu)
      const wednesday = await take(s.wed)
      vi.setSystemTime(Date.now() + 1000)
      await monday()
      const [first] = await chickpeas(s)
      const other = await s.t.run(async ctx => ctx.db.insert('taskLists', {
        groupId: (await ctx.db.get(s.list))!.groupId, name: 'Market',
        kind: 'groceries', provider: 'local', order: 2,
      }))
      const args = { groupSlug: SLUG, taskId: first._id }
      const move = (listId: Id<'taskLists'>) => s.as.mutation(api.tasks.moveToList, { ...args, listId })
      await move(other)
      vi.setSystemTime(Date.now() + 1000)
      const thu = await thursday()
      const [second] = await chickpeas(s)
      await s.as.mutation(api.tasks.update, { ...args, quantity: 3 })
      await move(s.list)
      const wed = await wednesday()
      const back = await chickpeas(s)
      expect([first, second].map(x => back.find(y => y._id === x._id)?.quantity)).toEqual([3, 4])
      expect(back.find(x => x._id === second._id)?.mealShares?.map(x => x.mealId).sort()).toEqual([thu, wed].sort())
    } finally {
      vi.useRealTimers()
    }
  })

  for (const edit of [{ quantity: 3 }, { title: 'Beans' }]) {
    test('protects a put-back corrected on another list ' + JSON.stringify(edit), async () => {
      vi.useFakeTimers({ toFake: ['Date'] })
      try {
        const { seeded: s, mon, monTaken, thu, thuTaken } = await twoTakeOffs()
        vi.setSystemTime(Date.now() + 1000)
        await undo(s, mon, monTaken)
        const [item] = await chickpeas(s)
        const other = await s.t.run(async ctx => ctx.db.insert('taskLists', {
          groupId: (await ctx.db.get(s.list))!.groupId, name: 'Market',
          kind: 'groceries', provider: 'local', order: 2,
        }))
        const args = { groupSlug: SLUG, taskId: item._id }
        const move = (listId: Id<'taskLists'>) => s.as.mutation(api.tasks.moveToList, { ...args, listId })
        await move(other)
        await s.as.mutation(api.tasks.update, { ...args, ...edit })
        await move(s.list)
        const before = await s.t.run(ctx => ctx.db.get(item._id))
        const id = await undo(s, thu, thuTaken)
        expect((await s.t.run(ctx => ctx.db.get(item._id)))?.quantity).toBe(before?.quantity)
        expect((await chickpeas(s)).filter(x => x._id !== item._id)).toMatchObject([
          { quantity: 2, mealShares: [{ mealId: id }] },
        ])
      } finally {
        vi.useRealTimers()
      }
    })
  }

  test('reselecting 100 groceries after 20 distinct dinners per item went while away', async () => {
    const s = await seed({ limits: true })
    const ids = await s.t.run(async ctx => {
      const groupId = (await ctx.db.get(s.list))!.groupId
      const meals = []
      for (let i = 0; i < 2000; i++)
        meals.push(await ctx.db.insert('plannedDinners', {
          groupId, title: 'Soup', slot: 'dinner',
          date: new Date(Date.UTC(2020, 0, 1 + i)).toISOString().slice(0, 10),
        }))
      return meals
    })
    await s.as.mutation(api.groceryLines.add, {
      groupSlug: SLUG, listId: s.list,
      lines: Array.from({ length: 100 }, (_, i) => ({
        title: 'Item ' + i, topUp: true,
        meals: [s.mon, ...ids.slice(i * 20, i * 20 + 20)].map(mealId => ({ mealId })),
      })),
    })
    await s.as.mutation(api.kitchen.setGroceryList, { groupSlug: SLUG, listId: null })
    for (const id of ids) await remove(s, id)
    await s.as.mutation(api.kitchen.setGroceryList, { groupSlug: SLUG, listId: s.list })
    expect((await rows(s.t, s.list))[0].retiredShares).toHaveLength(20)
  }, 60000)

  test('editing a passed-over original again leaves Thursday’s Undo on Monday’s row', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const s = await seed()
      const groupSlug = SLUG
      await s.as.mutation(api.groceryLines.add, {
        groupSlug, listId: s.list,
        lines: [{ title: 'Kikkererwten', quantity: 6, unit: 'blik', topUp: true,
          meals: [s.mon, s.thu, s.wed].map(mealId => ({ mealId, quantity: 2, unit: 'blik' as const })) }],
      })
      const [original] = await chickpeas(s)
      const mon = await remove(s, s.mon)
      const mt = await takeAll(s, s.mon, mon.dish)
      const thu = await remove(s, s.thu)
      const tt = await takeAll(s, s.thu, thu.dish)
      const other = await s.t.run(async ctx => ctx.db.insert('taskLists', {
        groupId: (await ctx.db.get(s.list))!.groupId, name: 'Market',
        kind: 'groceries', provider: 'local', order: 2,
      }))
      const args = { groupSlug, taskId: original._id }
      const move = (listId: Id<'taskLists'>) => s.as.mutation(api.tasks.moveToList, { ...args, listId })
      await move(other)
      vi.setSystemTime(Date.now() + 1000)
      const mon2 = await undo(s, mon, mt)
      const [back] = await chickpeas(s)
      await s.as.mutation(api.tasks.update, { ...args, quantity: 3 })
      await move(s.list)
      await s.as.mutation(api.tasks.update, { ...args, quantity: 5 })
      const thu2 = await undo(s, thu, tt)
      const items = await chickpeas(s)
      expect(items.find(x => x._id === original._id)?.quantity).toBe(5)
      const restored = items.find(x => x._id === back._id)!
      expect(restored.quantity).toBe(4)
      expect(restored.mealShares?.map(x => x.mealId).sort()).toEqual([mon2, thu2].sort())
    } finally {
      vi.useRealTimers()
    }
  })

  test('reselecting 100 items with 20 departed dinners and a distinct remaining dinner per item', async () => {
    const s = await seed({ limits: true })
    const ids = await s.t.run(async ctx => {
      const groupId = (await ctx.db.get(s.list))!.groupId
      const meals = []
      for (let i = 0; i < 2100; i++)
        meals.push(await ctx.db.insert('plannedDinners', {
          groupId, title: 'Soup', slot: 'dinner',
          date: new Date(Date.UTC(2020, 0, 1 + i)).toISOString().slice(0, 10),
        }))
      return meals
    })
    await s.as.mutation(api.groceryLines.add, {
      groupSlug: SLUG, listId: s.list,
      lines: Array.from({ length: 100 }, (_, i) => ({
        title: 'Item ' + i, topUp: true,
        meals: ids.slice(i * 21, i * 21 + 21).map(mealId => ({ mealId })),
      })),
    })
    const select = (listId: Id<'taskLists'> | null) =>
      s.as.mutation(api.kitchen.setGroceryList, { groupSlug: SLUG, listId })
    await select(null)
    for (const [i, id] of ids.entries()) if (i % 21) await remove(s, id)
    await select(s.list)
    expect((await rows(s.t, s.list))[0].retiredShares).toHaveLength(20)
  }, 60000)

  test('two reductions still share a replacement after a correction on another list', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const s = await seed()
      const groupSlug = SLUG
      await s.as.mutation(api.groceryLines.add, {
        groupSlug, listId: s.list,
        lines: [{ title: 'Kikkererwten', quantity: 6, unit: 'blik', topUp: true,
          meals: [s.mon, s.thu, s.wed].map(mealId => ({ mealId, quantity: 2, unit: 'blik' as const })) }],
      })
      const [original] = await chickpeas(s)
      const mon = await remove(s, s.mon)
      const mt = await takeAll(s, s.mon, mon.dish)
      const thu = await remove(s, s.thu)
      const tt = await takeAll(s, s.thu, thu.dish)
      const other = await s.t.run(async ctx => ctx.db.insert('taskLists', {
        groupId: (await ctx.db.get(s.list))!.groupId, name: 'Market',
        kind: 'groceries', provider: 'local', order: 2,
      }))
      const args = { groupSlug, taskId: original._id }
      const move = (listId: Id<'taskLists'>) => s.as.mutation(api.tasks.moveToList, { ...args, listId })
      await move(other)
      await s.as.mutation(api.tasks.update, { ...args, quantity: 5 })
      await move(s.list)
      vi.setSystemTime(Date.now() + 1000)
      const mon2 = await undo(s, mon, mt)
      vi.setSystemTime(Date.now() + 1000)
      const thu2 = await undo(s, thu, tt)
      const items = await chickpeas(s)
      expect(items.find(x => x._id === original._id)?.quantity).toBe(5)
      const back = items.filter(x => x._id !== original._id)
      expect(back.map(x => x.quantity)).toEqual([4])
      expect(back[0].mealShares?.map(x => x.mealId).sort()).toEqual([mon2, thu2].sort())
    } finally {
      vi.useRealTimers()
    }
  })

  test('a snapshot sent again after the item moved to another grocery list puts nothing back', async () => {
    const s = await seed()
    await addWeek(s)
    const mon = await remove(s, s.mon)
    const taken = await takeAll(s, s.mon, mon.dish)
    await undo(s, mon, taken)
    const [item] = await chickpeas(s)
    const listId = await s.t.run(async ctx => ctx.db.insert('taskLists', {
      groupId: (await ctx.db.get(s.list))!.groupId, name: 'Markt',
      provider: 'local', kind: 'groceries', order: 2,
    }))
    await s.as.mutation(api.tasks.moveToList, { groupSlug: SLUG, taskId: item._id, listId })
    await s.as.mutation(api.mealGroceries.putBack, { groupSlug: SLUG, taken })
    const all = [...await chickpeas(s), ...await rows(s.t, listId)]
    expect(all.reduce((sum, r) => sum + (r.quantity ?? 0), 0)).toBe(4)
  })

  test('a snapshot sent again after Kies was undone with it puts nothing back', async () => {
    const s = await seed()
    await addWeek(s)
    const dish = await dishOf(s, s.thu)
    const chosen = { recipeId: s.puttanesca }
    const { id, previous } = await s.as.mutation(api.mealIdeas.choose, {
      groupSlug: SLUG, date: THU, slot: 'dinner', replaceId: s.thu, ...chosen,
    })
    const taken = await takeAll(s, id, dish)
    expect((await chickpeas(s))[0].quantity).toBe(2)
    await s.t.run(ctx => ctx.db.delete(s.curry))
    expect(await s.as.mutation(api.mealIdeas.unchoose, {
      groupSlug: SLUG, id, chosen, previous, groceries: taken,
    })).toBe(true)
    expect((await chickpeas(s))[0].quantity).toBe(4)
    await s.as.mutation(api.mealGroceries.putBack, { groupSlug: SLUG, taken })
    expect((await chickpeas(s))[0].quantity).toBe(4)
  })

  test('an item moved back onto its grocery list names the dinner Undo put back meanwhile', async () => {
    const { seeded: s, mon, thu, taken } = await oneTakeOff()
    const mon2 = await undo(s, mon, taken)
    const [item] = await chickpeas(s)
    const listId = await s.t.run(async ctx => ctx.db.insert('taskLists', {
      groupId: (await ctx.db.get(s.list))!.groupId, name: 'Chores', provider: 'local', order: 2,
    }))
    const move = (listId: Id<'taskLists'>) => s.as.mutation(api.tasks.moveToList,
      { groupSlug: SLUG, taskId: item._id, listId })
    await move(listId)
    const thu2 = await undo(s, thu)
    await move(s.list)
    await s.as.mutation(api.mealGroceries.putBack, { groupSlug: SLUG, taken })
    const removed = await remove(s, mon2)
    const offer = await s.as.query(api.mealGroceries.offer, {
      groupSlug: SLUG, mealId: mon2, dish: removed.dish,
    })
    expect(offer[0]?.change).toEqual({ kind: 'less', to: { quantity: 2, unit: 'blik' } })
    expect((await chickpeas(s))[0].mealShares?.map(x => x.mealId)).toContain(thu2)
  })

  test('100 items each put back 20 times stay within limits', async () => {
    const s = await seed({ limits: true })
    const { mon, thu, list, as } = s
    await as.mutation(api.groceryLines.add, {
      groupSlug: SLUG, listId: list,
      lines: Array.from({length: 100}, (_, i) => ({
        title: 'Beans ' + i, quantity: 4, unit: 'blik' as const, topUp: true,
        meals: [mon, thu].map(mealId => ({ mealId, quantity: 2, unit: 'blik' as const })),
      })),
    })
    const m = await remove(s, mon)
    const first = await takeAll(s, mon, m.dish)
    expect(first).toHaveLength(100)
    let id = thu
    for (let i = 0; i < 20; i++) {
      const t = await remove(s, id)
      const batch = await takeAll(s, id, t.dish)
      expect(batch).toHaveLength(100)
      id = await undo(s, t, batch)
    }
    await undo(s, m, first)
    expect((await rows(s.t, list)).every(x => x.quantity === 4)).toBe(true)
  }, 120000)

  async function oilSnapshot() {
    const s = await seed()
    await s.as.mutation(api.groceryLines.add, {
      groupSlug: SLUG, listId: s.list,
      lines: [{ title: 'Oil', topUp: true, meals: [
        { mealId: s.mon, label: 'Mon' }, { mealId: s.thu, label: 'Thu' },
      ] }],
    })
    const m = await remove(s, s.mon)
    const t = await remove(s, s.thu)
    const taken = await takeAll(s, s.thu, t.dish)
    expect(taken).toMatchObject([{ kind: 'removed', retiredShares: [{ mealId: s.mon }] }])
    return { s, m, t, taken }
  }

  test('a snapshot sent again leaves a set-aside share set aside', async () => {
    const { s, m, t, taken } = await oilSnapshot()
    const mon = await undo(s, m)
    const thu = await undo(s, t, taken)
    await remove(s, thu)
    const [before] = await rows(s.t, s.list)
    expect(before).toMatchObject({
      notes: 'Mon', mealShares: [{ mealId: mon }], retiredShares: [{ mealId: thu }],
    })
    await s.as.mutation(api.mealGroceries.putBack, { groupSlug: SLUG, taken })
    expect(await rows(s.t, s.list)).toEqual([before])
  })

  test('an item moved back revives a set-aside share whose dinner Undo put back meanwhile', async () => {
    const { s, m, t, taken } = await oilSnapshot()
    const thu = await undo(s, t, taken)
    const [item] = await rows(s.t, s.list)
    const chores = await s.t.run(async ctx => ctx.db.insert('taskLists', {
      groupId: (await ctx.db.get(s.list))!.groupId, name: 'Chores', provider: 'local', order: 2,
    }))
    const move = (listId: Id<'taskLists'>) => s.as.mutation(api.tasks.moveToList,
      { groupSlug: SLUG, taskId: item._id, listId })
    await move(chores)
    const mon = await undo(s, m)
    await move(s.list)
    await s.as.mutation(api.mealGroceries.putBack, { groupSlug: SLUG, taken })
    const [after] = await rows(s.t, s.list)
    expect(after.mealShares?.map(x => x.mealId).sort()).toEqual([mon, thu].sort())
    expect(after.retiredShares).toBeUndefined()
  })

  test('a set-aside share follows repeated restores and a deleted recipe', async () => {
    const { s, m, t, taken } = await oilSnapshot()
    const mon = await undo(s, m)
    const m2 = await remove(s, mon)
    await s.t.run(ctx => ctx.db.delete(s.curry))
    const mon2 = await undo(s, m2)
    const thu = await undo(s, t, taken)
    const [item] = await rows(s.t, s.list)
    expect(item.mealShares?.map(x => x.mealId).sort()).toEqual([mon2, thu].sort())
    expect(item.mealShares?.map(x => x.dish)).toEqual(['none','none'])
    expect(item.retiredShares).toBeUndefined()
  })
})

describe('a removed dinner’s unseen share comes off with it (APP-2024)', () => {
  /** Olive oil without an amount, wanted by Wednesday's pasta and Thursday's curry. */
  async function sharedOil() {
    const seeded = await seed()
    const { as, t, list, wed, thu } = seeded
    const dishOf = async (id: Id<'plannedDinners'>) =>
      await t.run(async (ctx) => mealDish((await ctx.db.get(id)) ?? {}))
    const wedDish = await dishOf(wed)
    const thuDish = await dishOf(thu)
    const addOil = async (mealId: Id<'plannedDinners'>, dish: string, label: string) =>
      await as.mutation(api.groceryLines.add, {
        groupSlug: SLUG,
        listId: list,
        lines: [{ title: 'Olijfolie', topUp: true, meals: [{ mealId, dish, label }] }],
      })
    await addOil(wed, wedDish, 'Pasta · Wed')
    await addOil(thu, thuDish, 'Curry · Thu')
    const oil = async () => (await rows(t, list)).find((row) => row.title === 'Olijfolie')
    const meals = async () => (await oil())?.mealShares?.map((share) => share.mealId)
    expect((await oil())?.notes).toBe('Pasta · Wed, Curry · Thu')
    const offer = (mealId: Id<'plannedDinners'>, dish: string) =>
      as.query(api.mealGroceries.offer, { groupSlug: SLUG, mealId, dish })
    return { ...seeded, wedDish, thuDish, oil, meals, offer, addOil }
  }

  test('removing Wednesday leaves only Thursday’s share, and Undo brings both back', async () => {
    const { as, wed, thu, wedDish, thuDish, oil, meals, offer } = await sharedOil()
    const { recipeId, ...removed } = await as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: wed })
    expect(await meals()).toEqual([thu])
    expect((await oil())?.notes).toBe('Curry · Thu')
    // No row that would change nothing.
    expect(await offer(wed, wedDish)).toEqual([])

    // The Undo an installed phone sends: nothing new in it.
    const wed2 = await as.mutation(api.mealPlan.restore, { groupSlug: SLUG, recipeId, ...removed })
    expect(await meals()).toEqual([thu, wed2])
    expect((await oil())?.notes).toBe('Curry · Thu, Pasta · Wed')
    expect((await oil())?.retiredShares).toBeUndefined()
    // Wednesday still wants it: taking Thursday off offers nothing.
    await as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: thu })
    expect(await offer(thu, thuDish)).toEqual([])
    expect(await meals()).toEqual([wed2])
    // The last one going offers it.
    await as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: wed2 })
    expect(await offer(wed2, wedDish)).toEqual([
      expect.objectContaining({ title: 'Olijfolie', change: { kind: 'remove' } }),
    ])
  })

  test('a swap sets the old dish’s share aside, and its Undo brings it back', async () => {
    const { as, wed, thu, curry, wedDish, oil, meals, offer } = await sharedOil()
    const chosen = await as.mutation(api.mealIdeas.choose, {
      groupSlug: SLUG,
      date: WED,
      slot: 'dinner',
      recipeId: curry,
      replaceId: wed,
    })
    expect(await meals()).toEqual([thu])
    expect((await oil())?.notes).toBe('Curry · Thu')
    expect(await offer(wed, wedDish)).toEqual([])
    expect(
      await as.mutation(api.mealIdeas.unchoose, {
        groupSlug: SLUG,
        id: chosen.id,
        chosen: { recipeId: curry },
        previous: chosen.previous,
      }),
    ).toBe(true)
    expect((await oil())?.mealShares?.map((share) => [share.mealId, share.dish])).toEqual([
      [thu, `recipe:${curry}`],
      [wed, wedDish],
    ])
    expect((await oil())?.notes).toBe('Curry · Thu, Pasta · Wed')
  })

  test('Undo of a swap sets aside what the swapped-in dish asked for', async () => {
    const { as, wed, thu, curry, wedDish, oil, addOil } = await sharedOil()
    const chosen = await as.mutation(api.mealIdeas.choose, {
      groupSlug: SLUG,
      date: WED,
      slot: 'dinner',
      recipeId: curry,
      replaceId: wed,
    })
    await addOil(wed, `recipe:${curry}`, 'Curry · Wed')
    expect((await oil())?.notes).toBe('Curry · Thu, Curry · Wed')
    await as.mutation(api.mealIdeas.unchoose, {
      groupSlug: SLUG,
      id: chosen.id,
      chosen: { recipeId: curry },
      previous: chosen.previous,
    })
    expect((await oil())?.mealShares?.map((share) => [share.mealId, share.dish])).toEqual([
      [thu, `recipe:${curry}`],
      [wed, wedDish],
    ])
    expect((await oil())?.notes).toBe('Curry · Thu, Pasta · Wed')
    // A swap back to curry wants it again.
    await as.mutation(api.mealIdeas.choose, { groupSlug: SLUG, date: WED, slot: 'dinner', recipeId: curry, replaceId: wed })
    expect((await oil())?.notes).toBe('Curry · Thu, Curry · Wed')
  })

  test('Undo of a chain of swaps that ended on the old dish keeps its share', async () => {
    const { as, wed, thu, curry, puttanesca, wedDish, meals } = await sharedOil()
    const first = await as.mutation(api.mealIdeas.choose, { groupSlug: SLUG, date: WED, slot: 'dinner', recipeId: curry, replaceId: wed })
    await as.mutation(api.mealIdeas.choose, { groupSlug: SLUG, date: WED, slot: 'dinner', recipeId: puttanesca, replaceId: wed })
    expect(await meals()).toEqual([thu, wed])
    expect(
      await as.mutation(api.mealIdeas.unchoose, {
        groupSlug: SLUG,
        id: wed,
        chosen: { recipeId: puttanesca },
        previous: first.previous,
      }),
    ).toBe(true)
    expect(await meals()).toEqual([thu, wed])
    expect(wedDish).toBe(`recipe:${puttanesca}`)
  })

  test('Undo of two removals after the shared item went brings back both dinners’ shares', async () => {
    const { as, t, list, wed, thu, thuDish, meals, offer } = await sharedOil()
    const { recipeId: wedRecipe, ...wedRemoved } = await as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: wed })
    const { recipeId: thuRecipe, ...thuRemoved } = await as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: thu })
    const thursday = await offer(thu, thuDish)
    expect(thursday.map((item) => item.title)).toEqual(['Olijfolie'])
    const { taken } = await as.mutation(api.mealGroceries.takeOff, {
      groupSlug: SLUG,
      mealId: thu,
      dish: thuDish,
      items: thursday.map(({ taskId, listId }) => ({ taskId, listId, from: {}, change: { kind: 'remove' as const } })),
    })
    expect(await rows(t, list)).toEqual([])
    const thu2 = await as.mutation(api.mealPlan.restore, { groupSlug: SLUG, recipeId: thuRecipe, ...thuRemoved, groceries: taken })
    const wed2 = await as.mutation(api.mealPlan.restore, { groupSlug: SLUG, recipeId: wedRecipe, ...wedRemoved })
    expect(await meals()).toEqual([thu2, wed2])
  })

  test('Undo of a swap while the shared item was off the list still brings its share back', async () => {
    const { as, wed, thu, curry, thuDish, wedDish, meals, offer } = await sharedOil()
    const chosen = await as.mutation(api.mealIdeas.choose, { groupSlug: SLUG, date: WED, slot: 'dinner', recipeId: curry, replaceId: wed })
    const { recipeId, ...thuRemoved } = await as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: thu })
    const thursday = await offer(thu, thuDish)
    const { taken } = await as.mutation(api.mealGroceries.takeOff, {
      groupSlug: SLUG,
      mealId: thu,
      dish: thuDish,
      items: thursday.map(({ taskId, listId }) => ({ taskId, listId, from: {}, change: { kind: 'remove' as const } })),
    })
    await as.mutation(api.mealIdeas.unchoose, { groupSlug: SLUG, id: wed, chosen: { recipeId: curry }, previous: chosen.previous })
    const thu2 = await as.mutation(api.mealPlan.restore, { groupSlug: SLUG, recipeId, ...thuRemoved, groceries: taken })
    expect(await meals()).toEqual([thu2, wed])
    expect(wedDish).toMatch(/^recipe:/)
  })

  test('a share from before dishes were recorded is set aside for the dish it was for', async () => {
    const { as, t, wed, thu, curry, wedDish, oil, meals } = await sharedOil()
    const item = (await oil())!
    await t.run((ctx) =>
      ctx.db.patch(item._id, {
        mealShares: item.mealShares?.map(({ dish, ...share }) => (share.mealId === wed ? share : { ...share, dish })),
      }),
    )
    const chosen = await as.mutation(api.mealIdeas.choose, { groupSlug: SLUG, date: WED, slot: 'dinner', recipeId: curry, replaceId: wed })
    expect(await meals()).toEqual([thu])
    expect((await oil())?.retiredShares).toEqual([expect.objectContaining({ mealId: wed, dish: wedDish })])
    await as.mutation(api.mealIdeas.unchoose, { groupSlug: SLUG, id: wed, chosen: { recipeId: curry }, previous: chosen.previous })
    expect(await meals()).toEqual([thu, wed])
  })

  test('swapping back names only the dish the dinner holds', async () => {
    const { as, wed, thu, curry, puttanesca, oil, addOil } = await sharedOil()
    await as.mutation(api.mealIdeas.choose, { groupSlug: SLUG, date: WED, slot: 'dinner', recipeId: curry, replaceId: wed })
    await addOil(wed, `recipe:${curry}`, 'Curry · Wed')
    await as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: thu })
    expect((await oil())?.notes).toBe('Curry · Wed')
    await as.mutation(api.mealIdeas.choose, { groupSlug: SLUG, date: WED, slot: 'dinner', recipeId: puttanesca, replaceId: wed })
    expect((await oil())?.notes).toBe('Pasta · Wed')
  })

  test('an item with an amount is left for the prompt', async () => {
    const seeded = await seed()
    const { as, t, list, wed, thu } = seeded
    const wedDish = await t.run(async (ctx) => mealDish((await ctx.db.get(wed)) ?? {}))
    const thuDish = await t.run(async (ctx) => mealDish((await ctx.db.get(thu)) ?? {}))
    await as.mutation(api.groceryLines.add, {
      groupSlug: SLUG,
      listId: list,
      lines: [{ title: 'Tomaten', quantity: 2, unit: 'blik', topUp: true, meals: [{ mealId: wed, dish: wedDish, quantity: 2, unit: 'blik' }] }],
    })
    await as.mutation(api.groceryLines.add, {
      groupSlug: SLUG,
      listId: list,
      lines: [{ title: 'Tomaten', quantity: 400, unit: 'g', topUp: true, meals: [{ mealId: thu, dish: thuDish, quantity: 400, unit: 'g' }] }],
    })
    await as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: wed })
    const [tins] = await rows(t, list)
    expect(tins.mealShares?.map((share) => share.mealId)).toEqual([wed, thu])
    expect(tins.retiredShares).toBeUndefined()
  })

  test('an item the person edited since is theirs: Undo gives it no meals back', async () => {
    const { as, wed, oil } = await sharedOil()
    const { recipeId, ...removed } = await as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: wed })
    await as.mutation(api.tasks.update, { groupSlug: SLUG, taskId: (await oil())!._id, quantity: 2, unit: 'fles' })
    await as.mutation(api.mealPlan.restore, { groupSlug: SLUG, recipeId, ...removed })
    expect((await oil())?.mealShares).toBeUndefined()
    expect((await oil())?.retiredShares).toBeUndefined()
  })

  test('a note the person wrote stays through removal and Undo', async () => {
    const { as, t, wed, oil, meals } = await sharedOil()
    const own = (await oil())!._id
    await t.run((ctx) => ctx.db.patch(own, { notes: 'De groene fles' }))
    const { recipeId, ...removed } = await as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: wed })
    expect((await oil())?.notes).toBe('De groene fles')
    await as.mutation(api.mealPlan.restore, { groupSlug: SLUG, recipeId, ...removed })
    expect(await meals()).toHaveLength(2)
    expect((await oil())?.notes).toBe('De groene fles')
  })

  test('a snapshot cannot set aside a share of another Group’s dinner', async () => {
    const { as, t, list, foreign, wed } = await sharedOil()
    await as.mutation(api.mealGroceries.putBack, {
      groupSlug: SLUG,
      taken: [
        {
          kind: 'removed',
          listId: list,
          title: 'Zout',
          order: 9,
          mealShares: [{ mealId: wed }],
          retiredShares: [{ mealId: foreign }, { mealId: wed, dish: 'none' }],
        },
      ],
    })
    const salt = (await rows(t, list)).find((row) => row.title === 'Zout')
    expect(salt?.retiredShares).toEqual([{ mealId: wed, dish: 'none' }])
  })
})

describe('reselection and Undo at extreme dinner volumes stay within Convex limits (APP-2036)', () => {
  type Seeded = Awaited<ReturnType<typeof seed>>
  type Ctx = Parameters<Parameters<Seeded['t']['run']>[0]>[0]

  /** Inserts `count` Soup dinners, a thousand per transaction. */
  async function soups(s: Seeded, count: number) {
    const ids: Id<'plannedDinners'>[] = []
    for (let start = 0; start < count; start += 1000)
      ids.push(
        ...(await s.t.run(async (ctx) => {
          const groupId = (await ctx.db.get(s.list))!.groupId
          const made: Id<'plannedDinners'>[] = []
          for (let i = start; i < Math.min(count, start + 1000); i++)
            made.push(
              await ctx.db.insert('plannedDinners', {
                groupId, title: 'Soup', slot: 'dinner',
                date: new Date(Date.UTC(2020, 0, 1 + i)).toISOString().slice(0, 10),
              }),
            )
          return made
        })),
      )
    return ids
  }

  /** What an Undo of taking dinner `id` off the plan records: a new row, linked from the old. */
  async function restoreRow(ctx: Ctx, id: Id<'plannedDinners'>) {
    const { _id, _creationTime, ...row } = (await ctx.db.get(id))!
    await ctx.db.delete(id)
    const to = await ctx.db.insert('plannedDinners', row)
    const dish = mealDish(row)
    await ctx.db.insert('plannedDinnerRestores', { groupId: row.groupId, from: id, to, fromDish: dish, toDish: dish })
    return to
  }

  /** Restores each of `ids`, a thousand per transaction, answering old row → new row. */
  async function restoreAll(s: Seeded, ids: readonly Id<'plannedDinners'>[]) {
    const now = new Map<string, Id<'plannedDinners'>>()
    for (let start = 0; start < ids.length; start += 1000)
      await s.t.run(async (ctx) => {
        for (const id of ids.slice(start, start + 1000)) now.set(id, await restoreRow(ctx, id))
      })
    return now
  }

  /** `count` links of a long-gone dinner to itself: history no share names. */
  async function oldLinks(s: Seeded, count: number) {
    const [gone] = await soups(s, 1)
    await s.t.run((ctx) => ctx.db.delete(gone))
    for (let start = 0; start < count; start += 2000)
      await s.t.run(async (ctx) => {
        const groupId = (await ctx.db.get(s.list))!.groupId
        for (let i = start; i < Math.min(count, start + 2000); i++)
          await ctx.db.insert('plannedDinnerRestores', { groupId, from: gone, to: gone, fromDish: 'none', toDish: 'none' })
      })
  }

  async function reselectAfterRestores(extraLinks: number, times = 1) {
    const s = await seed({ limits: true })
    const ids = await soups(s, 2100)
    await s.as.mutation(api.groceryLines.add, {
      groupSlug: SLUG, listId: s.list,
      lines: Array.from({ length: 100 }, (_, i) => ({
        title: 'Item ' + i, topUp: true,
        meals: ids.slice(i * 21, i * 21 + 21).map((mealId) => ({ mealId })),
      })),
    })
    const select = (listId: Id<'taskLists'> | null) =>
      s.as.mutation(api.kitchen.setGroceryList, { groupSlug: SLUG, listId })
    await select(null)
    // Every item keeps one dinner as it was; the other twenty were restored while away.
    let restored = await restoreAll(s, ids.filter((_, i) => i % 21 !== 0))
    for (let again = 1; again < times; again++) {
      const next = await restoreAll(s, [...restored.values()])
      restored = new Map([...restored].map(([from, to]) => [from, next.get(to)!]))
    }
    if (extraLinks > 0) await oldLinks(s, extraLinks)
    await select(s.list)
    const items = await rows(s.t, s.list)
    expect(items).toHaveLength(100)
    const shares = items.flatMap((item) => item.mealShares ?? [])
    expect(shares).toHaveLength(2100)
    expect(items.every((item) => !item.retiredShares?.length)).toBe(true)
    const expected = ids.map((id) => restored.get(id) ?? id).sort()
    expect(shares.map((share) => share.mealId).sort()).toEqual(expected)
    const live = await s.t.run(async (ctx) => {
      const found = await Promise.all(shares.map((share) => ctx.db.get(share.mealId)))
      return found.every((meal) => meal !== null)
    })
    expect(live).toBe(true)
  }

  test('reselecting 100 items with 21 distinct dinners each after 2,000 of them were restored', async () => {
    await reselectAfterRestores(0)
  }, 120000)

  test('the same reselection in a Group with more than 8,000 restore links', async () => {
    await reselectAfterRestores(8001)
  }, 120000)

  test('the same reselection with 16,000 restore links in the Group', async () => {
    await reselectAfterRestores(14001)
  }, 120000)

  test('the same reselection after three restores in a row of each dinner and 6,000 other links', async () => {
    await reselectAfterRestores(6000, 3)
  }, 120000)

  test('reselecting one item with 24,000 restore links and 8,001 dinners stays within the documents read', async () => {
    const s = await seed({ limits: true })
    const ids = await soups(s, 8001)
    await oldLinks(s, 24000)
    await s.as.mutation(api.groceryLines.add, {
      groupSlug: SLUG, listId: s.list,
      lines: [{ title: 'Soepgroente', topUp: true, meals: [{ mealId: ids[0] }] }],
    })
    const select = (listId: Id<'taskLists'> | null) =>
      s.as.mutation(api.kitchen.setGroceryList, { groupSlug: SLUG, listId })
    await select(null)
    const [restored] = (await restoreAll(s, [ids[0]])).values()
    await select(s.list)
    const [item] = await rows(s.t, s.list)
    expect(item.mealShares?.map((share) => share.mealId)).toEqual([restored])
  }, 120000)

  test('reselecting 12,001 items naming one dinner with 20,000 restore links stays within the documents read', async () => {
    const s = await seed({ limits: true })
    const [meal] = await soups(s, 1)
    await oldLinks(s, 20000)
    await s.t.run(async (ctx) => {
      const createdBy = (await ctx.db.query('users').first())!._id
      await ctx.db.insert('tasks', {
        listId: s.list, createdBy, title: 'Soepgroente', order: 0, done: false,
        mealShares: [{ mealId: meal, dish: 'none' }],
      })
    })
    for (let start = 0; start < 12000; start += 3000)
      await s.t.run(async (ctx) => {
        const createdBy = (await ctx.db.query('users').first())!._id
        for (let i = start; i < start + 3000; i++)
          await ctx.db.insert('tasks', { listId: s.list, createdBy, title: 'Item ' + i, order: i + 1, done: false })
      })
    const select = (listId: Id<'taskLists'> | null) =>
      s.as.mutation(api.kitchen.setGroceryList, { groupSlug: SLUG, listId })
    await select(null)
    const [restored] = (await restoreAll(s, [meal])).values()
    await select(s.list)
    const item = (await rows(s.t, s.list)).find((row) => row.title === 'Soepgroente')
    expect(item?.mealShares?.map((share) => share.mealId)).toEqual([restored])
  }, 120000)

  test('one Undo of 100 items with 12 distinct set-aside dinners each, all restored first', async () => {
    const s = await seed({ limits: true })
    const ids = await soups(s, 1200)
    const dish = await s.t.run(async (ctx) => mealDish((await ctx.db.get(ids[0]))!))
    await s.t.run(async (ctx) => {
      const createdBy = (await ctx.db.query('users').first())!._id
      for (let i = 0; i < 100; i++)
        await ctx.db.insert('tasks', {
          listId: s.list, createdBy, title: 'Item ' + i, order: i, done: false,
          quantity: 2, unit: 'blik', mealMade: true,
          mealShares: [{ mealId: s.mon, dish: mealDish({ recipeId: s.curry }), quantity: 2, unit: 'blik' }],
          retiredShares: ids.slice(i * 12, i * 12 + 12).map((mealId) => ({ mealId, dish: 'none' })),
        })
      await ctx.db.insert('tasks', {
        listId: s.list, createdBy, title: 'Melk', order: 100, done: false, quantity: 1, unit: 'l',
        mealShares: [{ mealId: s.thu, dish: mealDish({ recipeId: s.curry }), quantity: 1, unit: 'l' }],
      })
    })
    const melk = async () => (await rows(s.t, s.list)).filter((row) => row.title === 'Melk')
    const [before] = await melk()
    const { recipeId, ...removed } = await s.as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: s.mon })
    const offer = await s.as.query(api.mealGroceries.offer, { groupSlug: SLUG, mealId: s.mon, dish: removed.dish })
    const { taken } = await s.as.mutation(api.mealGroceries.takeOff, {
      groupSlug: SLUG, mealId: s.mon, dish: removed.dish,
      items: (offer as Array<{ taskId: Id<'tasks'>; listId: Id<'taskLists'>; quantity?: number; unit?: string; change: unknown }>).map(
        ({ taskId, listId, quantity, unit, change }) => ({
          taskId, listId, from: { quantity, unit }, change,
        }),
      ) as never,
    })
    expect(taken).toHaveLength(100)
    expect(await rows(s.t, s.list)).toEqual([before])
    const restored = await restoreAll(s, ids)
    const mon2 = await s.as.mutation(api.mealPlan.restore, { groupSlug: SLUG, recipeId, ...removed, groceries: taken })
    expect(await melk()).toEqual([before])
    const items = (await rows(s.t, s.list)).filter((row) => row.title !== 'Melk')
    expect(items).toHaveLength(100)
    for (const item of items) {
      const i = Number(item.title.slice('Item '.length))
      expect(item.quantity).toBe(2)
      expect(item.unit).toBe('blik')
      // Each set-aside dinner holds its dish again: its share is wanted again, once.
      expect(item.mealShares?.map((share) => share.mealId).sort()).toEqual(
        [mon2, ...ids.slice(i * 12, i * 12 + 12).map((id) => restored.get(id)!)].sort(),
      )
      expect(item.mealShares?.slice(1).every((share) => share.dish === dish)).toBe(true)
      expect(item.retiredShares).toBeUndefined()
    }
    expect(dish).toBe('none')
  }, 120000)
})
