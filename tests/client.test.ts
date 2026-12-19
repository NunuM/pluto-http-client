import {Readable, Transform, TransformCallback} from "stream";
import {gzipSync} from "zlib";
import {
    ClientBuilder,
    Entity,
    Filter,
    FilterOrder,
    GzipEncoding,
    MediaType,
    RequestContext,
    StringEntity
} from "../src";
import {createHttpServer, readBody, TestServer} from "./helpers";

interface CapturedRequest {
    method: string;
    url: string;
    headers: Record<string, string | string[] | undefined>;
    body: string;
}

class InjectingPreFilter implements Filter {
    order(): FilterOrder {
        return FilterOrder.PreRequest;
    }

    filter(request: RequestContext): void {
        request.header("x-injected", "yes");
        request.addHeader("x-injected", "again");
        request.url().pathname = "/injected";
    }

    equals(other: any): boolean {
        return other === this;
    }
}

class UppercaseRequestBodyFilter implements Filter {
    order(): FilterOrder {
        return FilterOrder.PreRequest;
    }

    filter(request: RequestContext): void {
        request.pipe(new Transform({
            transform(chunk: Buffer | string, _encoding: BufferEncoding, callback: TransformCallback) {
                callback(null, Buffer.from(chunk.toString()).toString().toUpperCase());
            }
        }));
    }

    equals(other: any): boolean {
        return other === this;
    }
}

class ThrowingFilter implements Filter {
    constructor(private readonly when: FilterOrder, private readonly message: string) {
    }

    order(): FilterOrder {
        return this.when;
    }

    filter(request: RequestContext): void {
        throw new Error(this.message);
    }

    equals(other: any): boolean {
        return other === this;
    }
}

class FailingEntity extends Entity<string> {
    constructor() {
        super(MediaType.TEXT_PLAIN_TYPE);
    }

    marshal(): Promise<Uint8Array | Readable> {
        return Promise.reject(new Error("marshal failed"));
    }
}

