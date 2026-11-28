import type { Messages } from '../en'

export const tv = {
  signIn: {
    title: 'Zet Gather op de tv',
    lede: 'Log in met je telefoon. De tv kan daarna alleen lezen: niets wijzigen of verwijderen.',
    stepScan: 'Scan de code met de camera van je telefoon',
    stepConfirm: 'Bevestig met je Gather-account',
    orVisit: 'of ga naar {url}',
    qrLabel: 'QR-code om in te loggen bij Gather',
    starting: 'Code ophalen…',
    expired: 'Deze code is verlopen.',
    denied: 'Inloggen is op de telefoon geannuleerd.',
    noAccount: 'Dit account gebruikt Gather nog niet. Open Gather eerst op je telefoon.',
    tooManyTvs: 'Je hebt al 10 tv’s ingelogd. Log er een uit op je telefoon.',
    failed: 'Inloggen is niet gelukt. Controleer de internetverbinding en probeer het opnieuw.',
    newCode: 'Nieuwe code',
  },
  home: {
    signedInAs: 'Ingelogd als {name}',
    readOnly: 'Deze tv kan Gather alleen lezen.',
    signOut: 'Uitloggen',
  },
} satisfies Messages['tv']
