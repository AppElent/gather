// Only the card extension may ask to extend location access (APP-1449).
// Keep the same variant-specific App Group and deployment target as the other widgets.
const widgets = require('../watch-widgets/expo-target.config.js')

module.exports = (config) => ({
  ...widgets(config),
  name: 'watchcard',
  bundleIdentifier: '.watchkitapp.card',
})
