/**
 * The Recipes module's own words.
 *
 * A recipe's title, its ingredients, its steps and its tags are content — the
 * person who typed them chose those words, and nothing here translates them.
 * What is here is the frame around them.
 */
export const recipes = {
  list: {
    /** The summary under the recipe index's large title. */
    count: { one: '{count} recipe', other: '{count} recipes' },
    countOf: { one: '{shown} of {count} recipe', other: '{shown} of {count} recipes' },
    subtitle: 'Keep and rate the dishes this group cooks.',
    add: 'Add recipe',
    emptyTitle: 'No recipes yet',
    emptyBody: 'Add the first recipe to make this module useful for the group.',
    emptyAction: 'Add your first recipe',

    /**
     * The collection's search, on the phone and the web. It filters what it
     * already has rather than asking the server again, so "nothing found" is
     * about the words somebody typed and never about the connection.
     */
    search: 'Search recipes',
    clearSearch: 'Clear search',
    noResultsTitle: 'Nothing found',
    noResultsBody: 'No recipe here matches "{query}".',
    /**
     * The list's row of tag chips, on the phone (APP-1258) and the web
     * (APP-1830). More than one may be on: the list keeps the recipes that
     * carry every chosen tag. `tagFilter` names the web's chip group.
     */
    tagFilter: 'Filter by tag',
    allTags: 'All tags',
    /** A search that finds nothing among the recipes with the chosen tags. */
    noResultsTaggedBody: {
      one: 'No recipe tagged "{tag}" matches "{query}".',
      other: 'No recipe with all these tags matches "{query}".',
    },
    clearFilters: 'Clear filters',
    clearTags: 'Clear',
    noResultsAllTags: 'No recipe has all these tags.',
    /** A recipe's cooking time, from `prepMinutes` (`formatRecipeTime`). */
    time: {
      minutes: '{minutes} min',
      hours: '{hours} h',
      hoursMinutes: '{hours} h {minutes} min',
    },
    /** The badge on a row that lives in another Group and was shared into this one. */
    livesIn: 'From {group}',
    /** The accessible name of a row; `{title}` is the recipe's own words. */
    openRecipe: 'Open {title}',
  },

  viewMode: {
    label: 'Recipe view',
    grid: 'Grid view',
    banner: 'Banner view',
    compact: 'Compact view',
  },

  rating: {
    label: 'Rating',
    stars: { one: '{count} star', other: '{count} stars' },
  },

  /**
   * Split around the Group's name, which is rendered in bold between the two
   * halves.
   */
  destination: {
    prefix: 'Adding to',
    suffix: '.',
  },

  form: {
    title: 'Title',
    description: 'Description',
    ingredients: 'Ingredients',
    steps: 'Steps',
    tags: 'Tags',
    onePerLine: 'One per line',
    commaSeparated: 'comma, separated',
    nutritionLegend: 'Nutrition (per serving)',
    servings: 'Servings',
    servingsPlaceholder: '4',
    estimate: 'Estimate with AI',
    estimating: 'Estimating…',
    estimateFailed: 'Could not estimate nutrition',
    aiLimitReached:
      'You’ve used today’s AI calls. Try again tomorrow, or enter it yourself.',
    save: 'Save recipe',
    saving: 'Saving…',
    saveFailed: 'Could not save recipe',

    /**
     * Why a title is missing rather than what to do about it. The form holds
     * the key and resolves it at render, so a validator never carries an
     * English sentence around with it (ADR-0011).
     */
    titleRequired: 'A recipe needs a title.',

    /**
     * The phone's destination notice. The web splits its own around a bolded
     * Group name because it can style the halves; one sentence with the name
     * in it does the same job in a place with no fallback Group to explain
     * — the Group on a phone is ambient and always chosen (ADR-0015).
     */
    destination: 'Saving to {group}.',

    /**
     * The photo row. Only the phone draws these — the web's recipe form has
     * no photo control at all — and they live here for the reason the Baby
     * log's do: a Module's words are the Module's, whichever client renders
     * them (ADR-0017).
     */
    photo: 'Photo',
    takePhoto: 'Take a photo',
    choosePhoto: 'Choose a photo',
    replacePhoto: 'Replace photo',
    removePhoto: 'Remove photo',
    photoOf: 'Photo of {title}',
    photoUploading: 'Adding photo…',
    photoDenied:
      'Gather has not been given access to that. You can still save without a photo.',
    photoFailed: 'That photo could not be added.',
  },

  create: {
    title: 'New recipe',
    importLabel: 'Import from URL',
    importPlaceholder: 'https://example.com/some-recipe',
    import: 'Import',
    importing: 'Importing…',
    imported: 'Imported — review the details below, then save.',
    importFailed: 'Could not import that recipe',

    /**
     * The sheet behind the collection's add control. Importing is the phone's
     * reason to exist here, so it is first and the Add tab offers only it;
     * writing one out by hand is reachable from this sheet and advertised
     * nowhere.
     */
    chooseTitle: 'Add a recipe',
    chooseImport: 'Import from a link',
    chooseImportBody: 'Paste a link and the details are filled in for you.',
    chooseBlank: 'Write it yourself',
    chooseBlankBody: 'A blank recipe to type out.',
    /** The address bar on the import screen. */
    linkLabel: 'Recipe link',
    review: 'Review what came back, then save.',
  },

  edit: {
    title: 'Edit recipe',
  },

  detail: {
    notFound: 'Recipe not found.',
    deleteTitle: 'Delete recipe?',
    deleteBody: 'Delete "{title}"? This cannot be undone.',
    deleteFailed: 'Could not delete recipe',
    addedBy: 'Added by {name}',
    /** After the Module's name in a record's eyebrow: "Recipes · added by Sanne". */
    byLine: 'added by {name}',
    /** The facts strip's unit words, under each number. */
    facts: {
      minutes: { one: 'minute', other: 'minutes' },
      servings: { one: 'serving', other: 'servings' },
      ingredients: { one: 'ingredient', other: 'ingredients' },
      steps: { one: 'step', other: 'steps' },
    },
    /** The web recipe page's facts row, beside the time. */
    servingCount: { one: '{count} serving', other: '{count} servings' },
    /** The summary under a recipe without a photo. */
    ingredientCount: { one: '{count} ingredient', other: '{count} ingredients' },
    madeByAi: 'Made up by Gather (AI). Check for allergies yourself.',
    staleNutrition:
      'Ingredients changed since nutrition was calculated — re-estimate?',
    reEstimate: 'Re-estimate with AI',
    editManually: 'Edit manually',
    perServing: 'per serving',
    perServingOf: 'per serving · {count} servings',
    nutrition: 'Nutrition',
    /** The calories beside a folded Nutrition panel. */
    caloriesPerServing: '{kcal} kcal per serving',
    /** The end of the recipe page: its description, who added it, its source. */
    about: 'About this recipe',
    /** The web's `⋯` menu on a recipe page. */
    moreActions: 'More actions',
    moveOrShare: 'Move or share…',
    moveOrShareTitle: 'Move or share',

    /**
     * Phone-only. The web puts Edit and Delete in a row of buttons and the
     * Group in the URL; here the stars are the control, the menu holds the
     * verbs, and a recipe you may only read has to say why.
     */
    rate: 'Rate {title}',
    rateFailed: 'That rating could not be saved.',
    readOnly: 'Lives in {group}, so it is read-only here.',
    openSource: 'Open the original',
  },

  /**
   * Cooking from the recipe page (APP-1257): servings or a multiplier,
   * check-offs and step timers, all kept on this device.
   */
  cook: {
    servings: { one: '{count} serving', other: '{count} servings' },
    servingsLabel: 'Servings',
    fewer: 'Fewer servings',
    more: 'More servings',
    /** The multiplier's group, for a recipe that does not say how many it serves. */
    amount: 'Amount',
    half: 'Half the recipe',
    asWritten: 'As written',
    double: 'Double the recipe',
    writtenFor: 'Recipe serves {count}.',
    reset: 'Reset',
    /** A step row's accessible name. */
    step: 'Step {step}. {text}',
    startTimer: 'Start timer for {duration}',
    stopTimer: 'Stop timer step {step}',
    timers: 'Timers',
    timerStep: 'Step {step}',
    timerDone: 'Step {step} is done',
    /** On a step's chip once its timer has run out. */
    chipDone: 'Done',
    ok: 'OK',
    /** The local notification when a timer ends while Gather is away. */
    notificationTitle: 'Timer done',
    notificationBody: 'Step {step} of {title}',
    /** Phone-only: iOS refused notifications. */
    notificationsOff:
      'Notifications are off. Keep Gather open to see the timer end.',
    /** Web: in the timer dock, before the browser's own question, once. */
    alertsAsk: 'Get a notification when a timer ends in another tab?',
    alertsOn: 'Turn on',
    alertsNotNow: 'Not now',
    /** Web: notifications refused or declined; the tab title still says so. */
    alertsOff:
      'Notifications are off. This tab’s title shows when a timer ends.',
    /** Web: the tab title while a finished timer waits in a background tab. */
    tabTitleDone: '⏰ Step {step} is done',
  },

  sharing: {
    livesIn: 'Lives in',
    unknownGroup: 'a group you are in',
    notShared: 'Not shared with any other group.',
    sharedWith: 'Shared with {group}',
    unshare: 'Unshare',
    onlyOneGroup:
      'You are only in one group, so there is nowhere to move or share this to yet.',
    moveTo: 'Move to',
    move: 'Move',
    shareWith: 'Share with',
    share: 'Share',
    chooseGroup: 'Choose a group…',
  },
}