describe("HTTP requests", () => {
    let server: TestServer;
    let requests: CapturedRequest[];

    beforeEach(async () => {
        requests = [];
        server = await createHttpServer((request, response) => {
            void readBody(request).then((body) => {
                requests.push({
                    method: request.method || "",
                    url: request.url || "",
                    headers: request.headers,
                    body: body.toString("utf-8")
                });

                response.statusCode = 200;
                response.setHeader("content-type", "text/plain; charset=utf-8");

                if (request.url === "/gzip") {
                    response.setHeader("content-encoding", "gzip");
                    response.end(gzipSync("compressed response"));
                    return;
                }

                response.end("hello world");
            }).catch((error) => {
                response.statusCode = 500;
                response.end(String(error));
            });
        });
    });

    afterEach(async () => {
        await server.close();
    });

    test("performs a GET and reads the response", async () => {
        const client = new ClientBuilder().build();
        const response = await client.target(server.url).path("/hello").request().get();

        expect(requests).toHaveLength(1);
        expect(requests[0].method).toBe("GET");
        expect(response.getStatus()).toBe(200);
        expect(response.getStatusInfo().getFamily().isSuccessful()).toBe(true);
        expect(response.getHeaderString("content-type")).toContain("text/plain");
        expect(await response.readEntity(new StringEntity())).toBe("hello world");
    });

    test("appends query parameters without leaking the URL fragment", async () => {
        const client = new ClientBuilder().build();
        const response = await client
            .target(`${server.url}/hello?first=1#section`)
            .addQueryParam("second", "two words")
            .request()
            .get();

        await response.readEntity(new StringEntity());

        expect(requests[0].url).toBe("/hello?first=1&second=two+words");
    });

    test("resets the method when a RequestBuilder is reused", async () => {
        const client = new ClientBuilder().build();
        const request = client.target(server.url).path("/reuse").request();

        const first = await request.post(Entity.json({first: true}));
        await first.readEntity(new StringEntity());

        const second = await request.get();
        await second.readEntity(new StringEntity());

        expect(requests.map((item) => item.method)).toEqual(["POST", "GET"]);
    });

    test("replaces request headers instead of appending duplicates", async () => {
        const client = new ClientBuilder().build();
        const response = await client
            .target(server.url)
            .path("/headers")
            .request()
            .header("x-test", "first")
            .header("x-test", "second")
            .get();

        await response.readEntity(new StringEntity());

        expect(requests[0].headers["x-test"]).toBe("second");
    });

    test("appends explicitly added request headers", async () => {
        const client = new ClientBuilder().build();
        const response = await client
            .target(server.url)
            .path("/multi-header")
            .request()
            .addHeader("x-multi", "first")
            .addHeader("x-multi", "second")
            .addHeader("x-multi", "first")
            .get();

        await response.readEntity(new StringEntity());

        expect(requests[0].headers["x-multi"]).toBe("first,second,first");
    });

    test("does not overwrite an explicit Content-Type with the entity media type", async () => {
        const client = new ClientBuilder().build();
        const response = await client
            .target(server.url)
            .path("/custom-content-type")
            .request()
            .header("Content-Type", "application/custom")
            .post(Entity.json({hello: "world"}));

        await response.readEntity(new StringEntity());

        expect(requests[0].headers["content-type"]).toBe("application/custom");
        expect(JSON.parse(requests[0].body)).toEqual({hello: "world"});
    });

    test("uses the entity media type when no Content-Type is set", async () => {
        const client = new ClientBuilder().build();
        const response = await client
            .target(server.url)
            .path("/default-content-type")
            .request()
            .post(Entity.json({hello: "world"}));

        await response.readEntity(new StringEntity());

        expect(requests[0].headers["content-type"]).toBe("application/json");
    });

    test("snapshots builder configuration when building a client", async () => {
        const builder = new ClientBuilder().withHeader("x-snapshot", "one");
        const client = builder.build();

        builder.withHeader("x-snapshot", "two");
        builder.header("x-extra", "builder-only");

        const response = await client.target(server.url).path("/snapshot").request().get();
        await response.readEntity(new StringEntity());

        expect(requests[0].headers["x-snapshot"]).toBe("one");
        expect(requests[0].headers["x-extra"]).toBeUndefined();
    });

    test("replaces default headers configured on the builder", async () => {
        const client = new ClientBuilder()
            .withHeader("x-default", "first")
            .header("x-default", "second")
            .build();

        const response = await client.target(server.url).path("/default-header").request().get();
        await response.readEntity(new StringEntity());

        expect(requests[0].headers["x-default"]).toBe("second");
    });

    test("appends explicitly added default headers on the builder", async () => {
        const client = new ClientBuilder()
            .withHeader("x-multi", "base")
            .addHeader("x-multi", "extra")
            .build();

        const response = await client.target(server.url).path("/builder-add-header").request().get();
        await response.readEntity(new StringEntity());

        expect(requests[0].headers["x-multi"]).toBe("base,extra");
    });

    test("applies header and URL changes made by pre-request filters", async () => {
        const client = new ClientBuilder().withFilter(new InjectingPreFilter()).build();
        const response = await client.target(server.url).path("/original").request().get();

        await response.readEntity(new StringEntity());

        expect(requests[0].url).toBe("/injected");
        expect(requests[0].headers["x-injected"]).toBe("yes,again");
    });

    test("applies request body transformations from pre-request filters", async () => {
        const client = new ClientBuilder().withFilter(new UppercaseRequestBodyFilter()).build();
        const response = await client
            .target(server.url)
            .path("/uppercase")
            .request()
            .post(Entity.json({name: "pluto"}));

        await response.readEntity(new StringEntity());

        expect(requests[0].body).toBe("{\"NAME\":\"PLUTO\"}");
    });

    test("rejects without sending when a pre-request filter throws", async () => {
        const client = new ClientBuilder()
            .withFilter(new ThrowingFilter(FilterOrder.PreRequest, "pre-request failed"))
            .build();

        await expect(client.target(server.url).request().get()).rejects.toThrow("pre-request failed");
        expect(requests).toHaveLength(0);
    });

    test("rejects when a post-request filter throws", async () => {
        const client = new ClientBuilder()
            .withFilter(new ThrowingFilter(FilterOrder.PostRequest, "post-request failed"))
            .build();

        await expect(client.target(server.url).request().get()).rejects.toThrow("post-request failed");
        expect(requests).toHaveLength(1);
    });

    test("rejects when an entity cannot be marshaled", async () => {
        const client = new ClientBuilder().build();

        await expect(
            client.target(server.url).request().post(new FailingEntity())
        ).rejects.toThrow("marshal failed");
        expect(requests).toHaveLength(0);
    });

    test("decompresses gzip responses when acceptEncoding is used", async () => {
        const client = new ClientBuilder().build();
        const response = await client
            .target(server.url)
            .path("/gzip")
            .request()
            .acceptEncoding(new GzipEncoding())
            .get();

        expect(requests[0].headers["accept-encoding"]).toBe("gzip");
        expect(await response.readEntity(new StringEntity())).toBe("compressed response");
    });
});
