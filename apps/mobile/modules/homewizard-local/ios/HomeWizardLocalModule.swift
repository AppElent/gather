import CryptoKit
import ExpoModulesCore
import Foundation

/**
 * HomeWizard on the home network (APP-498): find the meters with Bonjour, and
 * talk to them over HTTPS.
 *
 * A HomeWizard's local API v2 answers on HTTPS with a certificate HomeWizard
 * signs itself, which iOS does not trust. So the server trust is checked
 * here instead: when pairing, the certificate must name a HomeWizard
 * appliance (`appliance/<type>/<serial>`), and its SHA-256 is handed back;
 * every later request must show that same certificate (pinned), or it is
 * cancelled before anything is sent. Nothing else is accepted, and this
 * module only ever talks to an address on the home network.
 *
 * Searching and connecting need the Local Network permission
 * (`NSLocalNetworkUsageDescription`, `NSBonjourServices` in app.json).
 */
public class HomeWizardLocalModule: Module {
  public func definition() -> ModuleDefinition {
    Name("HomeWizardLocal")

    AsyncFunction("discover") { (timeoutMs: Double, promise: Promise) in
      let search = Discovery(timeout: max(0.5, min(timeoutMs, 15_000) / 1000)) { result in
        promise.resolve(result)
      }
      search.start()
    }.runOnQueue(.main)

    AsyncFunction("request") { (options: RequestOptions) async throws -> [String: Any] in
      try await LocalRequest.send(options)
    }
  }
}

struct RequestOptions: Record {
  @Field var ip: String = ""
  @Field var method: String = "GET"
  @Field var path: String = "/api"
  @Field var token: String? = nil
  @Field var body: String? = nil
  /** SHA-256 of the certificate paired with; absent only while pairing. */
  @Field var certificate: String? = nil
  /** While pairing: the serial Bonjour found, which the certificate must name. */
  @Field var serial: String? = nil
  @Field var timeoutMs: Double = 5000
}

final class LocalRequestError: GenericException<String>, @unchecked Sendable {
  override var reason: String { "HomeWizard request failed: \(param)" }
}

// MARK: - HTTPS with a pinned certificate

enum LocalRequest {
  static func send(_ options: RequestOptions) async throws -> [String: Any] {
    guard isHomeNetwork(options.ip),
          options.path.hasPrefix("/api"),
          ["GET", "POST", "DELETE"].contains(options.method),
          let url = URL(string: "https://\(options.ip)\(options.path)")
    else {
      throw LocalRequestError("invalid")
    }
    var request = URLRequest(url: url)
    request.httpMethod = options.method
    request.timeoutInterval = max(1, min(options.timeoutMs, 30_000) / 1000)
    request.setValue("2", forHTTPHeaderField: "X-Api-Version")
    request.setValue("application/json", forHTTPHeaderField: "Accept")
    if let token = options.token {
      request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
    }
    if let body = options.body {
      request.setValue("application/json", forHTTPHeaderField: "Content-Type")
      request.httpBody = body.data(using: .utf8)
    }

    let trust = PinnedTrust(pinned: options.certificate, serial: options.serial)
    let configuration = URLSessionConfiguration.ephemeral
    configuration.timeoutIntervalForRequest = request.timeoutInterval
    configuration.timeoutIntervalForResource = request.timeoutInterval
    configuration.urlCache = nil
    configuration.httpCookieStorage = nil
    let session = URLSession(configuration: configuration, delegate: trust, delegateQueue: nil)
    defer { session.finishTasksAndInvalidate() }

    do {
      let (data, response) = try await session.data(for: request)
      let status = (response as? HTTPURLResponse)?.statusCode ?? 0
      return [
        "status": status,
        "body": String(data: data, encoding: .utf8) ?? "",
        "certificate": trust.seen ?? "",
      ]
    } catch {
      throw LocalRequestError(trust.refused ? "certificate" : "unreachable")
    }
  }
}

final class PinnedTrust: NSObject, URLSessionDelegate, @unchecked Sendable {
  let pinned: String?
  let serial: String?
  /** The delegate queue writes these, the request reads them after it. */
  private let lock = NSLock()
  private var _seen: String?
  private var _refused = false
  var seen: String? { lock.withLock { _seen } }
  var refused: Bool { lock.withLock { _refused } }

  init(pinned: String?, serial: String?) {
    self.pinned = pinned?.lowercased()
    self.serial = serial?.lowercased()
  }

  private func refuse(_ completionHandler: (URLSession.AuthChallengeDisposition, URLCredential?) -> Void) {
    lock.withLock { _refused = true }
    completionHandler(.cancelAuthenticationChallenge, nil)
  }

