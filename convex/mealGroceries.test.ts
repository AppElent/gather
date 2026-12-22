import { describe, expect, test } from 'vitest'
import {
  alice,
  carol,
  seedGroup,
  seedMember,
  testConvex,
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

async function seed() {
  const t = testConvex()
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
    return { list, wed, thu, mon, foreign }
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
    expect(eggs.mealShares).toEqual([{ mealId: wed, quantity: 6 }])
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
    expect(eggs.mealShares).toEqual([{ mealId: wed, quantity: 6 }])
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
      { mealId: wed, quantity: 6 },
      { mealId: thu, quantity: 2 },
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
      { mealId: wed, quantity: 300, unit: 'g', label: 'Pasta puttanesca · Wed' },
    ])
  })
})
