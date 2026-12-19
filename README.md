# Pluto HTTP Client

[![NPM version][npm-image]][npm-url]

HTTP client for Node.js. Inspired by the Java JAX-RS specification, so you can expect excellence, versatility and extensibility.

See [CHANGELOG.md](CHANGELOG.md) for release notes and migration guidance.

## Installation

```bash
npm install pluto-http-client
```

Requires Node.js 18.17 or later.

## Motivation

I have Node.js applications that currently rely on the well-known "request" library. However, as we're all aware, this library has been discontinued since 2020. To compound the issue, they've opted not to accept any community merge requests for updates or security patches. It's frustrating, resembling an admonishing parent, they consistently point to the discontinuation post, even though the library continues to see around 19,000 weekly downloads even after two years of being abandoned. It's worth noting that we're discussing an HTTP client here; it's not a complex, cutting-edge codebase.

Given this situation, I'm actively seeking a suitable replacement. While I experimented with alternatives like "axios" and others, they all emphasize front-end and back-end compatibility (not to mention ESM module compatibility), which isn't my primary concern. I'm in search of a library that provides a straightforward and robust API, harnessing the latest features of Node.js, without being encumbered by compatibility intricacies.

## Features

* HTTP, HTTPS, HTTP2
* Filters / observability
* Streaming request and response bodies
* Entity marshalling and unmarshalling
* Cancellation with `AbortSignal`
* **0 runtime dependencies**

## Examples

### HTTP GET Request

```typescript
import {
    ClientBuilder,
    HttpHeaders,
    LoggingFilter,
    MediaType,
    StringEntity,
    TimeUnit
} from "pluto-http-client";

const client = new ClientBuilder()
    .withTimeout(30, TimeUnit.Seconds)
    .withFilter(new LoggingFilter(console.log))
    .build();

const target = client.target("https://run.mocky.io");

const response = await target
    .path("/v3/de314aa8-a521-47c4-8ff3-69b447dab89b")
    .request()
    .header(HttpHeaders.ACCEPT, MediaType.ANY_TEXT_TYPE.toString())
    .get();

if (response.getStatusInfo().getFamily().isSuccessful()) {
    const body = await response.readEntity(new StringEntity());
} else {
    console.log("Response status code:", response.getStatus());
    response.close();
}
```

### HTTP GET Request and Stream Response to a Writable

```typescript
import * as fs from "node:fs";

// target is the WebTarget from the previous example.
const response = await target
    .path("/v3/de314aa8-a521-47c4-8ff3-69b447dab89b")
    .request()
    .header(HttpHeaders.ACCEPT, MediaType.ANY_TEXT_TYPE.toString())
    .get();

const output = response.readEntity(fs.createWriteStream("get_response.txt"));

await new Promise<void>((resolve, reject) => {
    output.once("finish", resolve);
    output.once("error", reject);
});
```

### HTTP POST JSON Request

```typescript
import {Entity, JsonEntity} from "pluto-http-client";

// target is the WebTarget from the previous example.
const response = await target
    .path("/v3/de314aa8-a521-47c4-8ff3-69b447dab89b")
    .request()
    .post(Entity.json({test: 1}));

const obj = await response.readEntity(new JsonEntity());
```

### HTTP/2

```typescript
import {ClientBuilder, StringEntity, TimeUnit} from "pluto-http-client";

const client = new ClientBuilder()
    .withTimeout(30, TimeUnit.Seconds)
    .withHttp2()
    .build();

const target = client.target("https://example.com");

try {
    const response = await target.request().get();
    const body = await response.readEntity(new StringEntity());
} finally {
    // HTTP/2 targets own a session and must be closed when they are no longer needed.
    target.close();
}
```

### Implementing a Filter - Uppercase PostRequest Filter

