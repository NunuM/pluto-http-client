import {
    ClientBuilder,
    Entity,
    Filter,
    FilterOrder,
    LoggingFilter,
    LoggingRequestBodyFilter,
    LoggingResponseBodyFilter,
    RequestContext,
    StringEntity
} from "../src";
import {createHttpServer, readBody, TestServer} from "./helpers";

describe("built-in logging filters", () => {
    let server: TestServer;

    beforeEach(async () => {
        server = await createHttpServer((request, response) => {
            void readBody(request).then(() => {
                response.setHeader("content-type", "text/plain");
                response.end("hello world");
            });
        });
    });

    afterEach(async () => {
        await server.close();
    });

    test("logs the response body after it has been consumed", async () => {
        const logs: string[] = [];
        const client = new ClientBuilder()
            .withFilter(new LoggingResponseBodyFilter((message) => logs.push(message)))
            .build();

        const response = await client.target(server.url).request().get();

        expect(logs).toHaveLength(0);
        expect(await response.readEntity(new StringEntity())).toBe("hello world");
        expect(logs).toHaveLength(1);
        expect(logs[0]).toContain("Body:hello world");
    });

    test("logs the request body", async () => {
        let resolveLog!: (message: string) => void;
        const log = new Promise<string>((resolve) => {
            resolveLog = resolve;
        });
        const client = new ClientBuilder()
            .withFilter(new LoggingRequestBodyFilter((message) => resolveLog(message)))
            .build();

        const response = await client
            .target(server.url)
            .request()
            .post(Entity.json({name: "pluto"}));

        await response.readEntity(new StringEntity());

        expect(await log).toContain("Body:{\"name\":\"pluto\"}");
    });

    test("logs method, URL, and status", async () => {
        const logs: string[] = [];
        const client = new ClientBuilder()
            .withFilter(new LoggingFilter((message) => logs.push(message)))
            .build();

        const response = await client.target(server.url).path("/status").request().get();
        await response.readEntity(new StringEntity());

        expect(logs).toHaveLength(1);
        expect(logs[0]).toContain("URL:http://127.0.0.1:");
        expect(logs[0]).toContain("Method:GET");
        expect(logs[0]).toContain("Status:200");
    });

    test("preserves registration order for filters with the same priority", async () => {
        const order: string[] = [];

        class RecordingFilter implements Filter {
            constructor(private readonly name: string) {
            }

            order(): FilterOrder {
                return FilterOrder.PostRequest;
            }

            filter(_request: RequestContext): void {
                order.push(this.name);
            }

            equals(other: any): boolean {
                return other === this;
            }
        }

        const client = new ClientBuilder()
            .withFilter(new RecordingFilter("first"))
            .withFilter(new RecordingFilter("second"))
            .build();
        const response = await client.target(server.url).request().get();
        await response.readEntity(new StringEntity());

        expect(order).toEqual(["first", "second"]);
    });
});
