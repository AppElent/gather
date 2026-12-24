import type { chores as enChores } from '../en/chores'

export const chores = {
  none: 'Nog geen klusjeslijst. Een nieuwe begint met klusjes per ruimte.',
  newList: 'Nieuwe klusjeslijst',
  switchLabel: 'Lijst: {list}, wisselen',
  turns: {
    label: 'Om de beurt',
    off: 'Uit',
    next: 'Daarna: {name}',
    sheetTitle: 'Om de beurt',
    explain:
      'Is een beurt gedaan, dan gaat het klusje naar de volgende. Wie invalt, geeft de beurt door.',
    needsRepeat: 'Laat het klusje herhalen om het om de beurt te doen.',
    full:
      'Maximaal {count} mensen gaan om de beurt. Haal iemand weg om een ander toe te voegen.',
    stop: 'Niet meer om de beurt',
    position: 'Beurt {position} van {count}',
  },
  refusals: {
    'not-chores-list': 'Om de beurt kan alleen op een klusjeslijst.',
    'turns-need-repeat': 'Laat het klusje herhalen om het om de beurt te doen.',
  },
} satisfies typeof enChores
