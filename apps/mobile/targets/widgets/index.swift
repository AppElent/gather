import SwiftUI
import WidgetKit

/// Everything the widget extension offers: the quick-actions control
/// (APP-207), and Tonight, Groceries and Today on the Home Screen and the Lock
/// Screen (APP-1256).
@main
struct GatherWidgets: WidgetBundle {
  var body: some Widget {
    QuickActionsControl()
    TonightWidget()
    GroceriesWidget()
    TodayWidget()
  }
}
