/**
 * The words of Gather TV (`apps/tv`, ADR-0052). The TV signs in with a code
 * the phone confirms and can only read (ADR-0053).
 */
export const tv = {
  signIn: {
    title: 'Put Gather on the TV',
    lede: 'Sign in with your phone. The TV can then only read: it cannot change or delete anything.',
    stepScan: 'Scan the code with your phone’s camera',
    stepConfirm: 'Confirm with your Gather account',
    orVisit: 'or go to {url}',
    qrLabel: 'QR code to sign in to Gather',
    starting: 'Getting a code…',
    expired: 'This code has expired.',
    denied: 'Sign-in was cancelled on the phone.',
    noAccount: 'That account does not use Gather yet. Open Gather on your phone first.',
    tooManyTvs: 'You already have 10 TVs signed in. Sign one out on your phone.',
    failed: 'Signing in did not work. Check the internet connection and try again.',
    newCode: 'Get a new code',
  },
  home: {
    signedInAs: 'Signed in as {name}',
    readOnly: 'This TV can only read Gather.',
    signOut: 'Sign out',
  },
}
