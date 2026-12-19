# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## 2.0.0 - 2026-12-19

This release fixes correctness issues in request construction, filters, cookies,
response handling, and HTTP/2. It includes breaking changes; see the migration
guide below.

### Added

- `addHeader()` on `RequestBuilder`, `RequestContext`, and `ClientBuilder` for
  explicitly appending multiple header values. Appended values are combined
  with commas in the transmitted field; explicit `Cookie` headers use
  semicolons.
- `Cookie.toRequestString()` for serializing a cookie into a `Cookie` request
  header, separate from the `Set-Cookie` format produced by `Cookie.toString()`.
- `MediaType.getParameter()` for reading media type parameters such as `charset`.
- Charset-aware decoding in `StringEntity` using the charset from the response
  media type, defaulting to UTF-8.
- Duplicate-preserving `append()` operations on `MultiValueMap` and `List`.
- Public exports for request, response, and filter contexts; status types;
  `SameSite`; `Http2Client`; `Http2ClientBuilder`; and collection helpers.

### Changed

- **Breaking:** `RequestBuilder.header()`, `ClientBuilder.withHeader()`, and
  `ClientBuilder.header()` now replace existing values for the same header.
  Use `addHeader()` to append values.
- **Breaking:** the minimum supported Node.js version is now 18.17.0.
- **Breaking:** `RequestBuilder` now requires an `addHeader()` implementation.
- **Breaking:** a response body can only be consumed once. A second
  `readEntity()` call rejects with `Response body has already been consumed`.
- `StringEntity` now uses `text/plain` instead of the invalid wildcard `text/*`
  as its media type.
- `Cookie.toString()` now emits valid `Set-Cookie` attribute names and date
  formats. The implicit `Version=1` attribute is no longer emitted.
- `withHttp2()` now returns `Http2ClientBuilder`, preserving its return type
  through TypeScript.
- Built-in body logging now caps captured data at 1 MiB.
- The test suite uses local HTTP and HTTP/2 servers instead of external network
  services. CI now runs on Node.js 18, 20, and 22 and includes a build step.
- The README now documents installation, current interfaces, and key runtime
  behavior.

### Fixed

- Pre-request filters now run before the HTTP request is created, so changes to
  headers, URLs, cookies, and request-body transforms take effect.
- Reusing a `RequestBuilder` after `post()` no longer causes `get()` to send a
  POST request.
- Entity generation no longer adds a second `Content-Type` when one is already
  set.
- HTTP/2 request paths no longer duplicate query strings or send URL fragments.
- Configured timeouts are now applied to HTTP/2 request streams.
- Cookie parsing no longer truncates values containing `=`, and now handles
  quoted values, `SameSite`, `Max-Age`, `Expires`, and other attributes.
- Multiple cookies are combined with semicolons, and response `Set-Cookie`
  attributes are no longer sent in request `Cookie` headers.
- Form request bodies now use `URLSearchParams` encoding, so values containing
  reserved characters such as `&`, `=`, and `+` are encoded correctly.
- Reading from a closed response and synchronous unmarshaller failures now
  reject instead of hanging or escaping as uncaught exceptions.
- Response-body logging now waits for body completion and reports the actual
  body.
- Filters with the same priority retain their registration order, and filter
  errors now reject the request instead of leaving it unresolved.
- `List` now supports standard array methods and compares lists of different
  sizes correctly.
- Client instances and HTTP/2 builders now snapshot their headers and filters.
- Request marshalling failures no longer leave the underlying request open.

### Migration Guide

- Replace repeated `.header()` calls with `.addHeader()` wherever multiple
  values are intentional. The caller is responsible for using `addHeader()`
  only with header fields whose semantics allow multiple values.
- Update the minimum runtime to Node.js 18.17 or later.
- Implement `addHeader()` in any custom `RequestBuilder` implementations.
- Read each response body once and cache the parsed result if it is needed
  more than once. Call `response.close()` when the body will not be consumed.
- If existing code used `Cookie.toString()` to build a request `Cookie` header,
  switch to `Cookie.toRequestString()`. `Cookie.toString()` now represents a
  `Set-Cookie` value.
- If code depends on `StringEntity` sending `text/*`, set an explicit
  `Content-Type` header. `StringEntity` now sends `text/plain`.
- Update tests or integrations that asserted the previous malformed output for
  cookie serialization, form encoding, or HTTP/2 paths.
