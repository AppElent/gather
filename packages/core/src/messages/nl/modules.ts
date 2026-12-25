import type {
  byId as enById,
  groups as enGroups,
  modules as enModules,
} from '../en/modules'

export const byId = {
  recipes: {
    label: 'Recepten',
    description: 'Bewaar en beoordeel de gerechten die je kookt.',
  },
  'meal-planner': {
    label: 'Maaltijdplanner',
    description: 'Plan de maaltijden van de week.',
  },
  groceries: {
    label: 'Boodschappen',
    description: 'Een gedeelde boodschappenlijst die jullie samen afvinken.',
  },
  'recurring-costs': {
    label: 'Vaste lasten',
    description: 'Houd terugkerende kosten en ieders aandeel bij.',
  },
  'shared-costs': {
    label: 'Kosten delen',
    description: 'Houd potten bij van wie wat betaalde, en zie wie nog geld krijgt.',
  },
  'savings-goals': {
    label: 'Spaardoelen',
    description: 'Stel doelen en houd de voortgang handmatig bij.',
  },
  tasks: {
    label: 'Taken',
    description: 'Gedeelde takenlijsten.',
  },
  chores: {
    label: 'Klusjes',
    description: 'Huishoudelijke klusjes per ruimte, om de beurt.',
  },
  'baby-log': {
    label: 'Babylogboek',
    description: 'Temperatuur, voeding, slaap, groei en meer.',
  },
  calendar: {
    label: 'Agenda',
    description: 'Afspraken en herinneringen voor het huishouden.',
  },
  notes: {
    label: 'Notities',
    description: 'Snelle gedeelde notities.',
  },
  'loyalty-cards': {
    label: 'Klantkaarten',
    description: 'Je klantkaarten, klaar bij de kassa.',
  },
  emergencyKit: {
    label: 'Noodpakket',
    description: 'Bekijk wat ontbreekt en welke voorraad je moet controleren.',
  },
  energy: {
    label: 'Energie',
    description: 'Wat je huis verbruikt, opwekt en betaalt, per uur.',
  },
  cheeses: {
    label: 'Kazen',
    description: 'Beoordeel de kazen die je proeft.',
  },
  wines: {
    label: 'Wijnen',
    description: 'Beoordeel de wijnen die je proeft.',
  },
  beers: {
    label: 'Bieren',
    description: 'Beoordeel de bieren die je proeft.',
  },
} satisfies typeof enById

export const groups = {
  kitchen: 'Keuken',
  money: 'Geld',
  home: 'Huis & leven',
  tasting: 'Proeven',
} satisfies typeof enGroups

export const modules = { byId, groups } satisfies typeof enModules
