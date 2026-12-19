import http2 from "http2";
import {
    ClientBuilder,
    Entity,
    Filter,
    FilterOrder,
    RequestContext,
    StringEntity,
    TimeUnit
} from "../src";
import {createHttp2Server, readBody, TestServer} from "./helpers";

interface CapturedH2Request {
    path: string | undefined;
    method: string | undefined;
    headers: http2.IncomingHttpHeaders;
    body: string;
}

class H2HeaderFilter implements Filter {
    order(): FilterOrder {
        return FilterOrder.PreRequest;
    }

    filter(request: RequestContext): void {
        request.header("x-h2-filter", "yes");
    }

    equals(other: any): boolean {
        return other === this;
    }
}

describe("HTTP/2 requests", () => {
    let server: TestServer;
    let requests: CapturedH2Request[];

    beforeEach(async () => {
        requests = [];
        server = await createHttp2Server((request, response) => {
            void readBody(request).then((body) => {
                requests.push({
                    path: request.headers[":path"] as string | undefined,
                    method: request.headers[":method"] as string | undefined,
                    headers: request.headers,
                    body: body.toString("utf-8")
                });

                response.setHeader("content-type", "text/plain");
                response.end("http2 response");
            }).catch((error) => {
                response.statusCode = 500;
                response.end(String(error));
            });
        });
    });

    afterEach(async () => {
        await server.close();
    });

    test("sends the path and query exactly once and drops the fragment", async () => {
        const client = new ClientBuilder().withHttp2().build();
        const target = client.target(`${server.url}/echo?first=1#section`);

        try {
            const response = await target.request().get();

            expect(response.getStatus()).toBe(200);
            expect(requests[0].path).toBe("/echo?first=1");
            expect(requests[0].method).toBe("GET");
            expect(await response.readEntity(new StringEntity())).toBe("http2 response");
        } finally {
            target.close();
        }
    });

    test("drops fragments when there is no query string", async () => {
        const client = new ClientBuilder().withHttp2().build();
        const target = client.target(`${server.url}/fragment-only#section`);

        try {
            const response = await target.request().get();
            await response.readEntity(new StringEntity());

            expect(requests[0].path).toBe("/fragment-only");
        } finally {
            target.close();
        }
    });

    test("sends a JSON entity and header changes from a pre-request filter", async () => {
        const client = new ClientBuilder()
            .withFilter(new H2HeaderFilter())
            .withHttp2()
            .build();
        const target = client.target(`${server.url}/post`);

        try {
            const response = await target
                .request()
                .addHeader("x-h2-multi", "one")
                .addHeader("x-h2-multi", "two")
                .post(Entity.json({hello: "http2"}));

            await response.readEntity(new StringEntity());

            expect(requests[0].method).toBe("POST");
            expect(requests[0].headers["content-type"]).toBe("application/json");
            expect(requests[0].headers["x-h2-filter"]).toBe("yes");
            expect(requests[0].headers["x-h2-multi"]).toBe("one,two");
            expect(JSON.parse(requests[0].body)).toEqual({hello: "http2"});
        } finally {
            target.close();
        }
    });

    test("times out a request that receives no response", async () => {
        const slowServer = await createHttp2Server(() => {
            // Intentionally never respond.
        });
        const client = new ClientBuilder()
            .withTimeout(50, TimeUnit.Milliseconds)
            .withHttp2()
            .build();
        const target = client.target(`${slowServer.url}/slow`);

        try {
            await expect(target.request().get()).rejects.toThrow("Client Timeout");
        } finally {
            target.close();
            await slowServer.close();
        }
    });
});
