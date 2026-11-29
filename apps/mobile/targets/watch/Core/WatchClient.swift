import Foundation

/// Sends one request. URLSession on the watch; a fake in tests.
public protocol HTTPTransport: Sendable {
  func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse)
}

extension URLSession: HTTPTransport {
  public func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
    let (data, response) = try await data(for: request)
    guard let http = response as? HTTPURLResponse else { throw URLError(.badServerResponse) }
    return (data, http)
  }
}

/// Why a call to `/watch/v1/*` did not answer.
public enum WatchAPIError: Error, Equatable, Sendable {
  /// 401 or 403: the key is revoked, or its Member left the Group. Final.
  case keyRevoked
  /// 429: try again after this many seconds.
  case rateLimited(retryAfter: TimeInterval)
  /// No answer at all: no network, a timeout, the host unreachable.
  case offline
  /// Any other status, or an answer this build cannot read.
  case failed(status: Int)
}

/// The watch's HTTP client for `/watch/v1/*` (`docs/contracts/watch-api.md`).
public struct WatchClient: Sendable {
  public let pairing: Pairing
  let transport: HTTPTransport

  public init(pairing: Pairing, transport: HTTPTransport) {
    self.pairing = pairing
    self.transport = transport
  }

  /// `GET /watch/v1/<path>`: the raw answer, for the cache and the Module.
  public func get(_ path: String) async throws -> Data {
    try await call(request(path, method: "GET"))
  }

  public func modules() async throws -> ModuleList {
    try decode(ModuleList.self, from: await get("modules"))
  }

  /// `POST /watch/v1/changes`, the results in the order sent.
  public func send(_ changes: [Change]) async throws -> [ChangeResult] {
    var request = request("changes", method: "POST")
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.httpBody = try JSONEncoder().encode(["changes": changes])
    return try decode(ChangeResults.self, from: await call(request)).results
  }

  private func request(_ path: String, method: String) -> URLRequest {
    var request = URLRequest(url: pairing.siteUrl.appendingPathComponent("watch/v1/\(path)"))
    request.httpMethod = method
    request.timeoutInterval = 20
    request.cachePolicy = .reloadIgnoringLocalCacheData
    request.setValue("Bearer \(pairing.key)", forHTTPHeaderField: "Authorization")
    return request
  }

  private func call(_ request: URLRequest) async throws -> Data {
    let data: Data
    let response: HTTPURLResponse
    do {
      (data, response) = try await transport.send(request)
    } catch is CancellationError {
      throw CancellationError()
    } catch let error as URLError where error.code == .cancelled {
      // The screen asking went away (a lowered wrist): not a lost network.
      throw CancellationError()
    } catch {
      throw WatchAPIError.offline
    }
    switch response.statusCode {
    case 200: return data
    case 401, 403: throw WatchAPIError.keyRevoked
    case 429:
      let seconds = response.value(forHTTPHeaderField: "Retry-After").flatMap(TimeInterval.init) ?? 60
      throw WatchAPIError.rateLimited(retryAfter: max(1, seconds))
    default: throw WatchAPIError.failed(status: response.statusCode)
    }
  }

  private func decode<T: Decodable>(_ type: T.Type, from data: Data) throws -> T {
    do {
      return try JSONDecoder().decode(type, from: data)
    } catch {
      throw WatchAPIError.failed(status: 200)
    }
  }
}

private struct ChangeResults: Decodable {
  let results: [ChangeResult]
}
