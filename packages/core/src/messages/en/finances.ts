import type {
  BuyingCostLine,
  CostCategory,
  CostFrequency,
  HoldingKind,
  LoanPartKind,
  NetWorthSource,
  PotCategory,
  PotHistoryKind,
  TransactionKind,
  TransferTaxBand,
} from '../../finance'

/**
 * Everything the Finances Module says.
 *
 * The closed sets below are `satisfies Record<Union, string>` against the seam
 * that defines them, so adding a cost category, a loan-part type or a
 * transaction kind without naming it here is a compile error rather than a row
 * that renders `undefined` (ADR-0011).
 *
 * Two words that are deliberately Dutch in both locales: the home-buying cost
 * lines are the names on a Dutch notary's invoice, and translating
 * *overdrachtsbelasting* into "transfer tax" on the screen a person is
 * comparing with that invoice would make it harder to read, not easier.
 */

/** Where a Net worth row's figure came from. */
export const sources = {
  manual: 'You entered this',
  house: 'From your house',
  mortgage: 'From this house’s mortgage',
  portfolio: 'From your holdings',
} satisfies Record<NetWorthSource, string>

export const categories = {
  housing: 'Housing',
  utilities: 'Utilities',
  insurance: 'Insurance',
  transport: 'Transport',
  health: 'Health',
  media: 'Media',
  other: 'Other',
} satisfies Record<CostCategory, string>

export const frequencies = {
  weekly: 'Every week',
  monthly: 'Every month',
  quarterly: 'Every quarter',
  halfYearly: 'Every six months',
  yearly: 'Every year',
} satisfies Record<CostFrequency, string>

export const loanPartKinds = {
  annuity: 'Annuity',
  linear: 'Linear',
  interestOnly: 'Interest-only',
} satisfies Record<LoanPartKind, string>

export const transferTaxBands = {
  starter: 'Starter',
  ownHome: 'Own home',
  other: 'Other',
} satisfies Record<TransferTaxBand, string>

export const buyingCostLines = {
  notary: 'Notaris',
  valuation: 'Taxatie',
  mortgageAdvice: 'Hypotheekadvies',
  structuralSurvey: 'Bouwkundige keuring',
  buyingAgent: 'Aankoopmakelaar',
} satisfies Record<BuyingCostLine, string>

export const holdingKinds = {
  stock: 'Share',
  etf: 'ETF',
} satisfies Record<HoldingKind, string>

export const transactionKinds = {
  buy: 'Buy',
  sell: 'Sale',
  dividend: 'Dividend',
  fee: 'Fee',
  adjustment: 'Manual adjustment',
} satisfies Record<TransactionKind, string>

