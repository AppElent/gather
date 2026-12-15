import {
  collectExport,
  type ExportPage,
  type GatherExport,
} from '@gather/core/data-export'
import { describe, expect, test } from 'vitest'
import { testConvex } from '../test/convexHarness'
import { ENERGY_SECRETS, insertEnergyHousehold } from '../test/energyFixture'
import { api } from './_generated/api'
import type { Id } from './_generated/dataModel'
import { PAGE_SIZE } from './lib/dataExport'
import schema from './schema'

/**
 * "Export your data", asserted from both ends: everything the person can see
 * is in the file, and nothing that is another Member's own — or a secret —
 * is.
 */

type Harness = ReturnType<typeof testConvex>

const asAlice = {
  subject: 'clerk_alice',
  name: 'Alice',
  email: 'alice@example.com',
}
const asBob = { subject: 'clerk_bob', name: 'Bob', email: 'bob@example.com' }
const asCarol = {
  subject: 'clerk_carol',
  name: 'Carol',
  email: 'carol@example.com',
}

async function signUp(t: Harness, identity: typeof asAlice) {
  await t.withIdentity(identity).mutation(api.users.ensureUser, {})
  const user = await t.withIdentity(identity).query(api.users.me, {})
  if (!user) throw new Error('no user row')
  return user._id
}

function exportAs(t: Harness, identity: typeof asAlice) {
  const as = t.withIdentity(identity)
  let pages = 0
  const run = () =>
    collectExport(
      {
        manifest: () => as.query(api.dataExport.manifest, {}),
        page: (request) => {
          pages++
          return as.query(api.dataExport.page, request)
        },
      },
      { now: new Date('2026-10-18T12:00:00Z') },
    )
  return { run, pages: () => pages }
}

interface Household {
  alice: Id<'users'>
  bob: Id<'users'>
  household: Id<'groups'>
  allotment: Id<'groups'>
}

/**
 * Alice and Bob share a household; Alice also has an allotment of her own;
 * Carol, whom Alice has never met, keeps a Group that Shares a recipe into
 * the household. One row in as many Modules as there are, plus each person's
 * private corners, so that the assertions below have something to find — or
 * to not find.
 */
