import type { shell as enShell } from '../en/shell'

export const shell = {
  routeLoad: {
    title: 'Deze pagina kon niet worden geladen',
    pending: 'Je hebt niet-opgeslagen wijzigingen in Notities. Houd dit tabblad open en ga met de terugknop van je browser terug naar je notitie. Controleer je verbinding en wacht tot je wijzigingen zijn opgeslagen voordat je de pagina opnieuw laadt.',
    retry: 'Controleer je verbinding en laad de pagina opnieuw. Lukt het nog steeds niet? Ga terug met de terugknop van je browser en probeer het later opnieuw.',
  },

  accountMenu: {
    label: 'Accountmenu',
    named: '{name}, accountmenu',
    account: 'Account',
    askGather: 'Vraag het Gather',
    reportIssue: 'Probleem melden',
    switchLanguage: 'Overschakelen naar {language}',
  },

  sidebar: {
    label: 'Gather-navigatie',
    primary: 'Hoofdnavigatie',
    footer: 'Instellingen en account',
    noGroup: 'Kies een Groep om de modules te zien.',
    search: 'Zoeken in Gather',
    pinned: 'Vastgezet',
  },

  tabBar: {
    label: 'Tabbladen',
  },

  addMenu: {
    label: 'Toevoegen',
    empty: 'Zet een module vast om er hier iets aan toe te voegen.',
  },

  breadcrumbs: {
    label: 'Kruimelpad',
    backTo: 'Terug naar {page}',
  },

  palette: {
    placeholder: 'Ga naar…',
    searchPlaceholder: 'Zoek of ga naar…',
    results: 'Resultaten',
    pages: "Pagina's",
    add: 'Toevoegen',
    searching: 'Zoeken…',
    noResults: 'Geen resultaten in deze groep.',
    seeAll: 'Alle resultaten bekijken',
    count: { one: '{count} item', other: '{count} items' },
  },

  search: {
    title: 'Zoeken',
    placeholder: 'Zoek in deze groep',
    label: 'Zoek in deze groep',
    hint: 'Typ minstens twee letters.',
    noResults: 'Niets gevonden.',
    noFilteredResults: 'Niets gevonden met deze filters.',
    clearFilters: 'Filters wissen',
    count: { one: '{count} resultaat', other: '{count} resultaten' },
    linkedNotSearched: 'Taken op Todoist- en Notion-lijsten worden niet doorzocht.',
    filters: {
      module: 'Module',
      allModules: 'Alle modules',
      who: 'Wie',
      anyone: 'Iedereen',
      when: 'Wanneer',
      anytime: 'Altijd',
      whenValues: {
        today: 'Vandaag',
        week: 'Deze week',
        month: 'Deze maand',
        earlier: 'Eerder',
      },
      status: 'Status',
      anyStatus: 'Alle',
      statusValues: { open: 'Open', done: 'Gedaan' },
    },
    types: {
      recipe: 'Recept',
      task: 'Taak',
      grocery: 'Boodschap',
      note: 'Notitie',
      tasting: 'Proeverij',
      calendarEvent: 'Afspraak',
      loyaltyCard: 'Klantkaart',
    },
  },

  groupSwitcher: {
    label: 'Van Groep wisselen',
    named: '{group}, van Groep wisselen',
    none: 'Geen Groep',
    elsewhere: 'Ga terug',
    personal: 'Je eigen Groep',
    shared: 'Gedeelde Groep',
    pick: 'Kies een Groep',
    manage: 'Groepen beheren',
  },

  marks: {
    soon: 'Binnenkort',
  },

  nav: {
    home: 'Start',
    all: 'Alles',
    allModules: 'Alle modules',
    add: 'Toevoegen',
    search: 'Zoeken',
    groups: 'Groepen',
    settings: 'Instellingen',
    groupSettings: 'Groepsinstellingen',
  },

  routes: {
    home: {
      title: 'Start',
      subtitle: 'Wat je Groep heeft gedaan.',
    },
    all: {
      title: 'Alle modules',
      subtitle: 'Elke module in deze Groep. Zet vast wat je gebruikt.',
    },
    groupSettings: {
      title: 'Groepsinstellingen',
      subtitle: 'Instellingen die iedereen in deze Groep deelt.',
    },
    groups: {
      title: 'Groepen',
      subtitle: 'Beheer delen en leden.',
    },
    settings: {
      title: 'Instellingen',
      subtitle: 'Stel weergave en voorkeuren in.',
    },
    account: {
      title: 'Account',
      subtitle: 'Beheer je profiel en inloggegevens.',
    },
    fallback: {
      title: 'Gather',
      subtitle: 'Gedeelde plannen, modules en context.',
    },
  },

  modulePage: {
    searchIn: 'Zoeken in {module}',
    settingsOf: 'Instellingen van {module}',
    settingsTitle: '{module}-instellingen',
    settingsShared: 'Gedeeld met iedereen in {group}.',
    settingsSharedList: 'Voor {list}, gedeeld met iedereen in {group}.',
    settingsBrowser: 'Bewaard in deze browser, hetzelfde in elke groep.',
    closePanel: 'Paneel sluiten',
  },

  allModules: {
    title: 'Alle modules',
    intro:
      'Elke module is beschikbaar in deze Groep. Een module vastzetten houdt hem hier in je eigen navigatie — niemand anders in de Groep ziet jouw keuzes, en je andere Groepen houden die van henzelf.',
    yourPins: 'Vastgezet',
    nothingPinned:
      'Niets vastgezet. Zet hieronder een module vast om hem in je navigatie te houden.',
    pin: 'Vastzetten',
    unpin: 'Losmaken',
    pinModule: '{module} vastzetten',
    unpinModule: '{module} losmaken',
    moveUp: '{module} omhoog',
    moveDown: '{module} omlaag',
    moved: '{module} verplaatst naar positie {position} van {total}',
    reorder: 'Volgorde wijzigen',
    reorderDone: 'Klaar',
    reorderHint: 'Zet elke module omhoog of omlaag en kies dan Klaar.',
    saveFailed: 'Je vastgezette modules konden niet worden opgeslagen. Probeer het opnieuw.',
  },

  placeholder: {
    /** A Module the web leaves to the phone (APP-1262). */
    onPhone: 'Deze module staat in de telefoonapp.',
    appStore: 'App Store',
    googlePlay: 'Google Play',
    getItOn: 'Download via {store}',
    planned: 'Module gepland',
    whatWillLiveHere: 'Wat hier komt',
    body: 'Deze module staat al in elke Groep, zodat navigatie, delen en de mobiele indeling klaar zijn voordat de rest gebouwd is.',
  },

  notFound: {
    eyebrow: 'Niet gevonden',
    title: 'Pagina niet gevonden',
    subtitle: 'Gather heeft geen pagina op dit adres.',
    signIn: 'Inloggen',
    body: 'De pagina is misschien verplaatst, of de link wijst naar een module die er nog niet is.',
    goHome: 'Naar Gather',
  },

  groups: {
    title: 'Groepen',
    intro:
      'De huishoudens waar je in zit. Open er een om de naam te wijzigen, de uitnodigingscode te delen of te vertrekken.',
    yours: 'Jouw Groepen',
    personal: 'Persoonlijk',
    createTitle: 'Nieuwe Groep',
    createBody: 'Een eigen huishouden. Je begint als beheerder.',
    createPlaceholder: 'bijv. Wijnclub',
    createLabel: 'Naam van de nieuwe Groep',
    create: 'Aanmaken',
    createFailed: 'Kon die Groep niet aanmaken.',
    joinTitle: 'Meedoen met een code',
    joinBody: 'Iemand in de Groep vindt hem bij de instellingen van die Groep.',
    joinPlaceholder: 'code van 8 tekens',
    joinLabel: 'Uitnodigingscode',
    join: 'Meedoen',
    joinFailed: 'Kon niet meedoen met die code.',
  },

  session: {
    stalledTitle: 'Inloggen kon niet worden afgerond',
    stalledBody:
      'Gather kon je sessie niet met de backend verbinden. Opnieuw laden helpt meestal.',
    reload: 'Opnieuw laden',
  },

  oauthCallback: {
    finishing: 'De koppeling wordt afgerond…',
    failedTitle: 'Koppelen mislukt',
    backToSettings: 'Terug naar instellingen',
    cancelled: 'De koppeling is geannuleerd of geweigerd.',
    invalid: 'Ongeldig antwoord — probeer opnieuw te koppelen.',
    noGroup:
      'Die koppeling kwam terug zonder Groep — begin opnieuw vanaf de instellingen van de Groep.',
    failed: 'Koppelen mislukt — probeer het opnieuw.',
  },

  about: {
    eyebrow: 'Over Gather',
    title: 'Eén gedeelde Groep voor het dagelijks regelwerk',
    /** Also the phone's welcome pitch: name only Modules the store build shows (`PITCHED` in `apps/mobile/src/modules/storeModules.test.ts`). */
    subtitle:
      'Gather houdt gedeelde recepten, plannen, lijsten, taken, notities en proefnotities op één plek, voor de mensen die een huishouden delen.',
    modules:
      'Gather omvat recepten, maaltijdplanning, boodschappen, taken, notities, agenda, kosten delen, vaste lasten, spaardoelen, een babylogboek, klantkaarten en proeverijen van kaas, wijn en bier. De telefoon-app loopt voorop: sommige modules komen naar het web zodra ze daar klaar zijn.',
    pins: 'Elke module is in elke Groep beschikbaar. Je zet de modules die je gebruikt vast in je eigen navigatie, de rest blijft één klik weg — je keuzes zijn alleen van jou en verplaatsen die van niemand anders.',
    trademarks:
      'Winkelnamen en logo’s in Klantkaarten zijn handelsmerken van hun eigenaars en worden alleen gebruikt om te laten zien bij welke winkel een kaart hoort.',
    dataSources: {
      title: 'Gegevensbronnen',
      openFoodFacts:
        'Boodschappen worden in hun schap herkend met productnamen uit Open Food Facts, Open Beauty Facts en Open Products Facts, beschikbaar onder de Open Database License (ODbL) 1.0. De afgeleide lijst is onder dezelfde licentie beschikbaar.',
      nevo: 'Namen van voedingsmiddelen zijn daarnaast gebaseerd op gegevens uit NEVO-online versie 2025/9.0, RIVM, Bilthoven.',
      licence: 'Open Database License 1.0',
    },
  },

  publicFrame: {
    brand: 'Gather',
    tagline: 'Samen je huishouden regelen',
  },

  gatherPanel: {
    title: 'Vraag het Gather',
    close: 'Vraag het Gather sluiten',
    context: 'Context: {page}',
    preview: 'Voorproefje',
    notConnected:
      'Automatisering is nog niet aangesloten. Gebruik dit paneel als kladblok voor de Groep waar je staat; echte acties volgen later.',
    tryAsking: 'Probeer eens',
    prompts: {
      recent: 'Laat zien wat er onlangs is veranderd',
      plan: 'Maak een plan voor deze Groep',
      summarize: 'Vat deze pagina samen',
    },
    placeholder: 'Vraag Gather om te helpen met deze Groep...',
  },

  issueReporter: {
    title: 'Probleem melden',
    types: {
      bug: 'Bug',
      enhancement: 'Verbetering',
      docs: 'Documentatie',
      question: 'Vraag',
    },
    placeholder: 'Wat ging er mis, of wat zou je graag willen zien?',
    publicNotice:
      'Meldingen worden als openbare GitHub-issues aangemaakt die iedereen kan lezen. Vermeld geen persoonlijke gegevens zoals namen, e-mailadressen of wachtwoorden. Je account wordt niet meegestuurd.',
    send: 'Versturen',
    sending: 'Versturen…',
    filed: 'Bedankt — je melding is aangemaakt.',
    viewIssue: 'Melding bekijken',
    unreachable: 'Kon de server niet bereiken.',
  },

  today: {
    date: '{weekday} {day} {month}',
    members: { one: '{count} lid', other: '{count} leden' },
    heading: 'Vandaag',
    anytime: 'Ergens vandaag',
    pinned: 'Vastgezet',
    overdue: {
      caption: 'Te late taken',
      inList: 'in {list}',
      acrossLists: 'in {count} lijsten',
      openList: '{list} openen',
      openTasks: 'Taken openen',
    },
    entry: '{summary} \u00b7 {child}',
    now: 'Nu \u00b7 {time}',
    open: 'Openen',
    unpin: 'Losmaken',
    tonight: {
      heading: 'Vanavond',
      nothing: 'Nog niets gepland',
      choose: 'Eten kiezen',
      everyone: 'iedereen eet mee',
      eaters: { one: '{names} eet mee', other: '{names} eten mee' },
    },
    allDay: 'Hele dag: {event}',
    quiet: 'Verder staat er vandaag niets gepland.',
    quietDay: 'Er staat vandaag niets gepland.',
    groceries: {
      items: { one: '{count} boodschap', other: '{count} boodschappen' },
      onList: 'op {list}',
      onLists: 'op {count} lijsten',
    },
    setup: {
      title: '{group} inrichten',
      progress: '{done} van {total} gedaan',
      hide: 'Verbergen',
      hideLabel: '{group} inrichten verbergen',
      done: 'Gedaan',
      invite: {
        title: 'Nodig iemand uit',
        detail: 'Deel de uitnodigingslink van deze Groep',
      },
      dinner: {
        title: 'Plan het eerste avondeten',
        detail: 'Kies een recept of typ een maaltijd',
      },
      calendar: {
        title: 'Voeg een agenda toe',
        detail: 'Een eigen agenda of een iCal-link',
      },
    },
  },

  home: {
    recentActivity: 'Recente activiteit',
    seeAll: 'Alles bekijken',
    showFewer: 'Minder tonen',
    nothingYet: 'Er is nog niets gebeurd in {group}.',
    nothingYetShared:
      'Alles wat iemand hier toevoegt komt in deze lijst, met zijn of haar naam erbij.',
  },

  activity: {
    unknownActor: 'Iemand',
    // The title lands after the verb, which English apposition handles ("added
    // the recipe X") and Dutch does not: "toevoegen" is separable, so the
    // straight translation strands "toe" in front of the title. A colon puts
    // the verb phrase back together and lets the title follow as a label.
    verbs: {
      recipe: 'voegde een recept toe:',
      task: 'voegde een taak toe:',
      babyEvent: 'noteerde',
      tasting: 'beoordeelde',
    },
    connectors: {
      task: 'aan de lijst',
      babyEvent: 'voor',
    },
    justNow: 'Zojuist',
    minutesAgo: {
      one: '{count} minuut geleden',
      other: '{count} minuten geleden',
    },
    hoursAgo: { one: '{count} uur geleden', other: '{count} uur geleden' },
    yesterday: 'Gisteren',
    daysAgo: '{count} dagen geleden',
  },
} satisfies typeof enShell