  func urlSession(
    _ session: URLSession,
    didReceive challenge: URLAuthenticationChallenge,
    completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void
  ) {
    guard challenge.protectionSpace.authenticationMethod == NSURLAuthenticationMethodServerTrust,
          let serverTrust = challenge.protectionSpace.serverTrust,
          let chain = SecTrustCopyCertificateChain(serverTrust) as? [SecCertificate],
          let leaf = chain.first
    else {
      refuse(completionHandler)
      return
    }
    let fingerprint = SHA256.hash(data: SecCertificateCopyData(leaf) as Data)
      .map { String(format: "%02x", $0) }
      .joined()
    lock.withLock { _seen = fingerprint }
    let accepted: Bool
    if let pinned {
      accepted = fingerprint == pinned
    } else {
      // Pairing: a HomeWizard appliance, and the one Bonjour found
      // (`appliance/<type>/<serial>`).
      let subject = ((SecCertificateCopySubjectSummary(leaf) as String?) ?? "").lowercased()
      accepted = subject.hasPrefix("appliance/")
        && (serial.map { subject.hasSuffix("/\($0)") } ?? false)
    }
    guard accepted else {
      refuse(completionHandler)
      return
    }
    completionHandler(.useCredential, URLCredential(trust: serverTrust))
  }
}

/** RFC 1918 or link-local IPv4 only: a HomeWizard answers nowhere else. */
func isHomeNetwork(_ ip: String) -> Bool {
  let parts = ip.split(separator: ".", omittingEmptySubsequences: false)
  guard parts.count == 4 else { return false }
  let bytes = parts.compactMap { part -> Int? in
    guard part.count <= 3, let value = Int(part), (0...255).contains(value) else { return nil }
    return value
  }
  guard bytes.count == 4 else { return false }
  return bytes[0] == 10
    || (bytes[0] == 172 && (16...31).contains(bytes[1]))
    || (bytes[0] == 192 && bytes[1] == 168)
    || (bytes[0] == 169 && bytes[1] == 254)
}

// MARK: - Bonjour

/**
 * One search: browses both HomeWizard service types for `timeout` seconds and
 * answers every meter found once, by serial. `denied` says iOS refused the
 * Local Network permission, so the screen can say where to switch it on.
 */
final class Discovery: NSObject, NetServiceBrowserDelegate, NetServiceDelegate {
  /** Searches in flight, kept alive until they answer. */
  private static var running: [Discovery] = []

  private let timeout: TimeInterval
  private let completion: ([String: Any]) -> Void
  private var browsers: [NetServiceBrowser] = []
  private var services: [NetService] = []
  private var found: [String: [String: Any]] = [:]
  private var denied = false
  private var done = false

  init(timeout: TimeInterval, completion: @escaping ([String: Any]) -> Void) {
    self.timeout = timeout
    self.completion = completion
  }

  func start() {
    Discovery.running.append(self)
    for type in ["_homewizard._tcp.", "_hwenergy._tcp."] {
      let browser = NetServiceBrowser()
      browser.delegate = self
      browser.searchForServices(ofType: type, inDomain: "local.")
      browsers.append(browser)
    }
    DispatchQueue.main.asyncAfter(deadline: .now() + timeout) { [weak self] in
      self?.finish()
    }
  }

  func netServiceBrowser(_ browser: NetServiceBrowser, didFind service: NetService, moreComing: Bool) {
    services.append(service)
    service.delegate = self
    service.resolve(withTimeout: min(timeout, 5))
  }

  func netServiceBrowser(_ browser: NetServiceBrowser, didNotSearch errorDict: [String: NSNumber]) {
    // -72008: NSNetServicesMissingRequiredConfigurationError, or the
    // permission was refused.
    denied = true
  }

  func netServiceDidResolveAddress(_ sender: NetService) {
    guard let data = sender.txtRecordData() else { return }
    let txt = NetService.dictionary(fromTXTRecord: data).compactMapValues {
      String(data: $0, encoding: .utf8)
    }
    guard let serial = txt["serial"]?.lowercased(),
          let productType = txt["product_type"],
          let ip = ipv4(sender.addresses),
          isHomeNetwork(ip)
    else { return }
    let v2 = sender.type.hasPrefix("_homewizard")
    // The v2 service wins: only it pairs with the button.
    if let known = found[serial], known["api"] as? String == "v2", !v2 { return }
    found[serial] = [
      "serial": serial,
      "productType": productType,
      "name": txt["product_name"] ?? sender.name,
      "ip": ip,
      "api": v2 ? "v2" : "v1",
    ]
  }

  private func finish() {
    guard !done else { return }
    done = true
    browsers.forEach { $0.stop() }
    services.forEach { $0.stop() }
    completion([
      "devices": Array(found.values),
      "denied": denied && found.isEmpty,
    ])
    Discovery.running.removeAll { $0 === self }
  }

  private func ipv4(_ addresses: [Data]?) -> String? {
    for data in addresses ?? [] {
      let ip: String? = data.withUnsafeBytes { raw in
        guard let base = raw.baseAddress, raw.count >= MemoryLayout<sockaddr_in>.size else { return nil }
        let family = base.assumingMemoryBound(to: sockaddr.self).pointee.sa_family
        guard family == sa_family_t(AF_INET) else { return nil }
        var address = base.assumingMemoryBound(to: sockaddr_in.self).pointee.sin_addr
        var buffer = [CChar](repeating: 0, count: Int(INET_ADDRSTRLEN))
        guard inet_ntop(AF_INET, &address, &buffer, socklen_t(INET_ADDRSTRLEN)) != nil else { return nil }
        return String(cString: buffer)
      }
      if let ip { return ip }
    }
    return nil
  }
}