async function household(t: Harness): Promise<Household> {
  const alice = await signUp(t, asAlice)
  const bob = await signUp(t, asBob)
  const carol = await signUp(t, asCarol)

  return await t.run(async (ctx) => {
    // `ensureUser` provisions a first Group; these fixtures want their own.
    for (const m of await ctx.db.query('memberships').collect()) {
      await ctx.db.delete(m._id)
    }
    for (const g of await ctx.db.query('groups').collect()) {
      await ctx.db.delete(g._id)
    }

    const groupPhoto = await ctx.storage.store(new Blob(['group']))
    const household = await ctx.db.insert('groups', {
      name: 'Household',
      slug: 'household',
      inviteCode: 'invite-household',
      imageId: groupPhoto,
      timeZone: 'Europe/Amsterdam',
      kitLeadDays: 11,
    })
    const allotment = await ctx.db.insert('groups', {
      name: 'Allotment',
      slug: 'allotment',
      inviteCode: 'invite-allotment',
    })
    const carols = await ctx.db.insert('groups', {
      name: 'Carol club',
      slug: 'carol-club',
      inviteCode: 'invite-carol',
    })
    await ctx.db.patch(alice, { defaultGroupId: household })

    await ctx.db.insert('memberships', {
      groupId: household,
      userId: alice,
      role: 'admin',
      pinnedModuleIds: ['alice-pin'],
      kitReminders: true,
    })
    await ctx.db.insert('memberships', {
      groupId: household,
      userId: bob,
      role: 'member',
      pinnedModuleIds: ['bob-private-pin'],
      kitReminders: false,
      calendarView: 'week',
    })
    await ctx.db.insert('memberships', {
      groupId: allotment,
      userId: alice,
      role: 'admin',
    })
    await ctx.db.insert('memberships', {
      groupId: carols,
      userId: carol,
      role: 'admin',
    })

    const itemId = await ctx.db.insert('kitItems', {
      groupId: household,
      name: 'Water',
      unit: 'l',
      targetMilli: 12_000,
      revision: 3,
      shortageId: 'private-shortage-key',
      listedShortageId: 'private-shortage-key',
    })
    await ctx.db.insert('kitBatches', {
      groupId: household,
      itemId,
      place: 'Hall',
      quantityMilli: 6_000,
      dateKind: 'bestBefore',
      labelDay: '2027-01-01',
      revision: 1,
    })

    // Kitchen.
    const recipePhoto = await ctx.storage.store(new Blob(['jpeg']))
    const recipeId = await ctx.db.insert('recipes', {
      groupId: household,
      sharedGroupIds: [carols],
      createdByUserId: bob,
      title: 'Stamppot',
      imageId: recipePhoto,
      ingredients: ['kale'],
      steps: ['mash'],
      tags: [],
    })
    await ctx.db.insert('recipes', {
      groupId: carols,
      sharedGroupIds: [household],
      createdByUserId: carol,
      title: 'Carol pie',
      ingredients: [],
      steps: [],
      tags: [],
    })
    const mealEntryId = await ctx.db.insert('mealEntries', {
      groupId: household,
      title: 'Takeaway',
      createdBy: alice,
    })
    await ctx.db.insert('plannedDinners', {
      groupId: household,
      date: '2026-10-19',
      slot: 'dinner',
      recipeId,
      title: 'Stamppot',
    })
    await ctx.db.insert('plannedDinners', {
      groupId: household,
      date: '2026-10-20',
      slot: 'dinner',
      mealEntryId,
      title: 'Takeaway',
    })
    await ctx.db.insert('pantryEntries', {
      groupId: household,
      title: 'Rice',
      createdBy: bob,
    })
    await ctx.db.insert('groceryStaples', {
      groupId: household,
      name: 'Rice',
      key: 'rice',
      aisle: 'pasta_world',
      low: false,
      createdBy: bob,
      keptBy: [alice],
    })

    // Tasks, notes and the calendar.
    const connectionId = await ctx.db.insert('integrationConnections', {
      groupId: household,
      provider: 'todoist',
      accessToken: 'secret-oauth-token',
      accountLabel: 'Todoist',
      connectedBy: bob,
    })
    const chores = await ctx.db.insert('taskLists', {
      groupId: household,
      name: 'Chores',
      provider: 'local',
      order: 0,
    })
    const errands = await ctx.db.insert('taskLists', {
      groupId: household,
      name: 'Errands',
      provider: 'local',
      order: 1,
      retailer: 'albert-heijn',
    })
    await ctx.db.insert('taskLists', {
      groupId: household,
      name: 'Mirrored',
      provider: 'todoist',
      providerConfig: { connectionId, sourceId: 'project-1' },
      order: 2,
    })
    await ctx.db.patch(household, { groceryListId: errands })
    await ctx.db.insert('groceryCategoryOverrides', {
      groupId: household,
      name: 'melk',
      aisle: 'drinks',
      updatedBy: alice,
      updatedAt: 0,
    })
    await ctx.db.insert('groceryRetailerProducts', {
      groupId: household,
      retailer: 'albert-heijn',
      name: 'melk',
      productId: 1525,
      title: 'AH Halfvolle melk',
      unitSize: '1 l',
      updatedBy: bob,
      updatedAt: 0,
    })
    // More than a page across two lists, so the compound cursor has to work.
    for (let i = 0; i < PAGE_SIZE + 5; i++) {
      await ctx.db.insert('tasks', {
        listId: i < PAGE_SIZE + 2 ? chores : errands,
        title: `Task ${i}`,
        done: false,
        createdBy: i % 3 ? alice : bob,
        order: i,
        // The first task is Bob's, given to him by Alice (APP-302).
        ...(i === 0
          ? { assigneeId: bob, assignmentNotice: { by: alice, at: 0 } }
          : {}),
      })
    }
    const bins = await ctx.db.insert('tasks', {
      listId: chores,
      title: 'Bins',
      done: false,
      createdBy: alice,
      order: PAGE_SIZE + 10,
      dueDate: '2026-11-28',
      repeat: { mode: 'fixed', unit: 'week', every: 1, weekdays: [6] },
    })
    // A step of the bins, one level deep (APP-304).
    await ctx.db.insert('tasks', {
      listId: chores,
      title: 'Rinse the bins',
      done: false,
      createdBy: alice,
      order: PAGE_SIZE + 11,
      parentTaskId: bins,
    })
    await ctx.db.insert('taskCompletions', {
      groupId: household,
      taskId: bins,
      completedBy: bob,
      completedAt: 0,
      completedOn: '2026-11-19',
      previousDueDate: '2026-11-21',
      nextDueDate: '2026-11-28',
    })
    const wifiNote = await ctx.db.insert('notes', {
      groupId: household,
      title: 'Wifi',
      body: 'hunter2',
      searchText: 'Wifi\nhunter2',
      createdBy: bob,
      updatedAt: 0,
    })
    // A photo in the note (APP-349).
    await ctx.db.insert('noteImages', {
      groupId: household,
      noteId: wifiNote,
      storageId: await ctx.storage.store(new Blob(['router'])),
      width: 2048,
      height: 1536,
      createdBy: bob,
    })
    const calendarId = await ctx.db.insert('calendars', {
      groupId: household,
      name: 'Family',
      source: 'local',
      createdBy: alice,
    })
    await ctx.db.insert('calendarEvents', {
      calendarId,
      title: 'Dentist',
      date: '2026-10-21',
      createdBy: alice,
      assigneeIds: [bob, carol],
    })
    // A repeating one with one occurrence cancelled (APP-330).
    const swimId = await ctx.db.insert('calendarEvents', {
      calendarId,
      title: 'Swimming',
      date: '2026-10-20',
      createdBy: alice,
      repeat: { unit: 'week', every: 1, weekdays: [2], ends: { never: true } },
    })
    await ctx.db.insert('calendarEventExceptions', {
      groupId: household,
      eventId: swimId,
      occurrenceDate: '2026-10-27',
      cancelled: true,
    })
    // A subscription (APP-332), whose link can be a secret address.
    const schoolId = await ctx.db.insert('calendars', {
      groupId: household,
      name: 'School',
      source: 'subscription',
      createdBy: alice,
      subscription: { lastSyncedAt: 0, eventCount: 0 },
    })
    await ctx.db.insert('calendarFeeds', {
      calendarId: schoolId,
      url: 'https://calendar.example.com/secret-feed-token/basic.ics',
      etag: '"v1"',
    })

    // The baby log, with a photo on a memory.
    const babyId = await ctx.db.insert('babies', {
      groupId: household,
      name: 'Noor',
      birthDate: '2026-01-01',
      trackedTypes: ['feeding'],
      order: 0,
    })
    const memoryPhoto = await ctx.storage.store(new Blob(['memory']))
    await ctx.db.insert('babyEvents', {
      babyId,
      type: 'memory',
      timestamp: 0,
      loggedBy: bob,
      photoId: memoryPhoto,
      data: { what: 'First laugh' },
    })

    // Tastings.
    const subjectId = await ctx.db.insert('tastingSubjects', {
      groupId: household,
      kind: 'cheese',
      name: 'Comté',
      attributes: {},
      createdByUserId: bob,
    })
    await ctx.db.insert('tastings', {
      subjectId,
      groupId: household,
      rating: 4,
      tastedAt: '2026-10-01',
      attributes: {},
      createdByUserId: bob,
    })

    // A Loyalty card, with both photos.
    await ctx.db.insert('loyaltyCards', {
      groupId: household,
      storeName: 'Albert Heijn',
      catalogKey: 'albert-heijn',
      brandColor: '#00a0e2',
      domain: 'ah.nl',
      cardNumber: '2620187342052',
      barcodeFormat: 'EAN_13',
      holder: 'Bob',
      order: 0,
      frontPhotoId: await ctx.storage.store(new Blob(['front'])),
      backPhotoId: await ctx.storage.store(new Blob(['back'])),
      createdByUserId: bob,
    })

    // Money.
    const houseId = await ctx.db.insert('houses', {
      groupId: household,
      createdByUserId: alice,
      name: 'Home',
      order: 0,
    })
    const calculationId = await ctx.db.insert('mortgageCalculations', {
      groupId: household,
      houseId,
      createdByUserId: alice,
      updatedByUserId: alice,
      updatedAt: 0,
      name: 'Plan A',
      order: 0,
    })
    await ctx.db.insert('loanParts', {
      groupId: household,
      calculationId,
      kind: 'annuity',
      principalCents: 100_000_00,
      annualRatePercent: 4,
      termMonths: 360,
      order: 0,
    })
    await ctx.db.insert('homeBuyingCosts', {
      groupId: household,
      houseId,
      updatedByUserId: alice,
      purchasePriceCents: 1,
      ownMoneyCents: 1,
      mortgageCents: 1,
      mortgageRatePercent: 1,
      mortgageTermMonths: 1,
      transferTaxBand: 'ownHome',
      transferTaxPercent: 2,
    })
    await ctx.db.insert('recurringCosts', {
      groupId: household,
      createdByUserId: alice,
      name: 'Rent',
      amountCents: 100_00,
      frequency: 'monthly',
      category: 'housing',
      split: [
        { userId: alice, percent: 50 },
        { userId: bob, percent: 50 },
      ],
      order: 0,
    })
    await ctx.db.insert('savingsGoals', {
      groupId: household,
      createdByUserId: alice,
      name: 'Holiday',
      targetCents: 1,
      targetDate: '2027-01-01',
      savedCents: 0,
      updatedByUserId: alice,
      updatedAt: 0,
      order: 0,
    })
    await ctx.db.insert('splitScenarios', {
      groupId: household,
      createdByUserId: alice,
      createdAt: 0,
      name: 'Weekend',
      payments: [{ party: { userId: bob, name: 'Bob' }, amountCents: 10 }],
      participants: [{ userId: bob, name: 'Bob' }],
      mode: 'equal',
      owed: [],
      transfers: [],
      totalCents: 10,
    })
    const potId = await ctx.db.insert('expensePots', {
      groupId: household,
      name: 'Weekend',
      status: 'open',
      createdBy: alice,
      createdAt: 0,
    })
    const potParticipant = await ctx.db.insert('potParticipants', {
      groupId: household,
      potId,
      party: { userId: bob, name: 'Bob' },
      order: 0,
    })
    await ctx.db.insert('potExpenses', {
      groupId: household,
      potId,
      description: 'Dinner',
      amountCents: 10,
      date: '2026-11-14',
      paidBy: potParticipant,
      category: 'food',
      split: {
        mode: 'equal',
        parts: [{ participantId: potParticipant, owedCents: 10 }],
      },
      receipt: { storageId: await ctx.storage.store(new Blob(['receipt'])) },
      createdBy: alice,
      updatedBy: alice,
      updatedAt: 0,
    })
    await ctx.db.insert('potHistory', {
      groupId: household,
      potId,
      at: 0,
      by: { userId: alice, name: 'Alice' },
      kind: 'potCreated',
      summary: 'Weekend',
    })
    await ctx.db.insert('potSettlements', {
      groupId: household,
      potId,
      from: potParticipant,
      to: potParticipant,
      amountCents: 10,
      createdBy: alice,
      createdAt: 0,
    })
    const holdingId = await ctx.db.insert('holdings', {
      groupId: household,
      createdByUserId: alice,
      kind: 'stock',
      symbol: 'ASML',
      name: 'ASML',
      currency: 'EUR',
      openingDate: '2026-01-01',
      openingUnits: 1,
      openingAverageCostCents: 100,
      order: 0,
    })
    await ctx.db.insert('holdingTransactions', {
      groupId: household,
      holdingId,
      createdByUserId: alice,
      kind: 'buy',
      date: '2026-02-01',
      units: 1,
      pricePerUnitCents: 100,
    })
    await ctx.db.insert('financeSettings', {
      groupId: household,
      homeCurrency: 'EUR',
    })
    await ctx.db.insert('mealPreferences', {
      groupId: household,
      memberDefaults: [{ userId: bob, eatsByDefault: false }],
      allergens: ['peanuts'],
      weeklyBudgetCents: 8500,
      updatedBy: alice,
      updatedAt: 0,
    })
    await ctx.db.insert('mealPlanDrafts', {
      groupId: household,
      weekStart: '2026-11-23',
      date: '2026-11-24',
      slot: 'dinner',
      quickMeal: 'Tosti',
      source: 'fallback',
      wishes: ['moreVeg'],
      wish: 'iets met pompoen',
      createdBy: alice,
      expiresAt: 0,
    })
    await ctx.db.insert('netWorthEntries', {
      groupId: household,
      createdByUserId: alice,
      kind: 'asset',
      label: 'Car',
      amountCents: 1,
      order: 0,
    })
    await ctx.db.insert('netWorthSnapshots', {
      groupId: household,
      takenByUserId: alice,
      takenOn: '2026-10-01',
      takenAt: 0,
      rows: [],
      assetsCents: 1,
      liabilitiesCents: 0,
      netCents: 1,
    })

    // The allotment, Alice's alone.
    await ctx.db.insert('notes', {
      groupId: allotment,
      title: 'Seeds',
      body: 'Beans in May',
      createdBy: alice,
      updatedAt: 0,
    })

    // Records that are the person's own — Alice's, and Bob's that must stay his.
    for (const [userId, who] of [
      [alice, 'Alice'],
      [bob, 'Bob'],
    ] as const) {
      await ctx.db.insert('aiUsage', {
        userId,
        day: who === 'Alice' ? '2026-10-18' : '2026-01-02',
        count: 3,
      })
    }
    await ctx.db.insert('tastingCatalog', {
      seedKey: 'gouda',
      kind: 'cheese',
      name: 'Gouda',
      attributes: {},
    })
    await ctx.db.insert('retailerCatalog', {
      seedKey: 'kruidvat',
      name: 'Kruidvat',
      aliases: [],
      category: 'drugstore',
      brandColor: '#e3007b',
      domain: 'kruidvat.nl',
      barcodeFormat: 'EAN_13',
      formatConfidence: 'sourced',
    })

    // Energy (APP-492): a row in every table, with a token and a key.
    await insertEnergyHousehold(ctx, household, bob)

    return { alice, bob, household, allotment }
  })
}

