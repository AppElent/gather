import SwiftUI
import WidgetKit

// Gather's widgets and complications on the Apple Watch (APP-1102,
// `designs/watch/widgets_final.md`). Each draws the copy the watch app keeps
// in the App Group (`AppGroup`, `WidgetSnapshots`): no network, no key. The
// watch app reloads every timeline after a sync and after a wipe.

@main
struct GatherWidgets: WidgetBundle {
  var body: some Widget {
    EnergyWidget()
    GroceriesWidget()
    TodayWidget()
    NextEventWidget()
    DinnerWidget()
    TasksWidget()
    PinWidget()
    UsageWidget()
  }
}