```typescript
import {Transform, TransformCallback} from "node:stream";
import {
    Filter,
    FilterOrder,
    RequestContext,
    ResponseContext
} from "pluto-http-client";

class ToUppercaseFilter extends Transform implements Filter {

    filter(requestContext: RequestContext, responseContext?: ResponseContext): void {
        responseContext?.pipe(this);
    }

    order(): FilterOrder {
        return FilterOrder.PostRequest;
    }

    _transform(chunk: any, encoding: BufferEncoding, callback: TransformCallback) {
        callback(null, String(chunk).toUpperCase());
    }

    equals(other: any): boolean {
        return other == this;
    }
}
```

### RequestBuilder Interface

```typescript
interface RequestBuilder {

    accept(mediaType: MediaType): RequestBuilder;

    acceptLanguage(locale: string): RequestBuilder;

    acceptEncoding(encoding: Encoding): RequestBuilder;

    cacheControl(cacheControl: CacheControl): RequestBuilder;

    cookie(cookie: Cookie): RequestBuilder;

    header(key: string, value: string): RequestBuilder;

    addHeader(key: string, value: string): RequestBuilder;

    get(): Promise<Response>;

    put<T>(entity: Entity<T>): Promise<Response>;

    post<T>(entity: Entity<T>): Promise<Response>;

    delete<T>(entity: Entity<T>): Promise<Response>;

    build<T>(method: Method, entity?: Entity<T>): Promise<Response>;
}
```

### Response Interface

```typescript
interface Response {

    getHeaders(): MultiValueMapType;

    getStatusInfo(): StatusType;

    getStatus(): number;

    getMediaType(): MediaType | undefined;

    getEtag(): EntityTag | undefined;

    getDate(): Date | undefined;

    getLastModified(): Date | undefined;

    getHeaderString(key: string): string;

    getCookies(): MultiValueMap<Cookie>;

    readEntity<T>(unmarshaller: Unmarshal<T>): Promise<T>;

    readEntity(writable: Writable): Writable;

    close(): void;
}
```

## Behavior Notes

* **Headers are replaced by default.** Calling `header()` again for the same name replaces the previous value. The same applies to `ClientBuilder.withHeader()` and `ClientBuilder.header()`.
* **Use `addHeader()` to append explicitly.** `RequestBuilder.addHeader()`, `RequestContext.addHeader()`, and `ClientBuilder.addHeader()` preserve repeated values. The caller is responsible for using this only with header fields whose semantics allow multiple values. Values are combined with commas in the request field; `Cookie` values are combined with semicolons.
* **Request filters run before the request is sent.** A pre-request filter can change the URL, headers, cookies, or attach request-body transformers. Response filters run once response headers are available.
* **Response bodies are single-use.** Reading a body consumes the response. A second `readEntity()` call rejects with `Response body has already been consumed`. Call `response.close()` when an unread body is no longer needed.
* **`readEntity(unmarshaller)` buffers the complete response.** Use `readEntity(writable)` for streaming large responses to disk or another destination.
* **String responses honor the response charset.** `StringEntity.unmarshal()` uses the `charset` parameter from the response media type and defaults to UTF-8 when it is absent.
* **Cookie attributes belong to `Set-Cookie`.** `Cookie.toRequestString()` is used for the `Cookie` header, while `Cookie.toString()` serializes `Set-Cookie` attributes such as `Path`, `Max-Age`, `SameSite`, and `Expires`.
* **Cookies are not persisted between requests.** There is no cookie jar.
* **Redirects are not followed automatically.** Responses in the 3xx family are returned to the caller.
* **HTTP/2 targets create a session eagerly.** Always call `target.close()` when finished with an HTTP/2 target. `withTimeout()` applies to individual HTTP/2 requests.
* **Timeout semantics:** HTTP/1 timeouts are Node socket inactivity timeouts. They are not total request deadlines.

## Development

```bash
npm ci
npm run build
npm test
```

The test suite uses local HTTP and HTTP/2 servers and does not require network access.

[npm-url]: https://www.npmjs.com/package/pluto-http-client
[npm-image]: https://img.shields.io/npm/v/pluto-http-client.svg
