/**
 * The bundle's entry. iOS may run it with no screen to render: a background
 * launch starts React Native without a scene (APP-1902), and then only what
 * this file imports runs, never a route. So the widgets' background task is
 * defined here, before iOS can ask for it, not in `app/_layout.tsx`.
 */
// First, so a crash while the rest of the module graph loads is still reported.
import './src/observability/init'
import './src/features/home-widgets/background-refresh'
import 'expo-router/entry'
