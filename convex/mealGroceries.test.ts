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
 * A planned meal's groceries follow the meal (APP-1990): the week menu's
 * lines remember their meals, a second week adds up with the first, and
 * taking a meal off the plan, or swapping it, takes its unbought share off
 * the list again, with Undo putting it back.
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
    const dal = await recipe('Tarka dal')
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
    return { list, wed, thu, mon, foreign, dal }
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

describe('groceries that follow their meals (APP-1990)', () => {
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

  test('removing a dinner takes off what only it added and lowers what it shared; Undo puts it back', async () => {
    const seeded = await seed()
    await addWeek(seeded)
    const { as, t, list, wed, thu } = seeded
    // Bought before the dinner went: stays as it is.
    await as.mutation(api.groceryLines.add, {
      groupSlug: SLUG,
      listId: list,
      lines: [
        {
          title: 'Kappertjes',
          quantity: 1,
          unit: 'pot',
          topUp: true,
          meals: [{ mealId: wed, quantity: 1, unit: 'pot', label: 'Pasta puttanesca · Wed' }],
        },
      ],
    })
    await t.run(async (ctx) => {
      const capers = (await ctx.db.query('tasks').collect()).find(
        (row) => row.title === 'Kappertjes',
      )
      if (capers) await ctx.db.patch(capers._id, { done: true })
    })

    const removed = await as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: wed })
    expect(removed.groceries).toEqual([
      expect.objectContaining({ title: 'Spaghetti', quantity: 300, unit: 'g' }),
    ])
    let list1 = await rows(t, list)
    expect(list1.map((row) => row.title).sort()).toEqual(['Kappertjes', 'Kikkererwten'])

    await as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: thu })
    list1 = await rows(t, list)
    expect(list1.find((row) => row.title === 'Kikkererwten')).toMatchObject({
      quantity: 2,
      notes: 'Curry · Mon',
    })

    // Undo Wednesday: the spaghetti comes back, for the meal as it is back.
    const { groceries, ...meal } = removed
    const restored = await as.mutation(api.mealPlan.restore, {
      groupSlug: SLUG,
      ...meal,
      groceries,
    })
    const spaghetti = (await rows(t, list)).find((row) => row.title === 'Spaghetti')
    expect(spaghetti).toMatchObject({
      quantity: 300,
      unit: 'g',
      notes: 'Pasta puttanesca · Wed',
      mealShares: [{ mealId: restored, quantity: 300, unit: 'g' }],
    })
  })

  test('what someone typed on top stays when the dinner goes', async () => {
    const seeded = await seed()
    await addWeek(seeded)
    const { as, t, list, wed } = seeded
    await t.run(async (ctx) => {
      const spaghetti = (await ctx.db.query('tasks').collect()).find(
        (row) => row.title === 'Spaghetti',
      )
      if (spaghetti) await ctx.db.patch(spaghetti._id, { quantity: 500, notes: 'Volkoren' })
    })
    await as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: wed })
    expect((await rows(t, list)).find((row) => row.title === 'Spaghetti')).toMatchObject({
      quantity: 200,
      notes: 'Volkoren',
    })
  })

  test('swapping a dinner for another dish takes the old dish’s groceries off', async () => {
    const seeded = await seed()
    await addWeek(seeded)
    const { as, t, list, wed, dal } = seeded
    await as.mutation(api.mealPlan.plan, {
      groupSlug: SLUG,
      date: WED,
      slot: 'dinner',
      recipeId: dal,
      replaceId: wed,
    })
    expect((await rows(t, list)).map((row) => row.title)).toEqual(['Kikkererwten'])
  })

  test('a dinner added on its own follows it too', async () => {
    const { as, t, list, wed } = await seed()
    await as.mutation(api.groceryLines.add, {
      groupSlug: SLUG,
      listId: list,
      source: 'Pasta puttanesca',
      lines: [
        {
          title: 'Olijven',
          quantity: 100,
          unit: 'g',
          meals: [{ mealId: wed, quantity: 100, unit: 'g', label: 'Pasta puttanesca · Wed' }],
        },
      ],
    })
    await as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: wed })
    expect(await rows(t, list)).toEqual([])
  })

  test('an item typed by hand stays, even when the dinner named it without an amount', async () => {
    const { as, t, list, wed } = await seed()
    await as.mutation(api.groceryLines.add, {
      groupSlug: SLUG,
      listId: list,
      lines: [{ title: 'Zout', quantity: 2 }],
    })
    await as.mutation(api.groceryLines.add, {
      groupSlug: SLUG,
      listId: list,
      lines: [{ title: 'Zout', meals: [{ mealId: wed, label: 'Pasta puttanesca · Wed' }] }],
    })
    await as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: wed })
    expect(await rows(t, list)).toEqual([expect.objectContaining({ title: 'Zout', quantity: 2 })])
  })

  test('another week naming an amountless item keeps it when the first week goes', async () => {
    const { as, t, list, wed, thu } = await seed()
    const oil = (mealId: Id<'plannedDinners'>, label: string) =>
      as.mutation(api.groceryLines.add, {
        groupSlug: SLUG,
        listId: list,
        lines: [{ title: 'Olijfolie', topUp: true, meals: [{ mealId, label }] }],
      })
    await oil(wed, 'Pasta puttanesca · Wed')
    expect(await oil(thu, 'Curry · Thu')).toEqual({ added: 0, merged: 0, covered: 1 })
    await as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: wed })
    expect(await rows(t, list)).toEqual([
      expect.objectContaining({ title: 'Olijfolie', notes: 'Curry · Thu' }),
    ])
  })

  test('an item the person renamed or gave another amount is theirs, and stays', async () => {
    const seeded = await seed()
    await addWeek(seeded)
    const { as, t, list, wed } = seeded
    const spaghetti = (await rows(t, list)).find((row) => row.title === 'Spaghetti')
    await as.mutation(api.tasks.update, {
      groupSlug: SLUG,
      taskId: spaghetti!._id,
      title: 'Penne',
      quantity: 200,
    })
    await as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: wed })
    expect((await rows(t, list)).find((row) => row.title === 'Penne')).toMatchObject({
      quantity: 200,
    })
  })

  test('Undo puts back the person’s own note and the amount that came off', async () => {
    const seeded = await seed()
    await addWeek(seeded)
    const { as, t, list, wed } = seeded
    await t.run(async (ctx) => {
      const spaghetti = (await ctx.db.query('tasks').collect()).find(
        (row) => row.title === 'Spaghetti',
      )
      if (spaghetti) await ctx.db.patch(spaghetti._id, { quantity: 250, notes: 'Volkoren' })
    })
    const { groceries, ...meal } = await as.mutation(api.mealPlan.remove, {
      groupSlug: SLUG,
      id: wed,
    })
    expect((await rows(t, list)).map((row) => row.title)).toEqual(['Kikkererwten'])
    await as.mutation(api.mealPlan.restore, { groupSlug: SLUG, ...meal, groceries })
    expect((await rows(t, list)).find((row) => row.title === 'Spaghetti')).toMatchObject({
      quantity: 250,
      unit: 'g',
      notes: 'Volkoren',
    })
  })

  test('a repeating item stays open once bought, so it is left alone', async () => {
    const seeded = await seed()
    await addWeek(seeded)
    const { as, t, list, wed } = seeded
    await t.run(async (ctx) => {
      const spaghetti = (await ctx.db.query('tasks').collect()).find(
        (row) => row.title === 'Spaghetti',
      )
      if (spaghetti)
        await ctx.db.patch(spaghetti._id, {
          repeat: { mode: 'fixed', unit: 'week', every: 1 },
          dueDate: '2027-01-06',
        })
    })
    const removed = await as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: wed })
    expect(removed.groceries).toEqual([])
    expect((await rows(t, list)).map((row) => row.title).sort()).toEqual([
      'Kikkererwten',
      'Spaghetti',
    ])
  })

  test('onions typed by hand stay through both dinners going', async () => {
    const { as, t, list, wed, thu } = await seed()
    const add = (lines: Parameters<typeof as.mutation<typeof api.groceryLines.add>>[1]['lines']) =>
      as.mutation(api.groceryLines.add, { groupSlug: SLUG, listId: list, lines })
    await add([{ title: 'Ui', quantity: 2 }])
    await add([{ title: 'Ui', quantity: 3, meals: [{ mealId: wed, quantity: 3 }] }])
    await add([{ title: 'Ui', meals: [{ mealId: thu }] }])
    await as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: wed })
    await as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: thu })
    // The person's item keeps its amount; only the meals' shares go.
    const [onions, ...rest] = await rows(t, list)
    expect(rest).toEqual([])
    expect(onions).toMatchObject({ title: 'Ui', quantity: 5 })
    expect(onions.mealShares).toBeUndefined()
  })

  test('an item meals made goes once its last meal goes, amountless or not', async () => {
    const { as, t, list, wed, thu } = await seed()
    const add = (lines: Parameters<typeof as.mutation<typeof api.groceryLines.add>>[1]['lines']) =>
      as.mutation(api.groceryLines.add, { groupSlug: SLUG, listId: list, lines })
    await add([{ title: 'Ui', meals: [{ mealId: wed }] }])
    await add([{ title: 'Ui', quantity: 2, meals: [{ mealId: thu, quantity: 2 }] }])
    await as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: thu })
    await as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: wed })
    expect(await rows(t, list)).toEqual([])
  })

  test('Undo after the item was renamed puts the groceries back as their own item', async () => {
    const seeded = await seed()
    await addWeek(seeded)
    const { as, t, list, thu, mon } = seeded
    const { groceries, ...meal } = await as.mutation(api.mealPlan.remove, {
      groupSlug: SLUG,
      id: thu,
    })
    const chickpeas = (await rows(t, list)).find((row) => row.title === 'Kikkererwten')
    await as.mutation(api.tasks.update, { groupSlug: SLUG, taskId: chickpeas!._id, title: 'Brood' })
    await as.mutation(api.mealPlan.restore, { groupSlug: SLUG, ...meal, groceries })
    const after = await rows(t, list)
    expect(after.find((row) => row.title === 'Brood')?.mealShares).toBeUndefined()
    expect(after.find((row) => row.title === 'Kikkererwten')).toMatchObject({ quantity: 2 })
    await as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: mon })
    expect((await rows(t, list)).some((row) => row.title === 'Brood')).toBe(true)
  })

  test('Undo after two swaps in a row puts the first dish’s groceries back, and takes the chosen one’s off', async () => {
    const seeded = await seed()
    await addWeek(seeded)
    const { as, t, list, wed, dal } = seeded
    const curry = await t.run(async (ctx) => (await ctx.db.get(seeded.thu))!.recipeId!)
    const first = await as.mutation(api.mealIdeas.choose, {
      groupSlug: SLUG, date: WED, slot: 'dinner', recipeId: dal, replaceId: wed,
    })
    await as.mutation(api.groceryLines.add, {
      groupSlug: SLUG,
      listId: list,
      lines: [{ title: 'Linzen', quantity: 200, unit: 'g', meals: [{ mealId: wed, quantity: 200, unit: 'g' }] }],
    })
    await as.mutation(api.mealIdeas.choose, {
      groupSlug: SLUG, date: WED, slot: 'dinner', recipeId: curry, replaceId: wed,
    })
    await as.mutation(api.groceryLines.add, {
      groupSlug: SLUG,
      listId: list,
      lines: [{ title: 'Rijst', quantity: 300, unit: 'g', meals: [{ mealId: wed, quantity: 300, unit: 'g' }] }],
    })
    expect(
      await as.mutation(api.mealIdeas.unchoose, {
        groupSlug: SLUG, id: first.id, chosen: { recipeId: curry }, previous: first.previous,
      }),
    ).toBe(true)
    const titles = (await rows(t, list)).map((row) => row.title).sort()
    expect(titles).toEqual(['Kikkererwten', 'Spaghetti'])
  })

  test('Undo gives an item back its amount when only an amountless meal kept it', async () => {
    const { as, t, list, wed, thu } = await seed()
    const add = (lines: Parameters<typeof as.mutation<typeof api.groceryLines.add>>[1]['lines']) =>
      as.mutation(api.groceryLines.add, { groupSlug: SLUG, listId: list, lines })
    await add([{ title: 'Zout', quantity: 100, unit: 'g', meals: [{ mealId: wed, quantity: 100, unit: 'g' }] }])
    await add([{ title: 'Zout', meals: [{ mealId: thu }] }])
    const { groceries, ...meal } = await as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: wed })
    expect((await rows(t, list))[0].quantity).toBeUndefined()
    await as.mutation(api.mealPlan.restore, { groupSlug: SLUG, ...meal, groceries })
    expect((await rows(t, list))[0]).toMatchObject({ title: 'Zout', quantity: 100, unit: 'g' })
  })

  test('Undo of a swap puts the old dish’s groceries back', async () => {
    const seeded = await seed()
    await addWeek(seeded)
    const { as, t, list, wed, dal } = seeded
    const { id, previous } = await as.mutation(api.mealIdeas.choose, {
      groupSlug: SLUG,
      date: WED,
      slot: 'dinner',
      recipeId: dal,
      replaceId: wed,
    })
    expect((await rows(t, list)).map((row) => row.title)).toEqual(['Kikkererwten'])
    expect(
      await as.mutation(api.mealIdeas.unchoose, {
        groupSlug: SLUG,
        id,
        chosen: { recipeId: dal },
        previous,
      }),
    ).toBe(true)
    expect((await rows(t, list)).find((row) => row.title === 'Spaghetti')).toMatchObject({
      quantity: 300,
      mealShares: [expect.objectContaining({ mealId: wed, quantity: 300 })],
    })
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
    await as.mutation(api.mealPlan.remove, { groupSlug: SLUG, id: wed })
    expect((await rows(t, list)).map((row) => row.title)).toEqual(['Kikkererwten'])
  })
})