async function exported(t: Harness) {
  const fixture = await household(t)
  const data = (await exportAs(t, asAlice).run()) as GatherExport
  return { ...fixture, data, text: JSON.stringify(data) }
}

const groupOf = (data: GatherExport, slug: string) => {
  const group = data.groups.find((g) => g.slug === slug)
  if (!group) throw new Error(`no ${slug} in export`)
  return group.tables
}

describe('the export registry', () => {
  test('states a treatment for every table in the schema', async () => {
    const t = testConvex()
    await signUp(t, asAlice)
    const manifest = await t
      .withIdentity(asAlice)
      .query(api.dataExport.manifest, {})
    if (!manifest) throw new Error('no manifest')

    const stated = [
      ...manifest.account,
      ...manifest.group,
      ...manifest.excluded.map((e) => e.table),
    ]
    expect([...stated].sort()).toEqual(Object.keys(schema.tables).sort())
    expect(new Set(stated).size).toBe(stated.length)
  })

  test('is nothing to somebody signed out', async () => {
    const t = testConvex()
    expect(await t.query(api.dataExport.manifest, {})).toBeNull()
    await expect(
      t.query(api.dataExport.page, { table: 'users', cursor: null }),
    ).rejects.toMatchObject({
      data: { kind: 'groups:not-signed-in', message: 'Not authenticated' },
    })
  })
})

