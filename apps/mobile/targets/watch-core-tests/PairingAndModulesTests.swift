import Foundation
import XCTest

@testable import GatherWatchCore

private let key = "gw_" + String(repeating: "0123456789abcdef", count: 4)

final class PhoneContextTests: XCTestCase {
  private func context(_ overrides: [String: Any] = [:]) -> [String: Any] {
    var base: [String: Any] = [
      "deviceKey": key, "siteUrl": "https://example-123.convex.site", "groupId": "g1",
    ]
    base.merge(overrides) { _, new in new }
    return base
  }

  func testReadsAPairing() {
    XCTAssertEqual(
      PhoneContext.read(context(["groupName": "Verbeek", "moduleOrder": ["cards", "groceries"]])),
      .paired(Pairing(
        key: key, siteUrl: URL(string: "https://example-123.convex.site")!, groupId: "g1",
        groupName: "Verbeek", moduleOrder: ["cards", "groceries"])))
  }

  func testUnpaired() {
    XCTAssertEqual(PhoneContext.read(["unpaired": true]), .unpaired)
  }

  func testIgnoresAMalformedKey() {
    XCTAssertEqual(PhoneContext.read(context(["deviceKey": "gw_short"])), .ignored)
    XCTAssertEqual(PhoneContext.read(context(["deviceKey": "gx_" + String(key.dropFirst(3))])), .ignored)
    XCTAssertEqual(PhoneContext.read(context(["deviceKey": key.uppercased()])), .ignored)
  }

  func testIgnoresASiteThatIsNotHttps() {
    XCTAssertEqual(PhoneContext.read(context(["siteUrl": "http://example.convex.site"])), .ignored)
    XCTAssertEqual(PhoneContext.read(context(["siteUrl": "https://example.convex.site/other"])), .ignored)
    XCTAssertEqual(PhoneContext.read(context(["siteUrl": "https://user@example.convex.site"])), .ignored)
    XCTAssertEqual(PhoneContext.read(context(["siteUrl": "not a url"])), .ignored)
  }

  func testTakesLoopbackInADebugBuild() {
    // The tests build in debug; a release watch build refuses plain http.
    XCTAssertNotEqual(PhoneContext.read(context(["siteUrl": "http://127.0.0.1:3211"])), .ignored)
  }

  func testIgnoresAnEmptyContext() {
    XCTAssertEqual(PhoneContext.read([:]), .ignored)
  }
}

final class ModuleCatalogTests: XCTestCase {
  private let supported: [String: ClosedRange<Int>] = ["groceries": 1...1, "today": 1...2, "cards": 1...1]

  func testDecodesTheModulesAnswer() throws {
    let json = """
      {"version":1,"group":{"name":"Verbeek"},"modules":[
        {"id":"groceries","version":1,"open":7},
        {"id":"today","version":1,"events":2,"tasks":3},
        {"id":"cards","version":1,"cards":5}]}
      """
    let list = try JSONDecoder().decode(ModuleList.self, from: Data(json.utf8))
    XCTAssertEqual(list.group.name, "Verbeek")
    XCTAssertEqual(list.modules.map(\.id), ["groceries", "today", "cards"])
    XCTAssertEqual(list.modules[0].count("open"), 7)
    XCTAssertEqual(list.modules[1].count("tasks"), 3)
    XCTAssertEqual(list.modules[2].count("missing"), 0)
  }

  func testSkipsUnknownModulesAndVersions() {
    let entries = [
      ModuleEntry(id: "groceries", version: 2),
      ModuleEntry(id: "recipes", version: 1),
      ModuleEntry(id: "today", version: 2),
      ModuleEntry(id: "cards", version: 1),
    ]
    XCTAssertEqual(
      ModuleCatalog.visible(entries, supported: supported, order: []).map(\.id), ["today", "cards"])
  }

  func testFollowsThePhonesOrderThenTheServers() {
    let entries = [
      ModuleEntry(id: "groceries", version: 1), ModuleEntry(id: "today", version: 1),
      ModuleEntry(id: "cards", version: 1),
    ]
    XCTAssertEqual(
      ModuleCatalog.visible(entries, supported: supported, order: ["cards"]).map(\.id),
      ["cards", "groceries", "today"])
    XCTAssertEqual(
      ModuleCatalog.visible(entries, supported: supported, order: ["today", "unknown", "groceries"]).map(\.id),
      ["today", "groceries", "cards"])
  }

  func testAModuleSentTwiceShowsOnce() {
    let entries = [ModuleEntry(id: "cards", version: 1), ModuleEntry(id: "cards", version: 1)]
    XCTAssertEqual(ModuleCatalog.visible(entries, supported: supported, order: []).count, 1)
  }
}

