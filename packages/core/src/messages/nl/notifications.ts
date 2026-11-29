import type { notifications as enNotifications } from '../en/notifications'

export const notifications = {
  push: {
    taskReminder: 'Herinnering voor een taak · {group}',
    taskAssignment: 'Aan jou toegewezen · {group}',
    eventReminder: 'Komt eraan · {group}',
    eventAssignment: 'Je bent aan deze afspraak toegevoegd · {group}',
  },
  taskAssigned: {
    undated: '{name} gaf je een taak: {title}',
    dated: '{name} gaf je een taak: {title}, {date}',
    someone: 'Iemand',
  },
  tvSignedIn: {
    title: 'Nieuwe tv ingelogd',
    body: 'Er is een nieuwe tv ingelogd op je account: {name}',
  },
  eventReminders: {
    push: {
      now: '{title} · nu',
      inMinutes: '{title} · over {count} min',
      inHours: '{title} · over {count} uur',
      inDays: '{title} · over {count} d',
      allDay: 'Hele dag',
    },
    added: {
      title: '{name} heeft je toegevoegd',
      someone: 'Iemand',
    },
    choices: {
      none: 'Geen',
      atTime: 'Op het moment zelf',
      minutesBefore: '{count} min vooraf',
      hourBefore: '1 uur vooraf',
      hoursBefore: '{count} uur vooraf',
      dayBefore: '1 dag vooraf',
      daysBefore: '{count} dagen vooraf',
      allDayOnDay: 'Om {time} op de dag',
      allDayDayBefore: 'Om {time} de dag ervoor',
      allDayDaysBefore: 'Om {time}, {count} dagen ervoor',
    },
    reminder: 'Herinnering',
    forYou: 'Voor jou',
    yourDefault: 'Je standaard',
    onlyYou: 'Je herinnering geldt alleen voor jou.',
    defaultReminder: 'Standaardherinnering',
    addedSwitch: 'Als iemand je toevoegt',
    defaultDescription:
      'Afspraken van een hele dag krijgen geen herinnering, tenzij je er zelf een kiest. Geldt in al je groepen.',
    failed: 'Je herinnering kon niet worden bewaard. Probeer het opnieuw.',
  },
  short: {
    weekdays: ['zo', 'ma', 'di', 'wo', 'do', 'vr', 'za'],
    months: [
      'jan',
      'feb',
      'mrt',
      'apr',
      'mei',
      'jun',
      'jul',
      'aug',
      'sep',
      'okt',
      'nov',
      'dec',
    ],
  },
} satisfies typeof enNotifications