describe('what the file contains', () => {
  test('a header that says what it is', async () => {
    const t = testConvex()
    const { data } = await exported(t)
    expect(data.format).toBe('gather.data-export')
    expect(data.version).toBe(1)
    expect(data.exportedAt).toBe('2026-10-18T12:00:00.000Z')
    expect(data.excludedTables).toEqual([
      { table: 'appleSignInLinks', reason: 'bookkeeping' },
      { table: 'idempotencyKeys', reason: 'bookkeeping' },
      { table: 'pushDevices', reason: 'bookkeeping' },
      { table: 'watchDevices', reason: 'bookkeeping' },
      { table: 'tvGrants', reason: 'bookkeeping' },
      { table: 'scheduledNotifications', reason: 'bookkeeping' },
      { table: 'kitCommands', reason: 'bookkeeping' },
      { table: 'kitNotices', reason: 'bookkeeping' },
      { table: 'groceryCategoryCache', reason: 'reference-data' },
      { table: 'groceryAiUsage', reason: 'bookkeeping' },
      { table: 'groceryAiGroupUsage', reason: 'bookkeeping' },
      { table: 'recipeShares', reason: 'bookkeeping' },
      { table: 'tastingCatalog', reason: 'reference-data' },
      { table: 'retailerCatalog', reason: 'reference-data' },
      { table: 'energyPrices', reason: 'reference-data' },
      { table: 'seedRuns', reason: 'bookkeeping' },
      { table: 'jobFailureCursor', reason: 'bookkeeping' },
      { table: 'jobFailureWatch', reason: 'bookkeeping' },
      { table: 'photoAddressKeys', reason: 'bookkeeping' },
    ])
    expect(data.omittedFields.integrationConnections).toEqual(['accessToken'])
    expect(data.omittedFields.groups).toContain('inviteCode')
  })

  test('every Group the person is in, and only those', async () => {
    const t = testConvex()
    const { data, text } = await exported(t)
    expect(data.groups.map((g) => g.slug)).toEqual(['allotment', 'household'])
    expect(text).not.toContain('carol-club')
    expect(text).not.toContain('Carol pie')
  })

  test('a row from every included table in the household', async () => {
    const t = testConvex()
    const { data } = await exported(t)
    const household = groupOf(data, 'household')
    for (const [table, rows] of Object.entries(household)) {
      expect(rows.length, table).toBeGreaterThan(0)
    }
    expect(JSON.stringify(household.calendarFeeds)).not.toContain('secret-feed-token')
    // The page of tasks, five more, the repeating one (APP-303) and its
    // subtask (APP-304), which names its parent by the id the file gives it.
    expect(household.tasks).toHaveLength(PAGE_SIZE + 7)
    const bins = household.tasks.find((task) => task.title === 'Bins')
    const rinse = household.tasks.find((task) => task.title === 'Rinse the bins')
    expect(rinse?.parentTaskId).toBe(bins?.id)
    // Who completed it, by name.
    expect(household.taskCompletions).toEqual([
      expect.objectContaining({ completedBy: 'Bob', completedOn: '2026-11-19' }),
    ])
    expect(household.groups[0].kitLeadDays).toBe(11)
    expect(household.kitItems[0]).toMatchObject({
      name: 'Water',
      unit: 'l',
      targetMilli: 12_000,
    })
    expect(JSON.stringify(household.kitItems)).not.toContain('private-shortage-key')
    expect(household.kitBatches[0]).toMatchObject({
      itemId: household.kitItems[0].id,
      place: 'Hall',
      quantityMilli: 6_000,
      labelDay: '2027-01-01',
      dateKind: 'bestBefore',
    })
    expect(groupOf(data, 'allotment').kitBatches).toEqual([])
    expect(household.recipes.map((r) => r.title)).toEqual(['Stamppot'])
    // The Pantry folded into In stock (APP-314): both its rows and the
    // staples they became go out.
    expect(household.pantryEntries.map((r) => r.title)).toEqual(['Rice'])
    expect(household.groceryStaples).toEqual([
      expect.objectContaining({ name: 'Rice', createdBy: 'Bob', keptBy: ['Alice'] }),
    ])
    expect(groupOf(data, 'allotment').notes.map((n) => n.title)).toEqual([
      'Seeds',
    ])
  })

  test('the store of a grocery list, and its chosen products', async () => {
    const t = testConvex()
    const { data } = await exported(t)
    const household = groupOf(data, 'household')
    const errands = household.taskLists.find((list) => list.name === 'Errands')
    expect(errands?.retailer).toBe('albert-heijn')
    expect(household.groceryRetailerProducts).toEqual([
      expect.objectContaining({
        name: 'melk',
        productId: 1525,
        title: 'AH Halfvolle melk',
        updatedBy: 'Bob',
      }),
    ])
  })

  test('meal preferences, with people by name', async () => {
    const t = testConvex()
    const { data } = await exported(t)
    expect(groupOf(data, 'household').mealPreferences).toEqual([
      expect.objectContaining({
        memberDefaults: [{ userId: 'Bob', eatsByDefault: false }],
        allergens: ['peanuts'],
        weeklyBudgetCents: 8500,
        updatedBy: 'Alice',
      }),
    ])
  })

  test('a week plan proposal, with the wishes it was made with', async () => {
    const t = testConvex()
    const { data } = await exported(t)
    expect(groupOf(data, 'household').mealPlanDrafts).toMatchObject([
      { wishes: ['moreVeg'], wish: 'iets met pompoen' },
    ])
  })

  test('the person’s own records', async () => {
    const t = testConvex()
    const { data } = await exported(t)
    expect(data.account.users).toHaveLength(1)
    expect(data.account.users[0]).toMatchObject({
      name: 'Alice',
      email: 'alice@example.com',
      defaultGroupId: 'household',
    })
    expect(data.account.aiUsage).toHaveLength(1)
  })

  test('people as display names and photos as links', async () => {
    const t = testConvex()
    const { data } = await exported(t)
    const household = groupOf(data, 'household')
    const [recipe] = household.recipes
    expect(recipe.createdByUserId).toBe('Bob')
    // A recipe's photo is private to its Groups (APP-1039): no address.
    expect(recipe).not.toHaveProperty('imageId')
    expect(recipe).not.toHaveProperty('imageUrl')
    expect(data.omittedFields.recipes).toEqual(['imageId'])
    // A Group Alice is not in is dropped from the list, not named.
    expect(recipe.sharedGroupIds).toEqual([])
    expect(household.babyEvents[0].photoUrl).toEqual(
      expect.stringContaining('http'),
    )
    expect(household.groups[0].imageUrl).toEqual(
      expect.stringContaining('http'),
    )
    expect(household.groups[0].timeZone).toBe('Europe/Amsterdam')
    const [card] = household.loyaltyCards
    // The Group's arrangement travels with the card (APP-440).
    expect(card.order).toBe(0)
    expect(card).not.toHaveProperty('frontPhotoId')
    expect(card).not.toHaveProperty('backPhotoId')
    expect(card.frontPhotoUrl).toEqual(expect.stringContaining('http'))
    expect(card.backPhotoUrl).toEqual(expect.stringContaining('http'))
    // A receipt is private to the Group (APP-326): no file address leaves.
    expect(household.potExpenses[0]).not.toHaveProperty('receipt')
    expect(JSON.stringify(household.potExpenses)).not.toContain('http')
    const given = household.tasks.find((task) => task.title === 'Task 0')
    expect(given?.assigneeId).toBe('Bob')
    expect(given?.assignmentNotice).toEqual({ by: 'Alice', at: 0 })
    // Carol is no Member of the household, so she is nobody here.
    expect(household.calendarEvents[0].assigneeIds).toEqual(['Bob', null])
    expect(household.recurringCosts[0].split).toEqual([
      { userId: 'Alice', percent: 50 },
      { userId: 'Bob', percent: 50 },
    ])
  })
})

