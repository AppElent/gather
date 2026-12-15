import CoreLocation
import MapKit
import SwiftUI
import WidgetKit

/// One opt-in search for the physical Smart Stack test. Owned by the pairing,
/// so leaving Cards cannot detach a running search from an unpair.
@MainActor
final class ShopSearch: NSObject, ObservableObject, @MainActor CLLocationManagerDelegate {
  enum State: Equatable {
    case off, searching, found, refused, missing, failed, removed
  }

  @Published private(set) var state: State = .off
  private var manager: CLLocationManager?
  private var requestingLocation = false
  private var search: Task<Void, Never>?
  private(set) var cardID: String?

  func restore() {
    guard state == .off, let clue = ShopFile.shared?.read() else { return }
    cardID = clue.cardID
    state = .found
    observePermission()
    checkPermission()
  }

  func enable(_ card: LoyaltyCard) {
    cardID = card.id
    state = .searching
    observePermission()
    if manager?.authorizationStatus == .notDetermined {
      manager?.requestWhenInUseAuthorization()
    } else {
      checkPermission()
    }
  }

  private func observePermission() {
    let location = CLLocationManager()
    manager = location
    location.delegate = self
  }

  func clear(_ next: State = .off) {
    manager?.delegate = nil
    manager = nil
    requestingLocation = false
    search?.cancel()
    search = nil
    cardID = nil
    ShopFile.shared?.remove()
    WidgetCenter.shared.invalidateRelevance(ofKind: "card")
    state = next
  }

  func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
    guard manager === self.manager else { return }
    checkPermission()
  }

  private func checkPermission() {
    guard let manager else { return }
    switch manager.authorizationStatus {
    case .authorizedWhenInUse, .authorizedAlways:
      if state == .searching && !requestingLocation {
        requestingLocation = true
        manager.requestLocation()
      }
    case .notDetermined where state == .searching: break
    default: clear(.refused)
    }
  }

  func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
    guard manager === self.manager, state == .searching else { return }
    clear(.failed)
  }

  func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
    guard manager === self.manager, let cardID, state == .searching, search == nil,
      let origin = locations.last else { return }
    search = Task {
      do {
        let request = MKLocalSearch.Request()
        request.naturalLanguageQuery = "Albert Heijn"
        request.resultTypes = .pointOfInterest
        request.regionPriority = .required
        request.region = MKCoordinateRegion(center: origin.coordinate, latitudinalMeters: 4000, longitudinalMeters: 4000)
        let result = try await MKLocalSearch(request: request).start()
        guard !Task.isCancelled else { return }
        let branches = result.mapItems.filter { ShopClue.matches($0.name) }.compactMap { $0.placemark.location }
        guard let branch = branches.min(by: { $0.distance(from: origin) < $1.distance(from: origin) }),
          branch.distance(from: origin) <= 2000 else { return clear(.missing) }
        guard let file = ShopFile.shared else { return clear(.failed) }
        try file.save(ShopClue(cardID: cardID, latitude: branch.coordinate.latitude, longitude: branch.coordinate.longitude))
        WidgetCenter.shared.invalidateRelevance(ofKind: "card")
        state = .found
      } catch {
        if !Task.isCancelled { clear(.failed) }
      }
    }
  }
}

struct ShopToggle: View {
  @ObservedObject var shop: ShopSearch
  let card: LoyaltyCard

  var body: some View {
    Section {
      Toggle("At the shop", isOn: Binding(
        get: { shop.state == .searching || shop.state == .found },
        set: { enabled in
          if enabled { shop.enable(card) } else { shop.clear(.removed) }
        }))
        .listRowBackground(RoundedRectangle(cornerRadius: 14).fill(Theme.row))
    } footer: {
      Group {
        switch shop.state {
        case .off: Text("Shows the card in the Smart Stack when you’re at that shop.")
        case .searching: Text("Looking for nearby shops…")
        case .found: Text("Shop nearby")
        case .refused: Text("Location is off for Gather. Turn it on in Settings › Privacy & Security › Location Services.")
        case .missing: Text("No Albert Heijn found nearby.")
        case .failed: Text("Search failed. Turn it on again to retry.")
        case .removed: Text("Off. The shops we found have been deleted.")
        }
      }.font(.footnote).foregroundStyle(Theme.muted)
    }
  }
}
