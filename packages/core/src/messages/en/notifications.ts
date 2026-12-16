/**
 * What a push notification says under the record's title (APP-298). The
 * server renders it in the language of the phone that receives it, because
 * Language is a setting on the phone, not on the account. `{group}` is the
 * Group's name, so a person in two households knows which one it is about.
 */
export const notifications = {
  kitReview: {
    title: 'Emergency kit',
    body: 'A batch is due for review today.',
  },
  push: {
    taskReminder: 'Task reminder · {group}',
    taskAssignment: 'Assigned to you · {group}',
    eventReminder: 'Coming up · {group}',
    eventAssignment: 'You were added to this event · {group}',
  },
  /**
   * A task someone else gave you (APP-302). The title of the push is the
   * Group's name; this is its body. `{date}` is the due day, `short` below.
   */
  taskAssigned: {
    undated: '{name} gave you a task: {title}',
    dated: '{name} gave you a task: {title}, {date}',
    someone: 'Someone',
  },
  /**
   * A Gather TV signed in to your account (APP-1008, ADR-0053 § Device-code
   * phishing): a security notice, always sent. `{name}` is the TV's name as
   * Devices shows it; a tap opens Devices.
   */
  tvSignedIn: {
    title: 'New TV signed in',
    body: 'A new TV signed in to your account: {name}',
  },
  /**
   * Event reminders and "you were added" (APP-333): the push words, the
   * choices of the Reminder sheet, and the rows that set them. `{count}` is
   * a number, `{time}` a clock time.
   */
  eventReminders: {
    push: {
      now: '{title} · now',
      inMinutes: '{title} · in {count} min',
      inHours: '{title} · in {count} h',
      inDays: '{title} · in {count} d',
      allDay: 'All day',
    },
    /** Someone else put you on an event: title over "{title} · {when}". */
    added: {
      title: '{name} added you',
      someone: 'Someone',
    },
    choices: {
      none: 'None',
      atTime: 'At time of event',
      minutesBefore: '{count} min before',
      hourBefore: '1 hour before',
      hoursBefore: '{count} hours before',
      dayBefore: '1 day before',
      daysBefore: '{count} days before',
      allDayOnDay: 'At {time} on the day',
      allDayDayBefore: 'At {time} the day before',
      allDayDaysBefore: 'At {time}, {count} days before',
    },
    reminder: 'Reminder',
    forYou: 'For you',
    yourDefault: 'Your default',
    onlyYou: 'Your reminder is only for you.',
    defaultReminder: 'Default reminder',
    addedSwitch: 'When someone adds you',
    defaultDescription:
      'All-day events get no reminder unless you set one. Applies in all your groups.',
    failed: 'Your reminder could not be saved. Try again.',
  },
  /**
   * Avondoverzicht and Eten vanavond (APP-1261): the pushes, the rows of
   * Settings → Notifications, and Home's one-time card. `{group}` is the
   * Group's name, `{time}` a clock time, `{zone}` a place ("Lisbon").
   */
  dailyPush: {
    title: {
      eveningBriefing: 'Tomorrow · {group}',
      dinnerNudge: 'Tonight · {group}',
    },
    briefing: {
      events: { one: '{count} event', other: '{count} events' },
      dinner: 'dinner: {title}',
      tasks: { one: '{count} task due', other: '{count} tasks due' },
      groceries: {
        one: '{count} grocery item',
        other: '{count} grocery items',
      },
      separator: ' · ',
    },
    nudge: {
      planned: 'On the menu: {title}',
      minutes: ' · {count} min',
      nothing: 'Nothing planned tonight. Tap to pick something.',
    },
    eveningBriefing: 'Evening briefing',
    eveningBriefingHint: 'What tomorrow holds',
    dinnerNudge: 'Dinner tonight',
    dinnerNudgeHint: "What's on the menu",
    time: 'Time',
    footer: {
      base: 'Only for you, and only for {group}.',
      eveningBriefing: 'No briefing on a day without events, dinner or tasks.',
      dinnerNudge: 'Dinner tonight goes to whoever eats along that evening.',
      muted: '{group} is muted. Turn it on below to get these.',
      zone: 'Times in {zone} time.',
    },
    /** VoiceOver: the switch and the time chip. */
    switchLabel: '{group}: {kind}',
    card: {
      title: "Know what's coming, every day?",
      body: 'Two short notifications from {group}. Only for you.',
      eveningBriefing: 'At {time}: what tomorrow holds',
      dinnerNudge: "At {time}: what's on the menu",
      turnOn: 'Turn on',
      noThanks: 'No thanks',
      close: 'Close',
      footnote: 'Change the times in Settings → Notifications.',
      failed: "Couldn't be saved. Try again.",
      selected: '{kind} at {time}, selected',
      notSelected: '{kind} at {time}, not selected',
      blocked: {
        title: 'On, but iOS blocks them',
        body: "Notifications are off for Gather in iOS Settings, so {kinds} won't arrive.",
        openSettings: 'Open iOS Settings',
        eveningBriefing: 'the evening briefing',
        dinnerNudge: 'Dinner tonight',
        both: 'the evening briefing and Dinner tonight',
      },
    },
  },
  /** A due day in a push, as `{weekday} {day} {month}`: "Sat 21 Nov". */
  short: {
    weekdays: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
    months: [
      'Jan',
      'Feb',
      'Mar',
      'Apr',
      'May',
      'Jun',
      'Jul',
      'Aug',
      'Sep',
      'Oct',
      'Nov',
      'Dec',
    ],
  },
}