describe('what the file holds back', () => {
  test('another Member’s own records', async () => {
    const t = testConvex()
    const { text } = await exported(t)
    expect(text).not.toContain('2026-01-02')
  })

  test('another Member’s choices in a Group, but not that they are in it', async () => {
    const t = testConvex()
    const { data, text } = await exported(t)
    expect(text).not.toContain('bob-private-pin')
    const members = groupOf(data, 'household').memberships
    expect(members).toContainEqual({ userId: 'Bob', role: 'member' })
    expect(members).toContainEqual(
      expect.objectContaining({
        userId: 'Alice',
        pinnedModuleIds: ['alice-pin'],
        kitReminders: true,
      }),
    )
  })

  test('identifiers beyond a display name', async () => {
    const t = testConvex()
    const { text, bob } = await exported(t)
    expect(text).not.toContain('bob@example.com')
    expect(text).not.toContain('clerk_bob')
    expect(text).not.toContain('clerk_alice')
    expect(text).not.toContain(bob)
  })

  test('secrets', async () => {
    const t = testConvex()
    const { data, text } = await exported(t)
    expect(text).not.toContain('secret-oauth-token')
    expect(text).not.toContain('invite-household')
    expect(groupOf(data, 'household').integrationConnections[0]).toMatchObject({
      provider: 'todoist',
      accountLabel: 'Todoist',
      connectedBy: 'Bob',
    })
  })

  test('energy: the address, its contract, meters and readings, without secrets', async () => {
    const t = testConvex()
    const { data, text } = await exported(t)
    const household = groupOf(data, 'household')
    expect(household.energySites).toEqual([
      expect.objectContaining({ name: 'Thuis', createdByUserId: 'Bob' }),
    ])
    expect(household.energyContracts).toEqual([
      expect.objectContaining({ kind: 'dynamic', validFrom: '2026-01-01' }),
    ])
    expect(household.energyChannels).toHaveLength(2)
    expect(household.energyReadings).toEqual([
      expect.objectContaining({ value: 12345.6, enteredByUserId: 'Bob' }),
    ])
    expect(household.energyIntervals).toHaveLength(1)
    expect(household.energyAssets).toHaveLength(1)
    expect(household.energySources[0]).toMatchObject({
      kind: 'homeAssistant',
      label: 'Home Assistant',
      status: 'ok',
      connectedByUserId: 'Bob',
    })
    expect(household.energySources[0]).not.toHaveProperty('baseUrl')
    expect(household.energySources[0]).not.toHaveProperty('secret')
    expect(household.energyPriceFeeds[0]).not.toHaveProperty('secret')
    expect(data.omittedFields.energySources).toEqual(['baseUrl', 'secret'])
    expect(data.omittedFields.energyPriceFeeds).toEqual(['secret'])
    // A meter's home network address stays home (APP-498).
    expect(household.energyHomeWizardDevices[0]).not.toHaveProperty('lastIp')
    expect(data.omittedFields.energyHomeWizardDevices).toEqual(['lastIp'])
    expect(text).not.toContain('ha.example.com')
    expect(text).not.toContain(ENERGY_SECRETS.source)
    expect(text).not.toContain(ENERGY_SECRETS.feed)
    // Prices are reference data, the account's own included (`dataExport.ts`).
    expect(household).not.toHaveProperty('energyPrices')
  })

  test('reference data, bookkeeping and legacy columns', async () => {
    const t = testConvex()
    const { data, text } = await exported(t)
    expect(text).not.toContain('Gouda')
    expect(text).not.toContain('Kruidvat')
    const [wifi] = groupOf(data, 'household').notes
    expect(wifi).toMatchObject({ title: 'Wifi', body: 'hunter2' })
    expect(wifi).not.toHaveProperty('searchText')
    expect(data.omittedFields.notes).toEqual(['searchText'])
    expect(groupOf(data, 'household').babies[0]).not.toHaveProperty(
      'trackedTypes',
    )
  })
})

