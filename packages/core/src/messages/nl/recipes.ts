import type { recipes as enRecipes } from '../en/recipes'

export const recipes = {
  list: {
    count: { one: '{count} recept', other: '{count} recepten' },
    countOf: { one: '{shown} van {count} recept', other: '{shown} van {count} recepten' },
    subtitle: 'Bewaar en beoordeel de gerechten die deze Groep kookt.',
    add: 'Recept toevoegen',
    emptyTitle: 'Nog geen recepten',
    emptyBody:
      'Voeg het eerste recept toe om deze module bruikbaar te maken voor de Groep.',
    emptyAction: 'Voeg je eerste recept toe',

    search: 'Recepten zoeken',
    clearSearch: 'Zoekopdracht wissen',
    noResultsTitle: 'Niets gevonden',
    noResultsBody: 'Geen recept hier komt overeen met "{query}".',
    tagFilter: 'Filteren op label',
    allTags: 'Alle labels',
    noResultsTaggedBody: {
      one: 'Geen recept met het label "{tag}" komt overeen met "{query}".',
      other: 'Geen recept met al deze labels komt overeen met "{query}".',
    },
    clearFilters: 'Filters wissen',
    clearTags: 'Wis',
    noResultsAllTags: 'Geen recept heeft al deze labels.',
    time: {
      minutes: '{minutes} min',
      hours: '{hours} u',
      hoursMinutes: '{hours} u {minutes} min',
    },
    livesIn: 'Van {group}',
    openRecipe: '{title} openen',
  },

  viewMode: {
    label: 'Weergave',
    grid: 'Rasterweergave',
    banner: 'Bannerweergave',
    compact: 'Compacte weergave',
  },

  rating: {
    label: 'Beoordeling',
    stars: { one: '{count} ster', other: '{count} sterren' },
  },

  destination: {
    prefix: 'Wordt toegevoegd aan',
    suffix: '.',
  },

  form: {
    title: 'Titel',
    description: 'Omschrijving',
    ingredients: 'Ingrediënten',
    steps: 'Stappen',
    tags: 'Labels',
    onePerLine: 'Eén per regel',
    commaSeparated: 'komma, gescheiden',
    nutritionLegend: 'Voedingswaarde (per portie)',
    servings: 'Porties',
    servingsPlaceholder: '4',
    estimate: 'Schatten met AI',
    estimating: 'Schatten…',
    estimateFailed: 'Kon de voedingswaarde niet schatten',
    aiLimitReached:
      'Je AI-aanvragen voor vandaag zijn op. Probeer het morgen opnieuw, of vul het zelf in.',
    save: 'Recept opslaan',
    saving: 'Opslaan…',
    saveFailed: 'Kon het recept niet opslaan',

    titleRequired: 'Een recept heeft een titel nodig.',

    destination: 'Wordt opgeslagen in {group}.',

    photo: 'Foto',
    takePhoto: 'Foto maken',
    choosePhoto: 'Foto kiezen',
    replacePhoto: 'Foto vervangen',
    removePhoto: 'Foto verwijderen',
    photoOf: 'Foto van {title}',
    photoUploading: 'Foto toevoegen…',
    photoDenied:
      'Gather heeft daar geen toegang toe gekregen. Je kunt nog steeds opslaan zonder foto.',
    photoFailed: 'Die foto kon niet worden toegevoegd.',
  },

  create: {
    title: 'Nieuw recept',
    importLabel: 'Importeren vanaf URL',
    importPlaceholder: 'https://voorbeeld.nl/een-recept',
    import: 'Importeren',
    importing: 'Importeren…',
    imported: 'Geïmporteerd — controleer hieronder de gegevens en sla dan op.',
    importFailed: 'Kon dat recept niet importeren',

    chooseTitle: 'Recept toevoegen',
    chooseImport: 'Importeren vanaf een link',
    chooseImportBody: 'Plak een link en de gegevens worden voor je ingevuld.',
    chooseBlank: 'Zelf schrijven',
    chooseBlankBody: 'Een leeg recept om uit te typen.',
    linkLabel: 'Receptlink',
    review: 'Controleer wat er terugkwam en sla dan op.',
  },

  edit: {
    title: 'Recept bewerken',
  },

  detail: {
    notFound: 'Recept niet gevonden.',
    deleteTitle: 'Recept verwijderen?',
    deleteBody: '"{title}" verwijderen? Dit kan niet ongedaan worden gemaakt.',
    deleteFailed: 'Kon het recept niet verwijderen',
    addedBy: 'Toegevoegd door {name}',
    byLine: 'toegevoegd door {name}',
    facts: {
      minutes: { one: 'minuut', other: 'minuten' },
      servings: { one: 'portie', other: 'porties' },
      ingredients: { one: 'ingrediënt', other: 'ingrediënten' },
      steps: { one: 'stap', other: 'stappen' },
    },
    servingCount: { one: '{count} portie', other: '{count} porties' },
    ingredientCount: { one: '{count} ingrediënt', other: '{count} ingrediënten' },
    madeByAi: 'Bedacht door Gather (AI). Controleer zelf op allergieën.',
    staleNutrition:
      'De ingrediënten zijn gewijzigd sinds de voedingswaarde is berekend — opnieuw schatten?',
    reEstimate: 'Opnieuw schatten met AI',
    editManually: 'Handmatig bewerken',
    perServing: 'per portie',
    perServingOf: 'per portie · {count} porties',
    nutrition: 'Voedingswaarde',
    caloriesPerServing: '{kcal} kcal per portie',
    about: 'Over dit recept',
    moreActions: 'Meer acties',
    moveOrShare: 'Verplaatsen of delen…',
    moveOrShareTitle: 'Verplaatsen of delen',

    rate: '{title} beoordelen',
    rateFailed: 'Die beoordeling kon niet worden opgeslagen.',
    readOnly: 'Hoort bij {group}, dus hier alleen te lezen.',
    openSource: 'Origineel openen',
  },

  cook: {
    servings: { one: '{count} portie', other: '{count} porties' },
    servingsLabel: 'Porties',
    fewer: 'Minder porties',
    more: 'Meer porties',
    amount: 'Hoeveelheid',
    half: 'Half recept',
    asWritten: 'Zoals geschreven',
    double: 'Dubbel recept',
    writtenFor: 'Recept is voor {count}.',
    reset: 'Herstel',
    step: 'Stap {step}. {text}',
    startTimer: 'Start timer van {duration}',
    stopTimer: 'Stop timer stap {step}',
    timers: 'Timers',
    timerStep: 'Stap {step}',
    timerDone: 'Stap {step} is klaar',
    chipDone: 'Klaar',
    ok: 'OK',
    notificationTitle: 'Timer klaar',
    notificationBody: 'Stap {step} van {title}',
    notificationsOff:
      'Meldingen staan uit. Houd Gather open om de timer te zien aflopen.',
    alertsAsk: 'Een melding krijgen als een timer afloopt in een ander tabblad?',
    alertsOn: 'Aanzetten',
    alertsNotNow: 'Niet nu',
    alertsOff:
      'Meldingen staan uit. De titel van dit tabblad laat zien wanneer een timer afloopt.',
    tabTitleDone: '⏰ Stap {step} is klaar',
  },

  sharing: {
    livesIn: 'Hoort bij',
    unknownGroup: 'een Groep waar je in zit',
    notShared: 'Niet gedeeld met een andere Groep.',
    sharedWith: 'Gedeeld met {group}',
    unshare: 'Delen stoppen',
    onlyOneGroup:
      'Je zit maar in één Groep, dus er is nog nergens om dit heen te verplaatsen of mee te delen.',
    moveTo: 'Verplaatsen naar',
    move: 'Verplaatsen',
    shareWith: 'Delen met',
    share: 'Delen',
    chooseGroup: 'Kies een Groep…',
  },
} satisfies typeof enRecipes
