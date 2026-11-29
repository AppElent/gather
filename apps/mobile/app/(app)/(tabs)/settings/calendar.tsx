import { CalendarSettingsScreen } from '../../../../src/modules/calendar/CalendarSettingsScreen'
import { ModuleSettingsGate } from '../../../../src/settings/ModuleSettingsGate'

/** Settings › Modules › Calendar: the page the Module's gear opens (APP-627). */
export default function CalendarSettingsRoute() {
  return (
    <ModuleSettingsGate moduleId="calendar">
      <CalendarSettingsScreen />
    </ModuleSettingsGate>
  )
}