describe('Recently deleted (APP-346)', () => {
  test('a deleted note goes out, with when and by whom', async () => {
    const t = testConvex()
    const fixture = await household(t)
    const deletedAt = Date.UTC(2026, 9, 10)
    await t.run(async (ctx) => {
      const wifi = (await ctx.db.query('notes').collect()).find(
        (note) => note.title === 'Wifi',
      )
      if (!wifi) throw new Error('no Wifi note')
      await ctx.db.patch(wifi._id, { deletedAt, deletedBy: fixture.bob })
    })
    const data = (await exportAs(t, asAlice).run()) as GatherExport
    const [wifi] = groupOf(data, 'household').notes
    expect(wifi).toMatchObject({ title: 'Wifi', deletedAt })
    // A person, by name, as `createdBy` is: Bob made it and deleted it.
    expect(wifi.deletedBy).toBe(wifi.createdBy)
    expect(wifi.deletedBy).not.toBe(fixture.bob)
  })
})

describe('reading a page', () => {
  test('is refused for a Group the person is not in', async () => {
    const t = testConvex()
    await household(t)
    await expect(
      t.withIdentity(asAlice).query(api.dataExport.page, {
        table: 'recipes',
        groupSlug: 'carol-club',
        cursor: null,
      }),
    ).rejects.toThrow('Not a member of that group')
  })

  test('is refused for a table that is not exported, or in the wrong scope', async () => {
    const t = testConvex()
    await household(t)
    const as = t.withIdentity(asAlice)
    await expect(
      as.query(api.dataExport.page, { table: 'seedRuns', cursor: null }),
    ).rejects.toThrow('Not an exported table')
    await expect(
      as.query(api.dataExport.page, {
        table: 'aiUsage',
        groupSlug: 'household',
        cursor: null,
      }),
    ).rejects.toThrow('Not an exported table')
    await expect(
      as.query(api.dataExport.page, { table: 'recipes', cursor: null }),
    ).rejects.toThrow('Not an exported table')
  })

  test('stays bounded however much a Group holds', async () => {
    const t = testConvex()
    await household(t)
    const { run, pages } = exportAs(t, asAlice)
    await run()
    const manifest = await t
      .withIdentity(asAlice)
      .query(api.dataExport.manifest, {})
    if (!manifest) throw new Error('no manifest')
    const oneEach =
      manifest.account.length + manifest.groups.length * manifest.group.length
    // The household's tasks need more than one page per list.
    expect(pages()).toBeGreaterThan(oneEach)
  })

  // Chores holds PAGE_SIZE + 2 tasks, so page 1 ends inside it and page 2
  // finishes it; Errands holds the other three.
  test.each([
    ['the list it just finished', 2],
    ['the list it is in the middle of', 1],
  ])(
    'skips nothing when another Member deletes %s between pages',
    async (_, deleteAfter) => {
      const t = testConvex()
      await household(t)
      const as = t.withIdentity(asAlice)
      const titles: string[] = []
      let cursor: string | null = null
      for (let n = 1; ; n++) {
        const page: ExportPage = await as.query(api.dataExport.page, {
          table: 'tasks',
          groupSlug: 'household',
          cursor,
        })
        titles.push(...page.rows.map((row) => String(row.title)))
        if (n === deleteAfter) {
          await t.run(async (ctx) => {
            const chores = await ctx.db
              .query('taskLists')
              .filter((q) => q.eq(q.field('name'), 'Chores'))
              .unique()
            if (!chores) throw new Error('no Chores list')
            const tasks = await ctx.db
              .query('tasks')
              .withIndex('by_list', (q) => q.eq('listId', chores._id))
              .collect()
            for (const task of tasks) await ctx.db.delete(task._id)
            await ctx.db.delete(chores._id)
          })
        }
        if (page.isDone) break
        cursor = page.cursor
      }
      const errands = [2, 3, 4].map((i) => `Task ${PAGE_SIZE + i}`)
      expect(titles).toEqual(expect.arrayContaining(errands))
      expect(new Set(titles).size).toBe(titles.length)
    },
  )
})