final class WatchClientTests: XCTestCase {
  private let pairing = Pairing(key: key, siteUrl: URL(string: "https://example.convex.site")!, groupId: "g1")

  func testSendsTheKeyAsBearer() async throws {
    let transport = FakeTransport(status: 200, body: #"{"version":1,"group":{"name":"G"},"modules":[]}"#)
    _ = try await WatchClient(pairing: pairing, transport: transport).modules()
    let request = await transport.last
    XCTAssertEqual(request?.url?.absoluteString, "https://example.convex.site/watch/v1/modules")
    XCTAssertEqual(request?.value(forHTTPHeaderField: "Authorization"), "Bearer \(key)")
  }

  func testMapsRefusals() async {
    for (status, expected) in [(401, WatchAPIError.keyRevoked), (403, .keyRevoked), (500, .failed(status: 500))] {
      let client = WatchClient(pairing: pairing, transport: FakeTransport(status: status, body: "{}"))
      do {
        _ = try await client.get("today")
        XCTFail("expected \(expected)")
      } catch {
        XCTAssertEqual(error as? WatchAPIError, expected)
      }
    }
  }

  func testRateLimitedCarriesRetryAfter() async {
    let transport = FakeTransport(status: 429, body: "{}", headers: ["Retry-After": "12"])
    do {
      _ = try await WatchClient(pairing: pairing, transport: transport).get("cards")
      XCTFail("expected rate limited")
    } catch {
      XCTAssertEqual(error as? WatchAPIError, .rateLimited(retryAfter: 12))
    }
  }

  func testNoAnswerIsOffline() async {
    do {
      _ = try await WatchClient(pairing: pairing, transport: FakeTransport(error: URLError(.notConnectedToInternet)))
        .get("cards")
      XCTFail("expected offline")
    } catch {
      XCTAssertEqual(error as? WatchAPIError, .offline)
    }
  }

  func testACancelledRequestIsNotOffline() async {
    do {
      _ = try await WatchClient(pairing: pairing, transport: FakeTransport(error: URLError(.cancelled)))
        .get("groceries")
      XCTFail("expected cancellation")
    } catch {
      XCTAssertTrue(error is CancellationError)
    }
  }

  func testPostsChanges() async throws {
    let transport = FakeTransport(status: 200, body: #"{"version":1,"results":[{"key":"k-12345678","ok":true,"taskId":"t"}]}"#)
    let results = try await WatchClient(pairing: pairing, transport: transport)
      .send([Change(key: "k-12345678", kind: "grocery.add", fields: ["text": .string("Eggs")])])
    XCTAssertEqual(results, [ChangeResult(key: "k-12345678", ok: true, taskId: "t")])
    let request = await transport.last
    XCTAssertEqual(request?.httpMethod, "POST")
    let body = try JSONSerialization.jsonObject(with: request?.httpBody ?? Data()) as? [String: [[String: String]]]
    XCTAssertEqual(body?["changes"]?.first, ["key": "k-12345678", "kind": "grocery.add", "text": "Eggs"])
  }
}

private actor FakeTransport: HTTPTransport {
  let status: Int
  let body: String
  let headers: [String: String]
  let error: Error?
  var last: URLRequest?

  init(status: Int = 200, body: String = "{}", headers: [String: String] = [:], error: Error? = nil) {
    self.status = status
    self.body = body
    self.headers = headers
    self.error = error
  }

  func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
    last = request
    if let error { throw error }
    let response = HTTPURLResponse(url: request.url!, statusCode: status, httpVersion: nil, headerFields: headers)!
    return (Data(body.utf8), response)
  }
}

final class KeyAccessGroupTests: XCTestCase {
  func testTheWatchAppsOwnApplicationIdentifier() {
    XCTAssertEqual(
      KeyAccessGroup.identifier(prefix: "ABCDE12345.", bundle: "com.appelent.gather.watchkitapp"),
      "ABCDE12345.com.appelent.gather.watchkitapp")
    XCTAssertEqual(
      KeyAccessGroup.identifier(prefix: "ABCDE12345", bundle: "com.appelent.gather.dev.watchkitapp"),
      "ABCDE12345.com.appelent.gather.dev.watchkitapp")
  }

  func testAnUnsignedBuildKeepsTheDefaultGroup() {
    XCTAssertNil(KeyAccessGroup.identifier(prefix: nil, bundle: "com.appelent.gather.watchkitapp"))
    XCTAssertNil(KeyAccessGroup.identifier(prefix: "", bundle: "com.appelent.gather.watchkitapp"))
    XCTAssertNil(KeyAccessGroup.identifier(prefix: "$(AppIdentifierPrefix)", bundle: "com.appelent.gather.watchkitapp"))
    XCTAssertNil(KeyAccessGroup.identifier(prefix: "ABCDE12345.", bundle: nil))
  }
}