export const finances = {
  sources,
  categories,
  frequencies,
  loanPartKinds,
  transferTaxBands,
  buyingCostLines,
  holdingKinds,
  transactionKinds,

  /** The line every result ends on. */
  disclaimer:
    'Estimates from figures you enter. Gather is not a financial adviser.',

  actions: {
    add: 'Add',
    save: 'Save',
    cancel: 'Cancel',
    delete: 'Delete',
    duplicate: 'Duplicate',
    rename: 'Rename',
    edit: 'Edit',
    done: 'Done',
    loading: 'Loading',
    refresh: 'Refresh',
    retry: 'Try again',
  },

  errors: {
    amount: 'Enter an amount.',
    name: 'Give it a name.',
    date: 'Pick a date.',
    positive: 'That has to be more than nothing.',
    percent: 'Enter a percentage between 0 and 100.',
    splitTotal: 'The shares have to add up to 100 %.',
    customTotal: 'The amounts have to add up to what was paid.',
    units: 'Enter how many units.',
    /** `{name}` is what is about to go. */
    confirmDelete: 'Delete {name}?',
    confirmDeleteBody: 'This is permanent, and there is no undo.',
  },

  index: {
    title: 'Finances',
    houses: 'Houses',
    money: 'Money',
    overviews: 'Overviews',
    addHouse: 'Add a house',
    /** `{monthly}` is the mortgage a month, `{parts}` how many loan parts. */
    houseSummary: '{monthly} a month · {parts}',
    houseNoMortgage: 'No mortgage calculation yet',
    /** `{count}` loan parts. */
    partCount: '{count} loan parts',
    onePart: '1 loan part',
    recurring: 'Recurring costs',
    savings: 'Savings goals',
    split: 'Shared costs',
    portfolio: 'Portfolio',
    portfolioEmpty: 'No holdings yet',
    netWorth: 'Net worth',
    emptyTitle: 'Nothing here yet',
    emptyBody:
      'Add the house you live in — or one you are only considering — and the mortgage, the buying costs and what it is worth hang off it.',
  },

  house: {
    /** The pushed screen's back title where the House has no name yet. */
    fallbackName: 'The house',
    newTitle: 'Add a house',
    newBody:
      'One field. Everything else — what it is worth, its mortgage, its buying costs — comes later.',
    nameLabel: 'What do you call it?',
    namePlaceholder: 'Kerkstraat 14',
    summaryCaption: 'Mortgage, all parts',
    /** `{parts}`, `{outstanding}`. */
    summarySub: '{parts} · {outstanding} outstanding',
    /** `{date}` the first fixed rate ends. */
    firstFixEnds: 'First fix ends {date}',
    calculations: 'Mortgage calculations',
    addCalculation: 'Add a calculation',
    theHouse: 'The house',
    value: 'What it is worth',
    valueUnset: 'Not said yet',
    /** `{date}` the value was entered as at. */
    valueSub: 'Your estimate · {date}',
    bought: 'Bought',
    boughtUnset: 'Not bought',
    buyingCosts: 'Home-buying costs',
    /** `{cash}` needed in cash. */
    buyingCostsSub: '{cash} cash needed',
    buyingCostsUnset: 'Not worked out yet',
    notice:
      'A house you entered yourself. Gather looks nothing up, and the value is whatever you last put in.',
    calculationNamePlaceholder: 'What we pay now',
    /** A duplicate is named after the one it came from. */
    copySuffix: '{name} (copy)',
  },

  mortgage: {
    parts: 'Loan parts',
    addPart: 'Add a loan part',
    noPartsBody:
      'A mortgage here is made of its parts. Add the first one and the totals follow.',
    together: 'All of it together',
    outstanding: 'Outstanding',
    interestToPay: 'Interest still to pay',
    lastPaidOff: 'Last part paid off',
    charges: 'Early-repayment charges',
    whenFixesEnd: 'When the fixes end',
    /** `{count}` steps, `{from}` and `{to}` the first and last year. */
    stepsSummary: '{count} steps, {from} to {to}',
    oneStep: 'Nothing changes',
    oneStepSub: 'No fix ends while this mortgage runs',
    /** `{parts}` and `{outstanding}`. */
    barSub: '{parts} · {outstanding} outstanding',
    notice:
      'Each part is priced on its own and the totals are their sum. Rates after a fix ends are the ones you entered, not a forecast.',
    duplicateNotice:
      'Duplicating keeps this calculation as it is and gives you a copy to change.',
  },

  loanPart: {
    /** `{index}` is the part's place in the calculation, from 1. */
    title: 'Part {index}',
    kind: 'How it is repaid',
    amount: 'Amount',
    interest: 'Interest',
    fixedUntil: 'Fixed until',
    fixedUntilUnset: 'Variable',
    remainingTerm: 'Remaining term',
    /** `{years}` whole years. */
    years: '{years} years',
    /** `{months}` whole months. */
    months: '{months} months',
    whenFixEnds: 'When this fix ends',
    ifRateBecomes: 'If the rate becomes',
    addRate: 'Add a rate',
    /** `{date}` the fix ends. */
    fromDate: 'This part, from {date}',
    repayments: 'Extra repayments',
    addRepayment: 'Add a repayment',
    repaymentOnce: 'Once',
    repaymentMonthly: 'Every month',
    /** `{amount}` paid once in `{date}`. */
    onceSummary: '{amount} once',
    /** `{amount}` paid every month from `{date}`. */
    monthlySummary: '{amount} every month',
    /** `{date}` it starts. */
    fromMonth: 'from {date}',
    charge: 'Early-repayment charge',
    chargeUnset: 'Not entered',
    /** `{free}` % free a year, then `{rate}` %. */
    chargeSummary: '{free} % free a year, then {rate} %',
    freeAnnual: 'Free each year',
    chargeRate: 'Charged on the rest',
    /** `{amount}` a month for this part. */
    barThisPart: 'this part',
    /** `{amount}` for the whole calculation. */
    barAll: '{amount} for the whole mortgage',
    notice:
      'A repayment belongs to the part it is paid off, because that is the part whose interest it saves.',
  },

  timeline: {
    title: 'When the fixes end',
    eachStep: 'Each step',
    today: 'Today',
    todaySub: 'Every part on its current rate',
    /** `{index}` is the part number, `{rate}` the Member's own figure. */
    refix: 'Part {index} refixes at {rate} % — your figure',
    /** `{index}` is the part number. */
    paidOff: 'Part {index} is paid off',
    /** `{index}` is the part number. */
    repayment: 'A repayment on part {index} starts',
    /** `{month}` is when, `{amount}` what it costs then. */
    steepest: 'The steepest month is {month}, at {amount}.',
    /** `{amount}` more than today. */
    steepestDelta: '{amount} more than today.',
    steepestTail: 'Change a rate on any part and this list moves with it.',
    notice:
      'Every rate after a fix ends is one you entered on that part. Gather has no view on what rates will do.',
  },

  buyingCosts: {
    title: 'Home-buying costs',
    purchase: 'The purchase',
    price: 'Asking price',
    ownMoney: 'Your own money',
    mortgage: 'Mortgage',
    rateAndTerm: 'Interest · term',
    transferTax: 'Transfer tax',
    transferTaxLine: 'Overdrachtsbelasting',
    yourCosts: 'Costs you pay yourself',
    nhg: 'NHG',
    nhgOff: 'Off',
    shortBy: 'Short by',
    spareBy: 'Left over',
    /** `{own}` covers `{needed}`. */
    shortBody:
      'Your own money covers {own} of the {needed} needed. This is arithmetic, not an assessment of what you can afford.',
    /** `{amount}` cash needed. */
    barCash: 'cash needed',
    /** `{amount}` a month, `{term}` the term. */
    barMonthly: '{amount} a month · annuity · {term}',
    notice:
      'Every fee above is a figure you entered. Check them with your notary and lender.',
    emptyBody:
      'What a purchase needs in cash, on top of the price. Netherlands only, and every fee is one you enter.',
    start: 'Work out the costs',
  },

  recurringCosts: {
    title: 'Recurring costs',
    household: 'The household',
    yourShare: 'Your share',
    perMonth: 'Per month',
    perYear: 'Per year',
    aMonth: 'a month',
    aYear: 'a year',
    /** `{percent}` of the household total, on average. */
    shareAverage: '{percent} % on average',
    addCost: 'Add a cost',
    emptyTitle: 'No recurring costs yet',
    emptyBody:
      'Add what the household pays every month or every year, and Gather totals it — nothing else. No due dates, no payments, no reminders.',
    notice:
      'Totals from what you entered. Gather does not track payments or due dates, and a share is a ratio rather than a debt.',
    cost: {
      theCost: 'The cost',
      amount: 'Amount',
      howOften: 'How often',
      category: 'Category',
      note: 'Note',
      noteUnset: 'Nothing written down',
      notePlaceholder: 'Renews in March',
      whoPays: 'Who pays what',
      changeSplit: 'Change the split',
      splitUnset: 'Not divided',
      namePlaceholder: 'Car insurance',
      notice:
        'A share is how you divide this cost between you. Nothing accrues and nothing is settled — that is what Shared costs is for.',
      comparisonSoon: 'Comparing what this could cost elsewhere comes later.',
      // Booked into a pot (APP-327).
      inAPot: 'In a pot',
      pot: 'Pot',
      paidBy: 'Paid by',
      noPot: 'None',
      choosePot: 'Book into a pot',
      choosePayer: 'Who pays it',
      noPots: 'There is no open pot yet. Start one under Shared costs.',
      /** `{amount}` lands in `{pot}`; `{next}` is a day such as "1 Dec". */
      potFoot:
        'On the 1st of every month it falls due, an automatic expense of {amount} lands in {pot}, split as above. Next: {next}. Unlinking stops new expenses; earlier ones stay.',
      potFootUnlinked:
        'Book it into a pot, and Gather adds it there on the 1st of every month it falls due, split as above.',
      needsSplit: 'Give the cost a split first: the pot divides it the same way.',
      /** `{names}` are the Members of the split who are not in `{pot}`. */
      notInPot: 'Not in {pot} yet: {names}. Add them to book it there.',
      unlink: 'Unlink from {pot}',
    },
  },

  savings: {
    title: 'Savings goals',
    addGoal: 'Add a goal',
    emptyTitle: 'No savings goals yet',
    emptyBody:
      'Set a target and a date, enter what you have put aside, and Gather says what a month has to be.',
    namePlaceholder: 'New kitchen',
    target: 'Target',
    targetDate: 'By when',
    /** `{saved}` of `{target}` by `{date}`. */
    ofTargetBy: 'of {target} by {date}',
    /** `{percent}` saved. */
    percentSaved: '{percent} % saved',
    /** `{amount}` still to go. */
    toGo: '{amount} to go',
    reached: 'Reached',
    whatItTakes: 'What it takes',
    /** `{date}` is the target date. */
    toMake: 'To make {date}',
    /** `{count}` months from today. */
    monthsFromToday: '{count} months from today',
    thisMonthAlready: 'The date has arrived',
    /** `{amount}` per month. */
    perMonth: '{amount} / mo',
    /** `{amount}` a month is the current pace. */
    atPace: 'At {amount} a month',
    yourPace: 'Your current pace',
    noPace: 'Say what you put aside',
    progress: 'Progress',
    savedSoFar: 'Saved so far',
    puttingAside: 'Putting aside',
    puttingAsideSub: 'What you plan each month',
    /** `{date}` and `{name}` of whoever last updated it. */
    updatedBy: 'Updated {date} by {name}',
    behind: 'Behind the target date',
    notice:
      'You enter what you have saved. Gather does not read it from an account.',
  },


  /** Expense pots (APP-324). Copy from designs/shared-costs/shared-costs_final.md. */
  pots: {
    title: 'Shared costs',
    newPot: 'New pot',
    open: 'Open',
    closed: 'Closed',
    quickMaths: 'Quick maths',
    listFoot: 'On the right: what you are still owed (+) or owe (−).',
    people: { one: '{count} person', other: '{count} people' },
    expenses: { one: '{count} expense', other: '{count} expenses' },
    notIn: 'You are not in it',
    splitOnce: 'Split once',
    splitOnceSub: 'Maths without a pot. Save it and it becomes a closed pot.',
    emptyTitle: 'No pots yet',
    emptyBody:
      'Start a pot for a trip or for the household, and Gather keeps a running balance for everyone in it.',
    loading: 'Loading pots',
    missing: 'This pot is not in this group.',
    potName: 'Name',
    potNamePlaceholder: 'Weekend away',
    who: 'Who is in it',
    you: 'you',
    guest: 'guest',
    addGuest: 'Add a guest',
    guestName: 'Guest’s name',
    guestHint:
      'A guest is someone outside the group, such as a friend on a trip. They have no account; a Member adds expenses for them.',
    create: 'Create pot',
    youOwe: 'You still owe',
    youAreOwed: 'You are owed',
    square: 'You are square',
    notInPot: 'You are not in this pot',
    /** `{total}` of every expense and how many there are. */
    heroSub: 'Total {total} · {expenses}',
    balances: 'Balance per person',
    balanceFoot:
      'Balance = paid minus share. Everyone in the pot sees this live.',
    expensesHead: 'Expenses',
    noExpenses: 'No expenses yet.',
    addExpense: 'Add expense',
    history: 'History',
    more: 'More',
    addPerson: 'Add someone',
    addMember: 'Add {name}',
    deletePot: 'Delete pot',
    deletePotBody:
      'Every expense and its history go with it. There is no undo.',
    /** `{name}` paid, then how it was split. */
    paidBySub: '{name} paid · {how}',
    /** A recurring cost's post (APP-327): `{name}` and the month it is for. */
    automaticTitle: '{name} · {month}',
    automatic: 'Automatic',
    automaticFoot:
      'Automatic = posted from a standing cost on the 1st. You can edit it here; the standing cost stays as it is.',
    equallyOver: 'equally over {count}',
    byShares: 'by shares {ratio}',
    exactAmounts: 'exact amounts',
    expense: 'Expense',
    newExpense: 'New expense',
    amount: 'Amount',
    description: 'Description',
    descriptionPlaceholder: 'Groceries',
    date: 'Date',
    paidBy: 'Paid by',
    category: 'Category',
    split: 'Split',
    modes: { equal: 'Equally', shares: 'By shares', exact: 'Amounts' },
    include: 'Include {name}',
    fewerShares: 'Fewer shares for {name}',
    moreShares: 'More shares for {name}',
    amountFor: 'Amount for {name}',
    /** `{amount}` over `{count}` shares. */
    addsUp:
      'Adds up: {amount} split over {count} shares. Rounding cents go to the payer.',
    addsUpExact: 'Adds up: {amount} split exactly.',
    notYet: '{amount} still to split. You can save once it adds up.',
    tooMuch: '{amount} too much. You can save once it adds up.',
    chooseSomeone: 'Choose who shares this expense.',
    deleteExpense: 'Delete expense',
    deleteExpenseBody: 'The balances are worked out again without it.',
    /** A photo of the receipt on an expense, read by AI (APP-326). */
    receipt: {
      heading: 'Receipt',
      take: 'Take photo',
      choose: 'Choose photo',
      replace: 'Replace',
      remove: 'Remove',
      uploading: 'Uploading…',
      denied: 'Gather needs access to your camera or photos to add a receipt.',
      failed: 'Could not add that photo',
      alt: 'Photo of the receipt',
      read: 'Read receipt',
      reading: 'Reading…',
      sheetTitle: 'This is on the receipt',
      sheetSub: 'Pick what to use. You can still change everything afterwards.',
      amount: 'Amount',
      date: 'Date',
      shop: 'Shop, as description',
      use: 'Use {what}',
      /** `{left}` AI requests left today. */
      note: 'Read with AI: counts as 1 AI request today ({left} left). Check the amount before you save.',
      fillMyself: 'Fill in myself',
      useThese: 'Use these',
      unreadable: 'Could not read the receipt. Fill it in yourself.',
      limit: 'You have used today’s {limit} AI requests. Fill it in yourself, or read it tomorrow.',
      waiting: 'Waiting for the photo…',
      /** The category the receipt suggests (APP-1254). */
      category: 'Category',
      change: 'Change',
      changeCategory: 'Change the category',
    },
    historyEmpty: 'Nothing has happened in this pot yet.',
    /** `{by}` is who did it, `{what}` the expense, person or pot it was about. */
    lines: {
      potCreated: '{by} created the pot',
      expenseAdded: '{by} added {what}',
      expenseChanged: '{by} changed {what}',
      expenseDeleted: '{by} deleted {what}',
      participantAdded: '{by} added {what} to the pot',
      settled: '{by} marked {what} as paid',
      settlementUndone: '{by} undid {what}',
      closed: '{by} closed the pot',
      reopened: '{by} reopened the pot',
    } satisfies Record<PotHistoryKind, string>,
    settleUp: 'Settle up',
    leftToSettle: 'Left to settle',
    transfersSub: {
      one: '{count} transfer and everyone is at zero',
      other: '{count} transfers and everyone is at zero',
    },
    howToZero: 'How to get to zero',
    settleFoot:
      'As few transfers as possible. ‘Mark paid’ saves a settlement; you can undo it.',
    nothingToSettle: 'Nobody owes anything.',
    pay: 'Pay',
    markPaid: 'Mark paid',
    /** Spoken for a transfer row's buttons: "Pay Anne", "Mark Bram to Anne paid". */
    paySpoken: 'Pay {name} {amount}',
    markPaidSpoken: 'Mark {from} to {to} {amount} paid',
    hasLink: '{name} has a payment link',
    noLinkYet: '{name} has no payment link yet',
    settledHead: 'Settled',
    /** `{when}` is the date and time it was recorded. */
    settledByYou: '{when} · by you',
    settledBy: '{when} · by {name}',
    /** Who recorded a settlement, once their account is gone. */
    formerMember: 'a former member',
    undo: 'Undo',
    undoSpoken: 'Undo {from} to {to} {amount}',
    settledToast: '{from} → {to} {amount} settled',
    paymentLinks: 'Payment links',
    noLink: 'No link',
    addLink: 'Add',
    linksFoot: 'Pay opens the link in your bank app. Gather pays nothing itself.',
    linkFor: 'Payment link for {name}',
    linkSub:
      'Paste a Tikkie or payment-request link. Whoever owes {name} sees a Pay button.',
    link: 'Link',
    linkPlaceholder: 'https://tikkie.me/pay/…',
    linkEverywhere: 'Also in other pots',
    linkNote:
      'https links only. Off: the link only applies in {pot}. On: also in your other pots in this group.',
    linkNoteOther: 'https links only. The link applies in {pot} only.',
    linkInvalid: 'That is not an https link.',
    removeLink: 'Remove link',
    openLinkFailed: 'The link could not be opened.',
    allSquare: 'Everyone is at zero',
    settlementsSub: {
      one: '{count} settlement · last {when}',
      other: '{count} settlements · last {when}',
    },
    closePot: 'Close pot',
    closeFoot: 'A closed pot moves to Closed and can always be reopened.',
    closedNotice: 'This pot is closed. Reopen it to change it.',
    reopenPot: 'Reopen pot',
    /** "Where it went" (APP-1254): spend per category and per month. */
    where: {
      title: 'Where it went',
      byCategory: 'By category',
      byMonth: 'By month',
      allMonths: 'Show all {count} months',
      fewerMonths: 'Show fewer months',
      foot: 'Expenses only. Settlements do not count.',
    },
    /** The web's own words (APP-1254). */
    web: {
      openPots: { one: '{count} open pot', other: '{count} open pots' },
      noOpenPots: 'No open pots',
      newPotError: 'The pot was not created. Try again.',
      saveError: 'Not saved. Try again.',
      closeEditor: 'Close',
      discardTitle: 'Discard changes?',
      discardBody: 'What you changed in this expense has not been saved.',
      discard: 'Discard',
      keepEditing: 'Keep editing',
      /** `{name}` is the expense's description. */
      deleteExpenseTitle: 'Delete ‘{name}’?',
      /** `{name}` is the pot's name. */
      deletePotTitle: 'Delete ‘{name}’?',
      closeBlocked: 'Settle up first: not everyone is at zero.',
      missingTitle: 'Not found',
      expenseMissing: 'This expense is not in this pot.',
      backToPots: 'Back to Shared costs',
      settledError: 'This has already been settled.',
      closed: 'Closed',
      noReceipt: 'No receipt',
      addReceipt: 'Add receipt',
      receiptSaved: 'A receipt is saved with this expense. Open the expense on your phone to see it.',
    },
    historyFoot:
      'A guest has no account: a Member adds on their behalf, and the line names who.',
    categories: {
      food: 'Food and drink',
      groceries: 'Groceries',
      transport: 'Transport',
      stay: 'Stay',
      outings: 'Outings',
      other: 'Other',
    } satisfies Record<PotCategory, string>,
  },
  split: {
    title: 'Shared costs',
    what: 'What was it for',
    whatPlaceholder: 'Ski trip',
    whoPaid: 'Who paid',
    addPayment: 'Add a payment',
    paymentFor: 'What for',
    splitBetween: 'Split between',
    equally: 'Equally',
    custom: 'Custom',
    toSettle: 'To settle up',
    /** `{from}` pays `{to}`. */
    pays: '{from} pays {to}',
    settled: 'Nothing to settle',
    /** `{amount}` each. */
    barEach: 'each',
    /** `{total}` across `{count}` people. */
    barSub: '{total} across {count} people',
    saveThis: 'Save this',
    saveName: 'What to call it',
    emptyTitle: 'Nothing to divide yet',
    emptyBody:
      'Add what each of you paid for one thing, and Gather says who owes whom. Save it and it becomes a closed pot under Shared costs.',
    /** The phone's save sheet: a kept split is a closed pot (APP-328). */
    keptAsPot:
      'It is kept as a closed pot under Shared costs, with these figures as they are.',
    notice:
      'Maths without a pot. Save it and it becomes a closed pot under Shared costs, with these figures.',
    /** The web's own words (APP-329). */
    web: {
      newSplit: 'New split',
      summary: 'Calculator',
      summaryScope: 'saved as a closed pot',
      /** `{total}` across one person. */
      barSubOne: '{total} across 1 person',
      payer: 'Who paid',
      /** The amount box of one person, in a custom split. */
      amountOf: 'Amount for {name}',
      removePayment: 'Remove {amount} from {name}',
      eachPays: 'Each person’s part',
      loading: 'Loading shared costs',
      loadErrorTitle: 'Shared costs could not be loaded',
      loadErrorBody: 'Check your connection and try again.',
      saveError: 'The split was not saved. Try again.',
      replaceTitle: 'Replace what you have filled in?',
      replaceBody: 'The calculation on this page has not been saved.',
      replace: 'Replace',
    },
  },

  portfolio: {
    title: 'Portfolio',
    /** `{currency}` is the Group's home currency. */
    totalValue: 'Total value · {currency}',
    sinceYouBought: 'since you bought',
    /** `{count}` holdings. */
    holdingCount: '{count} holdings',
    oneHolding: '1 holding',
    addHolding: 'Add a holding',
    emptyTitle: 'No holdings yet',
    emptyBody:
      'Add a stock or ETF and Gather shows what it is worth, with the time its price came from.',
    informational: 'Informational',
    realized: 'Realised gains',
    dividends: 'Dividends received',
    fees: 'Fees paid',
    /** `{time}` the price was taken. */
    pricesAt: 'Prices {time}',
    stale: 'Could not refresh just now. Pull down to try again.',
    staleBadge: 'stale',
    notice:
      'Average cost, for information only — not tax figures, not advice. Pull down to refresh prices.',
    /** `{units}` held at `{price}`. */
    unitsAt: '{units} units · {price}',
    holding: {
      listedOnly: 'Listed stocks and ETFs only',
      symbol: 'Ticker',
      name: 'What it is called',
      exchange: 'Exchange',
      unitsHeld: 'Units held',
      averageCost: 'Average cost',
      /** `{amount}` invested. */
      onInvested: 'on {amount} invested',
      /** `{date}` the opening position is as at. */
      since: 'Since {date}',
      openingPosition: 'Opening position',
      openingBody:
        'Whichever you pick, this becomes an opening position you can add buys, sales, dividends and fees to afterwards.',
      units: 'Units',
      averagePrice: 'Average price',
      asAt: 'As at',
      price: 'Price',
      pricePerUnit: 'Price per unit',
      perUnit: 'Per unit',
      fee: 'Fee',
      addTransaction: 'Add a transaction',
      recordAdjustment: 'Record an adjustment',
      adjustmentBody:
        'A split, a merger or an ETF change. Say what you hold now and what it cost on average; Gather changes nothing on its own.',
      adjustmentNote: 'What happened',
      /** The manual price, until quotes arrive. */
      lastPrice: 'Last known price',
      lastPriceHint: 'The price you last entered, and when you entered it.',
      notice:
        'Splits, mergers and ETF changes are yours to enter. Gather never rewrites a holding on its own.',
    },
  },

  netWorth: {
    title: 'Net worth',
    today: 'Today',
    /** `{amount}` and `{date}` of the last snapshot. */
    sinceSnapshot: '{amount} more than your last snapshot on {date}',
    /** `{amount}` and `{date}`. */
    downSinceSnapshot: '{amount} less than your last snapshot on {date}',
    noSnapshot: 'No snapshot taken yet',
    assets: 'Assets',
    liabilities: 'Liabilities',
    addAsset: 'Add an asset',
    addLiability: 'Add a liability',
    takeSnapshot: 'Take a snapshot',
    snapshots: 'Snapshots',
    /** `{name}` of whoever took it. */
    takenBy: 'Taken by {name}',
    label: 'What is it',
    amount: 'How much',
    emptyTitle: 'Nothing added yet',
    emptyBody:
      'Enter what the household owns and owes. Your house and your holdings arrive on their own.',
    snapshotBody:
      'A snapshot freezes today’s figures, including the moment the prices came from. It is never edited afterwards.',
    notice:
      'The calculated rows come from your house and your holdings rather than from anything you typed. A snapshot freezes all of it and is never edited afterwards.',
  },
}
